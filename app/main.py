
# ============================================================
# MASINGUILLA CONTROL DECK
# Backend principal de la aplicación
# ============================================================


# ----------------------------
# 1. IMPORTACIONES
# ----------------------------

from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
import base64
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import time
import unicodedata
import xml.etree.ElementTree as ET
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

import docker
import psutil
from fastapi import FastAPI, Depends, Header, HTTPException, Response, Body
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.staticfiles import StaticFiles
from starlette.responses import StreamingResponse

from sqlmodel import Session, select

from app.database import get_session, create_db_and_tables
from app.models import HomeAssistantFavorite, HomeAssistantFavoriteSetup, HomeAssistantFavoritesUpdate, PlannerEntry, PlannerEntryCreate, PlannerEntryUpdate, Task, TaskCreate, TaskUpdate, Widget

security = HTTPBasic()
_navidrome_stream_tickets = {}
_navidrome_remote_state = {"seq": 0, "action": "idle", "queue": [], "index": -1, "playing": False, "position": 0, "volume": 0.8, "shuffle": False, "player_seen": 0}
_HOME_ASSISTANT_DEFAULT_SCENES = {
    "sensormov off", "sensormov on", "alarma off", "alarma on",
    "alarma total off", "alarma total on",
}


def _normalize_homeassistant_name(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value.replace("_", " ").replace("-", " ")).casefold()
    return " ".join("".join(char for char in normalized if not unicodedata.combining(char)).split())


# ----------------------------
# 2. CICLO DE VIDA DE LA APP
# ----------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Acciones que se ejecutan durante
    el inicio y cierre de la aplicación.
    """

    # Crear las tablas de la base de datos
    create_db_and_tables()
    psutil.cpu_percent(interval=None)

    yield


# ----------------------------
# 3. CONFIGURACIÓN DE FASTAPI
# ----------------------------

app = FastAPI(
    title="Masinguilla Control Deck",
    description="Panel de control personal",
    version="0.1.0",
    lifespan=lifespan
)


def require_dashboard_login(credentials: HTTPBasicCredentials = Depends(security)):
    """Protege la API con credenciales definidas en el entorno del servidor."""
    expected_user = os.getenv("CONTROL_DECK_USER")
    expected_password = os.getenv("CONTROL_DECK_PASSWORD")
    if not expected_user or not expected_password:
        raise HTTPException(
            status_code=503,
            detail="Configura CONTROL_DECK_USER y CONTROL_DECK_PASSWORD en el servidor.",
        )

    user_ok = secrets.compare_digest(credentials.username, expected_user)
    password_ok = secrets.compare_digest(credentials.password.encode("utf-8"), expected_password.encode("utf-8"))
    if not (user_ok and password_ok):
        raise HTTPException(
            status_code=401,
            detail="Credenciales incorrectas.",

        )


def get_docker_client():
    try:
        client = docker.from_env(timeout=4)
        client.ping()
        return client
    except docker.errors.DockerException as error:
        raise HTTPException(status_code=503, detail=f"No se pudo conectar con Docker: {error}") from error


@app.get("/api/system", dependencies=[Depends(require_dashboard_login)])
def get_system_metrics():
    memory = psutil.virtual_memory()
    disk = psutil.disk_usage("/")
    try:
        battery = psutil.sensors_battery()
    except (NotImplementedError, OSError):
        battery = None
    return {
        "hostname": socket.gethostname(),
        "cpu_percent": psutil.cpu_percent(interval=None),
        "cpu_count": psutil.cpu_count(logical=True),
        "memory_total": memory.total,
        "memory_used": memory.used,
        "memory_percent": memory.percent,
        "disk_total": disk.total,
        "disk_used": disk.used,
        "disk_percent": disk.percent,
        "uptime_seconds": int(time.time() - psutil.boot_time()),
        "battery_percent": round(battery.percent, 1) if battery else None,
        "battery_plugged": battery.power_plugged if battery else None,
        "load_average": list(psutil.getloadavg()),
        "updated_at": int(time.time()),
    }


@app.get("/api/docker/containers", dependencies=[Depends(require_dashboard_login)])
def get_docker_containers():
    client = get_docker_client()
    try:
        containers = client.containers.list(all=True)
        return [
            {
                "id": container.id,
                "name": container.name,
                "image": ", ".join(container.image.tags) or container.image.short_id,
                "state": container.status,
                "ports": container.attrs.get("NetworkSettings", {}).get("Ports") or {},
            }
            for container in containers
        ]
    except docker.errors.DockerException as error:
        raise HTTPException(status_code=503, detail=f"No se pudieron consultar los contenedores: {error}") from error
    finally:
        client.close()


@app.post("/api/docker/containers/{container_id}/{action}", dependencies=[Depends(require_dashboard_login)])
def control_docker_container(container_id: str, action: str):
    if action not in {"start", "stop", "restart"}:
        raise HTTPException(status_code=400, detail="Acción no permitida.")

    client = get_docker_client()
    try:
        container = client.containers.get(container_id)
        if action == "start":
            container.start()
        elif action == "stop":
            container.stop(timeout=10)
        else:
            container.restart(timeout=10)
        return {"ok": True, "id": container.id, "action": action}
    except docker.errors.NotFound as error:
        raise HTTPException(status_code=404, detail="Contenedor no encontrado.") from error
    except docker.errors.DockerException as error:
        raise HTTPException(status_code=503, detail=f"Docker no pudo completar la acción: {error}") from error
    finally:
        client.close()


def _read_ts3_response(stream):
    lines = []
    while True:
        raw_line = stream.readline()
        if not raw_line:
            raise RuntimeError("TeamSpeak cerró la conexión de consulta.")
        line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
        if line.startswith("error id="):
            if not line.startswith("error id=0 "):
                raise RuntimeError("El servidor de consulta rechazó el comando.")
            return "\n".join(lines)
        lines.append(line)


def _read_ts3_greeting(stream):
    first = stream.readline().decode("utf-8", errors="replace").rstrip("\r\n")
    welcome = stream.readline().decode("utf-8", errors="replace").rstrip("\r\n")
    if first != "TS3" or not welcome.startswith("Welcome to the TeamSpeak 3 ServerQuery interface"):
        raise RuntimeError("Respuesta inicial inesperada de ServerQuery.")


def _ts3_unescape(value: str) -> str:
    for escaped, decoded in (
        (r"\s", " "), (r"\p", "|"), (r"\/", "/"),
        (r"\n", "\n"), (r"\r", "\r"), (r"\t", "\t"),
    ):
        value = value.replace(escaped, decoded)
    return value.replace(r"\\\\", "\\")


def _ts3_parse_records(value: str):
    records = []
    for record in value.split("|") if value else []:
        parsed = {}
        for field in record.split(" "):
            if "=" in field:
                key, item = field.split("=", 1)
                parsed[key] = _ts3_unescape(item)
        records.append(parsed)
    return records


def _ts3_escape(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace(" ", "\\s")
        .replace("|", "\\p")
        .replace("/", "\\/")
    )


@app.get("/api/teamspeak", dependencies=[Depends(require_dashboard_login)])
def get_teamspeak_status():
    host = os.getenv("TEAMSPEAK_QUERY_HOST", "127.0.0.1")
    port = int(os.getenv("TEAMSPEAK_QUERY_PORT", "10011"))
    username = os.getenv("TEAMSPEAK_QUERY_USER")
    password = os.getenv("TEAMSPEAK_QUERY_PASSWORD")
    server_id = os.getenv("TEAMSPEAK_VIRTUAL_SERVER_ID", "1")
    if not username or not password:
        return {"available": False, "message": "Falta configurar la cuenta ServerQuery."}

    try:
        with socket.create_connection((host, port), timeout=3) as connection:
            connection.settimeout(3)
            stream = connection.makefile("rwb")
            _read_ts3_greeting(stream)

            stream.write(
                ("login " + _ts3_escape(username) + " " + _ts3_escape(password) + "\n").encode("utf-8")
            )
            stream.flush()
            _read_ts3_response(stream)

            stream.write(("use sid=" + server_id + "\n").encode("ascii"))
            stream.flush()
            _read_ts3_response(stream)

            stream.write(b"clientlist -uid\n")
            stream.flush()
            client_response = _read_ts3_response(stream)

            stream.write(b"serverinfo\n")
            stream.flush()
            server_response = _read_ts3_response(stream)
            stream.write(b"quit\n")
            stream.flush()
            stream.close()

        excluded_uids = {
            item.strip()
            for item in os.getenv("TEAMSPEAK_EXCLUDED_CLIENT_UIDS", "").split(",")
            if item.strip()
        }
        excluded_names = {
            item.strip().casefold()
            for item in os.getenv("TEAMSPEAK_EXCLUDED_NICKNAMES", "").split(",")
            if item.strip()
        }
        voice_clients = _ts3_parse_records(client_response)
        filtered_clients = [
            client for client in voice_clients
            if client.get("client_type") == "0"
            and client.get("client_unique_identifier") not in excluded_uids
            and client.get("client_nickname", "").casefold() not in excluded_names
        ]
        excluded_clients = [
            {"nickname": client.get("client_nickname", "")}
            for client in voice_clients
            if client.get("client_unique_identifier") in excluded_uids
            or client.get("client_nickname", "").casefold() in excluded_names
        ]
        user_count = len(filtered_clients)
        server_info = {}
        for item in server_response.replace("\n", " ").split():
            if "=" in item:
                key, value = item.split("=", 1)
                server_info[key] = _ts3_unescape(value)
        return {
            "available": True,
            "clients": user_count,
            "max_clients": int(server_info.get("virtualserver_maxclients", "0")),
            "server_name": server_info.get("virtualserver_name", "TeamSpeak 3"),
            "excluded_clients": excluded_clients,
        }
    except (OSError, RuntimeError, ValueError) as error:
        return {"available": False, "message": f"No se pudo consultar TeamSpeak: {error}"}


def _open_json(url: str, headers=None, data=None):
    request = Request(url, headers=headers or {}, data=data)
    with urlopen(request, timeout=6) as response:
        return json.loads(response.read().decode("utf-8"))


@app.get("/api/docker/stacks", dependencies=[Depends(require_dashboard_login)])
def get_docker_stacks():
    client = get_docker_client()
    try:
        grouped = {}
        for container in client.containers.list(all=True):
            labels = container.labels or {}
            stack_name = (
                labels.get("com.docker.compose.project")
                or labels.get("com.docker.stack.namespace")
                or "Contenedores sueltos"
            )
            grouped.setdefault(stack_name, []).append({
                "id": container.id,
                "name": container.name,
                "service": labels.get("com.docker.compose.service", ""),
                "state": container.status,
                "image": ", ".join(container.image.tags) or container.image.short_id,
            })

        return [
            {
                "name": name,
                "total": len(containers),
                "running": sum(item["state"] == "running" for item in containers),
                "containers": containers,
            }
            for name, containers in sorted(grouped.items())
        ]
    except docker.errors.DockerException as error:
        raise HTTPException(status_code=503, detail=f"No se pudieron consultar los stacks: {error}") from error
    finally:
        client.close()


def _container_resource_metrics(container):
    stats = container.stats(stream=False)
    current = stats.get("cpu_stats", {}).get("cpu_usage", {}).get("total_usage", 0)
    previous = stats.get("precpu_stats", {}).get("cpu_usage", {}).get("total_usage", 0)
    system = stats.get("cpu_stats", {}).get("system_cpu_usage", 0)
    previous_system = stats.get("precpu_stats", {}).get("system_cpu_usage", 0)
    cpu_delta, system_delta = current - previous, system - previous_system
    cpu_count = len(stats.get("cpu_stats", {}).get("cpu_usage", {}).get("percpu_usage") or []) or 1
    cpu = max(0, cpu_delta / system_delta * cpu_count * 100) if system_delta > 0 and cpu_delta > 0 else 0
    memory = stats.get("memory_stats", {})
    usage = memory.get("usage", 0)
    cache = (memory.get("stats", {}) or {}).get("inactive_file", (memory.get("stats", {}) or {}).get("cache", 0))
    used = max(0, usage - cache)
    limit = memory.get("limit", 0)
    return {"cpu_percent": round(cpu, 1), "memory_used": used, "memory_limit": limit,
            "memory_percent": round(used / limit * 100, 1) if limit else 0}


def _http_service(url: str):
    try:
        request = Request(url, headers={"User-Agent": "MasinguillaControlDeck/0.3"})
        with urlopen(request, timeout=4) as response:
            return {"reachable": True, "http_status": response.status, "message": "Servicio accesible"}
    except HTTPError as error:
        return {"reachable": error.code in {401, 403}, "http_status": error.code,
                "message": "Servicio accesible; requiere iniciar sesión" if error.code in {401, 403} else f"HTTP {error.code}"}
    except (URLError, TimeoutError, OSError) as error:
        return {"reachable": False, "http_status": None, "message": str(error)}


@app.get("/api/infrastructure", dependencies=[Depends(require_dashboard_login)])
def get_infrastructure_status():
    adguard_url = os.getenv("ADGUARD_URL", "http://127.0.0.1:8080").rstrip("/")
    nginx_url = os.getenv("NGINX_URL", "http://127.0.0.1:81").rstrip("/")
    services = {
        "adguard": {"name": "AdGuard Home", "url": adguard_url, **_http_service(adguard_url + "/control/status")},
        "nginx": {"name": "Nginx Proxy Manager", "url": nginx_url, **_http_service(nginx_url)},
    }
    user, password = os.getenv("ADGUARD_USER", ""), os.getenv("ADGUARD_PASSWORD", "")
    if user and password and services["adguard"]["reachable"]:
        try:
            token = base64.b64encode(f"{user}:{password}".encode()).decode()
            request = Request(adguard_url + "/control/stats", headers={"Authorization": "Basic " + token, "Accept": "application/json"})
            with urlopen(request, timeout=5) as response:
                services["adguard"]["stats"] = json.loads(response.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, ValueError) as error:
            services["adguard"]["stats_error"] = "No se pudo leer la API de estadísticas: " + str(error)
    try:
        client = get_docker_client()
        try:
            all_containers = client.containers.list(all=True)
            guesses = {
                "adguard": os.getenv("ADGUARD_CONTAINER", "adguard"),
                "nginx": os.getenv("NGINX_CONTAINER", "nginx-proxy-manager"),
            }
            for key, hint in guesses.items():
                match = next((item for item in all_containers if hint.casefold() in item.name.casefold()), None)
                if match:
                    services[key]["container"] = match.name
                    services[key]["container_state"] = match.status
                    if match.status == "running":
                        try:
                            services[key]["resources"] = _container_resource_metrics(match)
                        except docker.errors.DockerException:
                            pass
        finally:
            client.close()
    except HTTPException:
        pass
    return {"services": services}


@app.get("/api/tailscale", dependencies=[Depends(require_dashboard_login)])
def get_tailscale_devices():
    executable = shutil.which("tailscale") or next((path for path in ("/usr/bin/tailscale", "/usr/sbin/tailscale", "/usr/local/bin/tailscale") if Path(path).exists()), None)
    if not executable:
        return {"available": False, "message": "No se encontró el comando tailscale en Ubuntu."}
    try:
        result = subprocess.run(
            [executable, "status", "--json"],
            check=False,
            capture_output=True,
            text=True,
            timeout=4,
        )
        if result.returncode != 0:
            reason = result.stderr.strip() or "el daemon tailscaled no respondió"
            return {"available": False, "message": "Tailscale está instalado, pero el proceso del panel no puede consultar su daemon: " + reason}
        state = json.loads(result.stdout)
        if state.get("BackendState") != "Running":
            return {"available": False, "message": "Tailscale no está conectado en este servidor (estado: " + str(state.get("BackendState", "desconocido")) + ")."}
        users = state.get("User") or {}
        peers = state.get("Peer") or {}
        self_peer = state.get("Self") or {}
        devices = []
        self_user = users.get(str(self_peer.get("UserID", "")), {})
        devices.append({
            "name": self_peer.get("HostName") or socket.gethostname(),
            "user": self_user.get("LoginName") or self_user.get("DisplayName", ""),
            "os": self_peer.get("OS", ""),
            "ips": self_peer.get("TailscaleIPs", []),
            "online": True,
            "last_seen": "Este servidor",
            "self": True,
        })
        for peer in peers.values():
            user_id = str(peer.get("UserID", ""))
            user = users.get(user_id, {})
            ips = peer.get("TailscaleIPs", [])
            devices.append({
                "name": peer.get("HostName") or peer.get("DNSName", "Dispositivo"),
                "user": user.get("LoginName") or user.get("DisplayName", ""),
                "os": peer.get("OS", ""),
                "ips": ips,
                "online": bool(peer.get("Online", False)),
                "last_seen": peer.get("LastSeen", ""),
                "self": False,
            })
        devices.sort(key=lambda item: (not item["online"], item["name"].casefold()))
        return {
            "available": True,
            "self": self_peer.get("HostName", socket.gethostname()),
            "online": sum(item["online"] for item in devices),
            "total": len(devices),
            "devices": devices,
        }
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError) as error:
        return {"available": False, "message": f"No se pudo leer el estado de Tailscale: {error}"}


@app.get("/api/weather", dependencies=[Depends(require_dashboard_login)])
def get_weather(city: str):
    city = city.strip()
    if not city:
        raise HTTPException(status_code=400, detail="Indica una ciudad para consultar el clima.")
    try:
        location_query = urlencode({"name": city, "count": 1, "language": "es", "format": "json"})
        locations = _open_json("https://geocoding-api.open-meteo.com/v1/search?" + location_query)
        matches = locations.get("results", [])
        if not matches:
            raise HTTPException(status_code=404, detail="No se encontró esa ciudad.")
        place = matches[0]
        forecast_query = urlencode({
            "latitude": place["latitude"],
            "longitude": place["longitude"],
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m",
            "timezone": "auto",
        })
        forecast = _open_json("https://api.open-meteo.com/v1/forecast?" + forecast_query)
        return {
            "city": place.get("name", city),
            "country": place.get("country", ""),
            "current": forecast.get("current", {}),
            "units": forecast.get("current_units", {}),
        }
    except HTTPException:
        raise
    except (HTTPError, URLError, TimeoutError, KeyError, ValueError) as error:
        raise HTTPException(status_code=502, detail=f"No se pudo consultar el clima: {error}") from error


@app.get("/api/homeassistant", dependencies=[Depends(require_dashboard_login)])
def get_homeassistant_summary():
    base_url = os.getenv("HOME_ASSISTANT_URL", "").rstrip("/")
    token = os.getenv("HOME_ASSISTANT_TOKEN", "")
    if not base_url or not token:
        return {"configured": False, "message": "Configura Home Assistant en el servidor."}
    try:
        states = _open_json(
            base_url + "/api/states",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
        )
        counts = {}
        on_counts = {}
        unavailable = 0
        for entity in states:
            entity_id = entity.get("entity_id", "")
            domain = entity_id.split(".", 1)[0]
            counts[domain] = counts.get(domain, 0) + 1
            if entity.get("state") == "on":
                on_counts[domain] = on_counts.get(domain, 0) + 1
            if entity.get("state") in {"unavailable", "unknown"}:
                unavailable += 1
        return {
            "configured": True,
            "url": base_url,
            "entities": len(states),
            "automations": sum(item.get("entity_id", "").startswith("automation.") for item in states),
            "calendars": sum(item.get("entity_id", "").startswith("calendar.") for item in states),
            "lights": {"total": counts.get("light", 0), "on": on_counts.get("light", 0)},
            "switches": {"total": counts.get("switch", 0), "on": on_counts.get("switch", 0)},
            "unavailable": unavailable,
        }
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        status = getattr(error, "code", 0)
        message = "Token o permisos de Home Assistant incorrectos." if status in {401, 403} else "No se pudo conectar con Home Assistant."
        return {"configured": True, "available": False, "message": message}


def _homeassistant_settings():
    base_url = os.getenv("HOME_ASSISTANT_URL", "").rstrip("/")
    token = os.getenv("HOME_ASSISTANT_TOKEN", "")
    if not base_url or not token:
        raise HTTPException(status_code=503, detail="Falta HOME_ASSISTANT_URL o HOME_ASSISTANT_TOKEN en el proceso del panel.")
    return base_url, token


@app.get("/api/homeassistant/entities", dependencies=[Depends(require_dashboard_login)])
def get_homeassistant_entities():
    base_url, token = _homeassistant_settings()
    try:
        states = _open_json(base_url + "/api/states", headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
        allowed_domains = {"light", "switch", "input_boolean", "fan", "automation", "scene"}
        entities = []
        for item in states:
            entity_id = item.get("entity_id", "")
            domain = entity_id.partition(".")[0]
            if domain not in allowed_domains:
                continue
            attributes = item.get("attributes", {})
            entities.append({
                "entity_id": entity_id,
                "name": attributes.get("friendly_name") or entity_id,
                "domain": domain,
                "state": item.get("state", "unknown"),
            })
        return {"entities": sorted(entities, key=lambda item: (item["domain"], item["name"].casefold()))}
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        status = getattr(error, "code", 0)
        message = "Home Assistant rechazó el token o sus permisos." if status in {401, 403} else "No se pudo conectar a Home Assistant; revisa la URL y que sea accesible desde Ubuntu."
        raise HTTPException(status_code=502, detail=message) from error


@app.get("/api/homeassistant/favorites", dependencies=[Depends(require_dashboard_login)])
def get_homeassistant_favorites(session: Session = Depends(get_session)):
    base_url, token = _homeassistant_settings()
    try:
        states = _open_json(base_url + "/api/states", headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
        favorite_ids = {item.entity_id for item in session.exec(select(HomeAssistantFavorite)).all()}
        allowed_domains = {"light", "switch", "input_boolean", "fan", "automation", "scene"}
        default_scenes = [
            item for item in states
            if item.get("entity_id", "").partition(".")[0] == "scene"
            and _normalize_homeassistant_name(item.get("attributes", {}).get("friendly_name") or item.get("entity_id", "").partition(".")[2]) in _HOME_ASSISTANT_DEFAULT_SCENES
        ]
        if session.get(HomeAssistantFavoriteSetup, 1) is None:
            for item in default_scenes:
                entity_id = item.get("entity_id", "")
                if entity_id not in favorite_ids:
                    session.add(HomeAssistantFavorite(entity_id=entity_id))
                    favorite_ids.add(entity_id)
            session.add(HomeAssistantFavoriteSetup(id=1))
            session.commit()
        entities = []
        for item in states:
            entity_id = item.get("entity_id", "")
            domain = entity_id.partition(".")[0]
            if domain not in allowed_domains:
                continue
            attributes = item.get("attributes", {})
            entities.append({
                "entity_id": entity_id,
                "name": attributes.get("friendly_name") or entity_id,
                "domain": domain,
                "state": item.get("state", "unknown"),
                "favorite": entity_id in favorite_ids,
            })
        entities.sort(key=lambda item: (not item["favorite"], item["name"].casefold()))
        found_default_scenes = {
            _normalize_homeassistant_name(item.get("attributes", {}).get("friendly_name") or item.get("entity_id", "").partition(".")[2])
            for item in default_scenes
        }
        return {
            "entities": entities,
            "favorites": sum(item["favorite"] for item in entities),
            "default_scenes_missing": sorted(_HOME_ASSISTANT_DEFAULT_SCENES - found_default_scenes),
        }
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        status = getattr(error, "code", 0)
        message = "Home Assistant rechazó el token o sus permisos." if status in {401, 403} else "No se pudo conectar a Home Assistant."
        raise HTTPException(status_code=502, detail=message) from error


@app.put("/api/homeassistant/favorites", dependencies=[Depends(require_dashboard_login)])
def save_homeassistant_favorites(item_data: HomeAssistantFavoritesUpdate, session: Session = Depends(get_session)):
    base_url, token = _homeassistant_settings()
    try:
        states = _open_json(base_url + "/api/states", headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        raise HTTPException(status_code=502, detail="No se pudieron verificar las entidades en Home Assistant.") from error
    available_ids = {
        item.get("entity_id", "") for item in states
        if item.get("entity_id", "").partition(".")[0] in {"light", "switch", "input_boolean", "fan", "automation", "scene"}
    }
    entity_ids = list(dict.fromkeys(item_data.entity_ids))
    invalid = [entity_id for entity_id in entity_ids if entity_id not in available_ids]
    if invalid:
        raise HTTPException(status_code=400, detail="Hay favoritos que ya no existen o no admiten activar y desactivar.")
    existing = {item.entity_id: item for item in session.exec(select(HomeAssistantFavorite)).all()}
    selected = set(entity_ids)
    for entity_id, favorite in existing.items():
        if entity_id not in selected:
            session.delete(favorite)
    for entity_id in entity_ids:
        if entity_id not in existing:
            session.add(HomeAssistantFavorite(entity_id=entity_id))
    if session.get(HomeAssistantFavoriteSetup, 1) is None:
        session.add(HomeAssistantFavoriteSetup(id=1))
    session.commit()
    return {"ok": True, "favorites": len(entity_ids)}


@app.post("/api/homeassistant/entities/{entity_id}/toggle", dependencies=[Depends(require_dashboard_login)])
def toggle_homeassistant_entity(entity_id: str):
    base_url, token = _homeassistant_settings()
    domain, separator, _ = entity_id.partition(".")
    if not separator or domain not in {"light", "switch", "input_boolean", "fan", "automation", "scene"}:
        raise HTTPException(status_code=400, detail="Esta entidad no admite el control desde el panel.")
    try:
        states = _open_json(base_url + "/api/states", headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
        current = next((item.get("state") for item in states if item.get("entity_id") == entity_id), None)
        if current is None:
            raise HTTPException(status_code=404, detail="Home Assistant no encontró esa entidad.")
        service = "turn_on" if domain == "scene" or current != "on" else "turn_off"
        body = json.dumps({"entity_id": entity_id}).encode("utf-8")
        result = _open_json(
            f"{base_url}/api/services/{domain}/{service}",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json", "Content-Type": "application/json"},
            data=body,
        )
        return {"ok": True, "entity_id": entity_id, "service": service, "result": len(result) if isinstance(result, list) else None}
    except HTTPException:
        raise
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        status = getattr(error, "code", 0)
        message = "Home Assistant rechazó el token o los permisos." if status in {401, 403} else "Falló la llamada de control a Home Assistant."
        raise HTTPException(status_code=502, detail=message) from error


@app.get("/api/homeassistant/calendar", dependencies=[Depends(require_dashboard_login)])
def get_homeassistant_calendar(days: int = 14):
    base_url, token = _homeassistant_settings()
    start = datetime.now().astimezone()
    end = start + timedelta(days=max(1, min(days, 90)))
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    try:
        calendars = _open_json(base_url + "/api/calendars", headers=headers)
        events = []
        for calendar in calendars[:30]:
            entity_id = calendar.get("entity_id", "")
            if not entity_id:
                continue
            url = base_url + "/api/calendars/" + quote(entity_id, safe=".") + "?" + urlencode({"start": start.isoformat(), "end": end.isoformat()})
            entries = _open_json(url, headers=headers)
            events.extend({"calendar": calendar.get("name", entity_id), "entity_id": entity_id, **event} for event in entries)
        events.sort(key=lambda event: (event.get("start", {}).get("dateTime") or event.get("start", {}).get("date") or ""))
        return {"calendars": calendars, "events": events}
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        status = getattr(error, "code", 0)
        message = "Home Assistant rechazó el token o sus permisos." if status in {401, 403} else "No se pudo leer el calendario de Home Assistant."
        raise HTTPException(status_code=502, detail=message) from error


@app.get("/api/nextcloud/folders", dependencies=[Depends(require_dashboard_login)])
def get_nextcloud_folders():
    base_url = os.getenv("NEXTCLOUD_URL", "http://192.168.1.8:8081").rstrip("/")
    username, password = os.getenv("NEXTCLOUD_USER", ""), os.getenv("NEXTCLOUD_APP_PASSWORD", "")
    if not username or not password:
        return {"configured": False, "message": "Configura NEXTCLOUD_USER y NEXTCLOUD_APP_PASSWORD en Ubuntu."}
    webdav_url = f"{base_url}/remote.php/dav/files/{quote(username, safe='')}/"
    body = b'<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>'
    authorization = base64.b64encode(f"{username}:{password}".encode()).decode()
    request = Request(webdav_url, data=body, headers={"Authorization": "Basic " + authorization, "Depth": "1", "Content-Type": "application/xml; charset=utf-8"}, method="PROPFIND")
    try:
        with urlopen(request, timeout=8) as response:
            xml = ET.fromstring(response.read())
        ns = {"d": "DAV:"}
        folders = []
        for item in xml.findall("d:response", ns):
            resource = item.find("d:propstat/d:prop/d:resourcetype/d:collection", ns)
            if resource is None:
                continue
            href = item.findtext("d:href", default="", namespaces=ns)
            name = item.findtext("d:propstat/d:prop/d:displayname", default="", namespaces=ns)
            if not name:
                name = href.rstrip("/").split("/")[-1]
            folders.append({"name": name, "href": href, "url": base_url + href})
        return {"configured": True, "folders": folders}
    except HTTPError as error:
        message = "Nextcloud rechazó el usuario o la contraseña de aplicación." if error.code in {401, 403} else f"Nextcloud devolvió HTTP {error.code}."
        return {"configured": True, "available": False, "message": message}
    except (URLError, TimeoutError, ET.ParseError, OSError) as error:
        return {"configured": True, "available": False, "message": "No se pudo consultar WebDAV: " + str(error)}


def _ts3audiobot_request(command: str):
    base_url = os.getenv("TS3AUDIOBOT_URL", "").rstrip("/")
    username, token = os.getenv("TS3AUDIOBOT_USER", ""), os.getenv("TS3AUDIOBOT_TOKEN", "")
    bot_id = os.getenv("TS3AUDIOBOT_BOT_ID", "0")
    if not base_url or not username or not token:
        raise HTTPException(status_code=503, detail="Configura TS3AUDIOBOT_URL, TS3AUDIOBOT_USER y TS3AUDIOBOT_TOKEN en Ubuntu.")
    auth = base64.b64encode(f"{username}:{token}".encode()).decode()
    encoded_command = quote(command, safe="/()")
    url = f"{base_url}/api/bot/use/{quote(bot_id, safe='')}/(/{encoded_command})"
    request = Request(url, headers={"Authorization": "Basic " + auth, "Accept": "application/json"})
    try:
        with urlopen(request, timeout=6) as response:
            payload = response.read().decode("utf-8", errors="replace")
        try:
            result = json.loads(payload)
        except ValueError:
            return payload
        if isinstance(result, dict) and result.get("ErrorCode") not in (None, 0, "0"):
            detail = result.get("ErrorMessage") or result.get("ErrorName") or "El bot devolvió un error sin detalle."
            raise HTTPException(status_code=502, detail=f"TS3AudioBot: {detail}")
        return result
    except HTTPError as error:
        raise HTTPException(status_code=502, detail=f"TS3AudioBot rechazó la llamada (HTTP {error.code}).") from error
    except (URLError, TimeoutError, OSError) as error:
        raise HTTPException(status_code=502, detail="No se pudo conectar con TS3AudioBot: " + str(error)) from error


@app.get("/api/teamspeak-bot", dependencies=[Depends(require_dashboard_login)])
def get_teamspeak_bot_status():
    try:
        return {"configured": True, "song": _ts3audiobot_request("song")}
    except HTTPException as error:
        if error.status_code == 503:
            return {"configured": False, "message": error.detail}
        return {"configured": True, "available": False, "message": error.detail}


@app.post("/api/teamspeak-bot/{action}", dependencies=[Depends(require_dashboard_login)])
def control_teamspeak_bot(action: str):
    commands = {"pause": "pause", "play": "play", "next": "next", "previous": "previous", "stop": "stop"}
    if action not in commands:
        raise HTTPException(status_code=400, detail="Acción del bot no permitida.")
    return {"ok": True, "result": _ts3audiobot_request(commands[action])}


def _navidrome_config():
    base_url = os.getenv("NAVIDROME_URL", "").rstrip("/")
    api_key = os.getenv("NAVIDROME_API_KEY", "")
    if not base_url or not api_key:
        raise HTTPException(status_code=503, detail="Configura NAVIDROME_URL y NAVIDROME_API_KEY en el servidor.")
    return base_url, api_key


def _navidrome_url(endpoint: str, params=None):
    base_url, api_key = _navidrome_config()
    query = {"v": "1.16.1", "c": "MasinguillaControlDeck", "f": "json", "apiKey": api_key}
    query.update(params or {})
    return f"{base_url}/rest/{endpoint}.view?{urlencode(query)}"


def _navidrome_json(endpoint: str, params=None):
    try:
        data = _open_json(_navidrome_url(endpoint, params), headers={"User-Agent": "MasinguillaControlDeck/0.2"})
    except (HTTPError, URLError, TimeoutError, ValueError) as error:
        raise HTTPException(status_code=502, detail="No se pudo conectar con Navidrome; revisa URL, red y clave API.") from error
    response = data.get("subsonic-response", {})
    if response.get("status") != "ok":
        error = response.get("error", {})
        raise HTTPException(status_code=502, detail="Navidrome rechazó la petición (error " + str(error.get("code", "?")) + "). Comprueba la API key.")
    return response


@app.get("/api/navidrome/status", dependencies=[Depends(require_dashboard_login)])
def navidrome_status():
    if not os.getenv("NAVIDROME_URL") or not os.getenv("NAVIDROME_API_KEY"):
        return {"configured": False, "message": "Configura Navidrome en el servidor."}
    response = _navidrome_json("ping")
    return {"configured": True, "available": True, "server": response.get("type", "Navidrome"), "version": response.get("serverVersion", "")}


@app.get("/api/navidrome/search", dependencies=[Depends(require_dashboard_login)])
def navidrome_search(q: str = ""):
    query = q.strip()
    if len(query) < 2:
        return {"songs": []}
    response = _navidrome_json("search3", {"query": query, "songCount": 24, "songOffset": 0, "artistCount": 0, "albumCount": 0})
    songs = response.get("searchResult3", {}).get("song", [])
    return {"songs": [{key: song.get(key) for key in ("id", "title", "artist", "album", "coverArt", "duration")} for song in songs]}


@app.get("/api/navidrome/random", dependencies=[Depends(require_dashboard_login)])
def navidrome_random():
    response = _navidrome_json("getRandomSongs", {"size": 20})
    songs = response.get("randomSongs", {}).get("song", [])
    return {"songs": [{key: song.get(key) for key in ("id", "title", "artist", "album", "coverArt", "duration")} for song in songs]}


@app.get("/api/navidrome/starred", dependencies=[Depends(require_dashboard_login)])
def navidrome_starred():
    response = _navidrome_json("getStarred2")
    songs = response.get("starred2", {}).get("song", [])
    if isinstance(songs, dict):
        songs = [songs]
    return {"songs": [{key: song.get(key) for key in ("id", "title", "artist", "album", "coverArt", "duration")} for song in songs]}


@app.post("/api/navidrome/star", dependencies=[Depends(require_dashboard_login)])
def navidrome_star(body: dict = Body(...)):
    song_id = str(body.get("song_id", "")).strip()
    if not song_id:
        raise HTTPException(status_code=400, detail="Falta el identificador de la canción.")
    _navidrome_json("star" if body.get("starred") else "unstar", {"id": song_id})
    return {"ok": True, "starred": bool(body.get("starred"))}


@app.get("/api/navidrome/playlists", dependencies=[Depends(require_dashboard_login)])
def navidrome_playlists():
    response = _navidrome_json("getPlaylists")
    playlists = response.get("playlists", {}).get("playlist", [])
    if isinstance(playlists, dict):
        playlists = [playlists]
    return {"playlists": [{"id": item.get("id"), "name": item.get("name"), "songCount": item.get("songCount", 0)} for item in playlists]}


@app.post("/api/navidrome/playlists", dependencies=[Depends(require_dashboard_login)])
def navidrome_create_playlist(body: dict = Body(...)):
    name = str(body.get("name", "")).strip()[:100]
    if not name:
        raise HTTPException(status_code=400, detail="Escribe un nombre para la lista.")
    response = _navidrome_json("createPlaylist", {"name": name})
    playlist = response.get("playlist", {})
    return {"id": playlist.get("id"), "name": playlist.get("name", name)}


@app.get("/api/navidrome/playlists/{playlist_id}", dependencies=[Depends(require_dashboard_login)])
def navidrome_get_playlist(playlist_id: str):
    response = _navidrome_json("getPlaylist", {"id": playlist_id})
    playlist = response.get("playlist", {})
    songs = playlist.get("entry", [])
    if isinstance(songs, dict):
        songs = [songs]
    return {"id": playlist.get("id"), "name": playlist.get("name", "Lista"), "songs": [{key: song.get(key) for key in ("id", "title", "artist", "album", "coverArt", "duration")} for song in songs]}


@app.get("/api/navidrome/lyrics/{song_id}", dependencies=[Depends(require_dashboard_login)])
def navidrome_lyrics(song_id: str, title: str = "", artist: str = ""):
    try:
        response = _navidrome_json("getLyricsBySongId", {"id": song_id})
        entries = response.get("lyricsList", {}).get("structuredLyrics", [])
        if isinstance(entries, dict):
            entries = [entries]
        if entries:
            entry = next((item for item in entries if item.get("kind") in {None, "main"}), entries[0])
            lines = entry.get("line", [])
            if isinstance(lines, dict):
                lines = [lines]
            return {"lyrics": "\n".join(str(line.get("value", "")) for line in lines), "synced": bool(entry.get("synced")), "available": bool(lines)}
    except HTTPException:
        pass

    if not title.strip():
        return {"lyrics": "", "synced": False, "available": False}
    response = _navidrome_json("getLyrics", {"title": title, "artist": artist})
    lyrics = response.get("lyrics", {})
    value = lyrics.get("value", "") if isinstance(lyrics, dict) else ""
    return {"lyrics": value, "synced": False, "available": bool(value)}


@app.post("/api/navidrome/playlists/{playlist_id}/add", dependencies=[Depends(require_dashboard_login)])
def navidrome_add_to_playlist(playlist_id: str, body: dict = Body(...)):
    song_id = str(body.get("song_id", "")).strip()
    if not song_id:
        raise HTTPException(status_code=400, detail="Falta el identificador de la canción.")
    _navidrome_json("updatePlaylist", {"playlistId": playlist_id, "songIdToAdd": song_id})
    return {"ok": True}


@app.get("/api/navidrome/remote", dependencies=[Depends(require_dashboard_login)])
def navidrome_remote_state(player: bool = False, position: int | None = None):
    if player:
        _navidrome_remote_state["player_seen"] = time.time()
        if position is not None and _navidrome_remote_state["playing"]:
            _navidrome_remote_state["position"] = max(0, min(int(position), 86400))
    state = dict(_navidrome_remote_state)
    state["player_online"] = time.time() - state["player_seen"] < 5
    return state


@app.post("/api/navidrome/remote", dependencies=[Depends(require_dashboard_login)])
def navidrome_remote_command(body: dict = Body(...)):
    action = str(body.get("action", ""))
    if action not in {"play", "play_next", "resume", "pause", "stop", "next", "previous", "seek", "volume", "shuffle"}:
        raise HTTPException(status_code=400, detail="Comando de reproducción no válido.")
    if action == "play":
        queue = body.get("queue", [])
        index = int(body.get("index", 0))
        if not isinstance(queue, list) or not queue or index < 0 or index >= len(queue):
            raise HTTPException(status_code=400, detail="La cola de reproducción no es válida.")
        _navidrome_remote_state.update(queue=queue, index=index, playing=True, position=0)
    elif action in {"next", "previous"} and _navidrome_remote_state["queue"]:
        length = len(_navidrome_remote_state["queue"])
        _navidrome_remote_state["index"] = (_navidrome_remote_state["index"] + (1 if action == "next" else -1)) % length
        _navidrome_remote_state.update(playing=True, position=0)
    elif action == "play_next":
        song = body.get("song")
        if not isinstance(song, dict) or not song.get("id"):
            raise HTTPException(status_code=400, detail="La canción para la cola no es válida.")
        queue = list(_navidrome_remote_state["queue"])
        if not queue:
            _navidrome_remote_state.update(queue=[song], index=0, playing=True, position=0)
            action = "play"
        else:
            insert_at = max(0, min(int(_navidrome_remote_state["index"]) + 1, len(queue)))
            queue.insert(insert_at, song)
            _navidrome_remote_state["queue"] = queue
    elif action == "pause":
        _navidrome_remote_state["playing"] = False
    elif action == "resume":
        _navidrome_remote_state["playing"] = True
    elif action == "stop":
        _navidrome_remote_state.update(playing=False, action="stop")
    elif action == "seek":
        _navidrome_remote_state["position"] = max(0, min(int(body.get("position", 0)), 86400))
    elif action == "volume":
        _navidrome_remote_state["volume"] = max(0.0, min(float(body.get("volume", 0.8)), 1.0))
    elif action == "shuffle":
        _navidrome_remote_state["shuffle"] = bool(body.get("enabled", False))
    _navidrome_remote_state.update(action=action, seq=_navidrome_remote_state["seq"] + 1)
    return dict(_navidrome_remote_state)


@app.get("/api/navidrome/now-playing", dependencies=[Depends(require_dashboard_login)])
def navidrome_now_playing():
    response = _navidrome_json("getNowPlaying")
    songs = response.get("nowPlaying", {}).get("entry", [])
    if isinstance(songs, dict):
        songs = [songs]
    return {"sessions": [{key: song.get(key) for key in ("id", "title", "artist", "album", "username", "playerName", "minutesAgo", "coverArt")} for song in songs]}


@app.get("/api/jellyfin/now-playing", dependencies=[Depends(require_dashboard_login)])
def jellyfin_now_playing():
    base_url = os.getenv("JELLYFIN_URL", "").rstrip("/")
    api_key = os.getenv("JELLYFIN_API_KEY", "")
    if not base_url or not api_key:
        return {"configured": False, "message": "Configura JELLYFIN_URL y JELLYFIN_API_KEY en el servidor."}
    request = Request(base_url + "/Sessions", headers={"X-Emby-Token": api_key, "Accept": "application/json"})
    try:
        with urlopen(request, timeout=7) as upstream:
            sessions = json.loads(upstream.read().decode("utf-8"))
        playing = []
        for session in sessions:
            item = session.get("NowPlayingItem")
            if not item:
                continue
            play_state = session.get("PlayState") or {}
            ticks = item.get("RunTimeTicks") or 0
            playing.append({
                "item_id": item.get("Id", ""),
                "title": item.get("Name", "Contenido"),
                "series": item.get("SeriesName", ""),
                "user": session.get("UserName", ""),
                "device": session.get("DeviceName", ""),
                "paused": bool(play_state.get("IsPaused", False)),
                "position_seconds": int((play_state.get("PositionTicks") or 0) / 10_000_000),
                "duration_seconds": int(ticks / 10_000_000),
                "item_type": item.get("Type", ""),
            })
        return {"configured": True, "available": True, "sessions": playing}
    except HTTPError as error:
        message = "Jellyfin rechazó la API key." if error.code in {401, 403} else "Jellyfin devolvió un error al consultar las sesiones."
        return {"configured": True, "available": False, "message": message}
    except (URLError, TimeoutError, ValueError) as error:
        return {"configured": True, "available": False, "message": "No se pudo conectar con Jellyfin desde Ubuntu: " + str(error)}


@app.get("/api/jellyfin/image/{item_id}", dependencies=[Depends(require_dashboard_login)])
def jellyfin_now_playing_image(item_id: str):
    base_url = os.getenv("JELLYFIN_URL", "").rstrip("/")
    api_key = os.getenv("JELLYFIN_API_KEY", "")
    if not base_url or not api_key:
        raise HTTPException(status_code=503, detail="Jellyfin no está configurado.")
    request = Request(f"{base_url}/Items/{quote(item_id, safe='')}/Images/Primary?maxWidth=640", headers={"X-Emby-Token": api_key})
    try:
        with urlopen(request, timeout=8) as remote:
            return Response(remote.read(), media_type=remote.headers.get_content_type(), headers={"Cache-Control": "private, max-age=60"})
    except HTTPError as error:
        raise HTTPException(status_code=502, detail="Jellyfin no pudo entregar la miniatura.") from error
    except (URLError, TimeoutError) as error:
        raise HTTPException(status_code=502, detail="No se pudo cargar la miniatura de Jellyfin.") from error


@app.post("/api/navidrome/stream-ticket", dependencies=[Depends(require_dashboard_login)])
def navidrome_stream_ticket(song_id: str):
    _navidrome_config()
    now = datetime.now(timezone.utc)
    for old_ticket, (_, expiration) in list(_navidrome_stream_tickets.items()):
        if expiration < now:
            _navidrome_stream_tickets.pop(old_ticket, None)
    ticket = secrets.token_urlsafe(32)
    expires = now + timedelta(hours=2)
    _navidrome_stream_tickets[ticket] = (song_id, expires)
    return {"url": "/api/navidrome/stream?ticket=" + ticket}


@app.get("/api/navidrome/stream")
def navidrome_stream(ticket: str, range_header: str | None = Header(default=None, alias="Range")):
    entry = _navidrome_stream_tickets.get(ticket)
    if not entry or entry[1] < datetime.now(timezone.utc):
        _navidrome_stream_tickets.pop(ticket, None)
        raise HTTPException(status_code=403, detail="El enlace de reproducción caducó.")
    song_id = entry[0]
    params = {"id": song_id}
    remote_request = Request(_navidrome_url("stream", params), headers={"User-Agent": "MasinguillaControlDeck/0.2"})
    if range_header:
        remote_request.add_header("Range", range_header)
    try:
        remote = urlopen(remote_request, timeout=20)
    except (HTTPError, URLError, TimeoutError) as error:
        raise HTTPException(status_code=502, detail="Navidrome no pudo entregar esta canción.") from error
    headers = {key: remote.headers[key] for key in ("Content-Length", "Content-Range", "Accept-Ranges") if remote.headers.get(key)}
    def chunks():
        try:
            while chunk := remote.read(64 * 1024):
                yield chunk
        finally:
            remote.close()
    return StreamingResponse(chunks(), status_code=getattr(remote, "status", 200), media_type=remote.headers.get_content_type(), headers=headers)


@app.get("/api/navidrome/cover/{cover_id}", dependencies=[Depends(require_dashboard_login)])
def navidrome_cover(cover_id: str, size: int = 256):
    try:
        request = Request(_navidrome_url("getCoverArt", {"id": cover_id, "size": min(max(size, 64), 512)}), headers={"User-Agent": "MasinguillaControlDeck/0.2"})
        with urlopen(request, timeout=8) as remote:
            return Response(remote.read(), media_type=remote.headers.get_content_type(), headers={"Cache-Control": "private, max-age=3600"})
    except (HTTPError, URLError, TimeoutError) as error:
        raise HTTPException(status_code=502, detail="No se pudo cargar la portada de Navidrome.") from error


@app.get("/api/alerts", dependencies=[Depends(require_dashboard_login)])
def get_alerts():
    alerts = []
    cpu = psutil.cpu_percent(interval=None)
    memory = psutil.virtual_memory().percent
    disk = psutil.disk_usage("/").percent
    if cpu >= float(os.getenv("ALERT_CPU_PERCENT", "85")):
        alerts.append({"level": "warning", "title": "CPU elevada", "detail": f"Uso actual {cpu:.0f}%"})
    if memory >= float(os.getenv("ALERT_MEMORY_PERCENT", "85")):
        alerts.append({"level": "warning", "title": "RAM elevada", "detail": f"Uso actual {memory:.0f}%"})
    if disk >= float(os.getenv("ALERT_DISK_PERCENT", "90")):
        alerts.append({"level": "critical", "title": "Disco casi lleno", "detail": f"Uso actual {disk:.0f}%"})

    try:
        client = get_docker_client()
        try:
            for container in client.containers.list(all=True):
                state = container.attrs.get("State", {})
                health = state.get("Health", {}).get("Status")
                if health == "unhealthy" or container.status == "restarting":
                    alerts.append({
                        "level": "critical",
                        "title": f"Contenedor {container.name}",
                        "detail": "Estado " + (health or container.status),
                    })
        finally:
            client.close()
    except HTTPException:
        alerts.append({"level": "warning", "title": "Docker no disponible", "detail": "No se pudo consultar el daemon."})
    return {"count": len(alerts), "alerts": alerts, "updated_at": int(time.time())}


@app.get("/api/tasks", dependencies=[Depends(require_dashboard_login)])
def get_tasks(session: Session = Depends(get_session)):
    return session.exec(select(Task).order_by(Task.completed, Task.created_at.desc())).all()


@app.post("/api/tasks", dependencies=[Depends(require_dashboard_login)])
def create_task(task_data: TaskCreate, session: Session = Depends(get_session)):
    title = task_data.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="La tarea no puede estar vacía.")
    task = Task(title=title)
    session.add(task)
    session.commit()
    session.refresh(task)
    return task


@app.patch("/api/tasks/{task_id}", dependencies=[Depends(require_dashboard_login)])
def update_task(task_id: int, task_data: TaskUpdate, session: Session = Depends(get_session)):
    task = session.get(Task, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Tarea no encontrada.")
    if task_data.title is not None:
        task.title = task_data.title.strip()
    if task_data.completed is not None:
        task.completed = task_data.completed
    session.add(task)
    session.commit()
    session.refresh(task)
    return task


@app.delete("/api/tasks/{task_id}", dependencies=[Depends(require_dashboard_login)])
def delete_task(task_id: int, session: Session = Depends(get_session)):
    task = session.get(Task, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Tarea no encontrada.")
    session.delete(task)
    session.commit()
    return {"ok": True}


@app.get("/api/planner", dependencies=[Depends(require_dashboard_login)])
def get_planner_entries(start: str, end: str, session: Session = Depends(get_session)):
    try:
        start_day, end_day = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError as error:
        raise HTTPException(status_code=400, detail="Usa fechas con formato YYYY-MM-DD.") from error
    if end_day < start_day or (end_day - start_day).days > 400:
        raise HTTPException(status_code=400, detail="El intervalo del calendario no es válido.")
    return session.exec(select(PlannerEntry).where(PlannerEntry.entry_date >= start, PlannerEntry.entry_date <= end).order_by(PlannerEntry.entry_date, PlannerEntry.created_at)).all()


@app.post("/api/planner", dependencies=[Depends(require_dashboard_login)])
def create_planner_entry(item_data: PlannerEntryCreate, session: Session = Depends(get_session)):
    title = item_data.title.strip()
    try:
        date.fromisoformat(item_data.entry_date)
    except ValueError as error:
        raise HTTPException(status_code=400, detail="La fecha debe tener formato YYYY-MM-DD.") from error
    if not title or item_data.kind not in {"task", "note"}:
        raise HTTPException(status_code=400, detail="Escribe el texto y elige tarea o nota.")
    item = PlannerEntry(entry_date=item_data.entry_date, title=title, kind=item_data.kind)
    session.add(item)
    session.commit()
    session.refresh(item)
    return item


@app.patch("/api/planner/{item_id}", dependencies=[Depends(require_dashboard_login)])
def update_planner_entry(item_id: int, item_data: PlannerEntryUpdate, session: Session = Depends(get_session)):
    item = session.get(PlannerEntry, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="No se encontró la entrada del calendario.")
    changes = item_data.dict(exclude_unset=True)
    if "entry_date" in changes:
        try:
            date.fromisoformat(changes["entry_date"])
        except ValueError as error:
            raise HTTPException(status_code=400, detail="La fecha debe tener formato YYYY-MM-DD.") from error
    if "title" in changes:
        changes["title"] = changes["title"].strip()
        if not changes["title"]:
            raise HTTPException(status_code=400, detail="El texto no puede estar vacío.")
    for key, value in changes.items():
        setattr(item, key, value)
    session.add(item)
    session.commit()
    session.refresh(item)
    return item


@app.delete("/api/planner/{item_id}", dependencies=[Depends(require_dashboard_login)])
def delete_planner_entry(item_id: int, session: Session = Depends(get_session)):
    item = session.get(PlannerEntry, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="No se encontró la entrada del calendario.")
    session.delete(item)
    session.commit()
    return {"ok": True}


# ----------------------------
# 4. API DE WIDGETS
# ----------------------------

# Obtener todos los widgets
@app.get("/api/widgets", dependencies=[Depends(require_dashboard_login)])
def get_widgets(session: Session = Depends(get_session)):

    widgets = session.exec(select(Widget)).all()

    return widgets


# Crear un nuevo widget
@app.post("/api/widgets", dependencies=[Depends(require_dashboard_login)])
def create_widget(
    widget: Widget,
    session: Session = Depends(get_session)
):

    session.add(widget)
    session.commit()
    session.refresh(widget)

    return widget


# Actualizar un widget existente
@app.patch("/api/widgets/{widget_id}", dependencies=[Depends(require_dashboard_login)])
def update_widget(
    widget_id: int,
    widget_data: dict,
    session: Session = Depends(get_session)
):

    widget = session.get(Widget, widget_id)

    if not widget:
        return {"error": "Widget no encontrado"}

    # Aplicar los cambios recibidos
    for key, value in widget_data.items():

        if hasattr(widget, key) and key != "id":
            setattr(widget, key, value)

    session.add(widget)
    session.commit()
    session.refresh(widget)

    return widget


# Eliminar un widget
@app.delete("/api/widgets/{widget_id}", dependencies=[Depends(require_dashboard_login)])
def delete_widget(
    widget_id: int,
    session: Session = Depends(get_session)
):

    widget = session.get(Widget, widget_id)

    if not widget:
        return {"error": "Widget no encontrado"}

    session.delete(widget)
    session.commit()

    return {
        "message": "Widget eliminado correctamente"
    }


# ----------------------------
# 5. ARCHIVOS ESTÁTICOS
# ----------------------------

# Directorio donde se encuentran HTML, CSS y JavaScript
BASE_DIR = Path(__file__).resolve().parent

# Servir la interfaz web
app.mount(
    "/",
    StaticFiles(
        directory=BASE_DIR / "static",
        html=True
    ),
    name="static"
)
