
# ============================================================
# MASINGUILLA CONTROL DECK
# Backend principal de la aplicación
# ============================================================


# ----------------------------
# 1. IMPORTACIONES
# ----------------------------

from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import docker
import psutil
from fastapi import FastAPI, Depends, Header, HTTPException, Response
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.staticfiles import StaticFiles
from starlette.responses import StreamingResponse

from sqlmodel import Session, select

from app.database import get_session, create_db_and_tables
from app.models import Task, TaskCreate, TaskUpdate, Widget

security = HTTPBasic()
_navidrome_stream_tickets = {}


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
    password_ok = secrets.compare_digest(credentials.password, expected_password)
    if not (user_ok and password_ok):
        raise HTTPException(
            status_code=401,
            detail="Credenciales incorrectas.",
            headers={"WWW-Authenticate": "Basic"},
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
        allowed_domains = {"light", "switch", "input_boolean", "fan"}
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


@app.post("/api/homeassistant/entities/{entity_id}/toggle", dependencies=[Depends(require_dashboard_login)])
def toggle_homeassistant_entity(entity_id: str):
    base_url, token = _homeassistant_settings()
    domain, separator, _ = entity_id.partition(".")
    if not separator or domain not in {"light", "switch", "input_boolean", "fan"}:
        raise HTTPException(status_code=400, detail="Esta entidad no admite el control desde el panel.")
    try:
        states = _open_json(base_url + "/api/states", headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
        current = next((item.get("state") for item in states if item.get("entity_id") == entity_id), None)
        if current is None:
            raise HTTPException(status_code=404, detail="Home Assistant no encontró esa entidad.")
        service = "turn_off" if current == "on" else "turn_on"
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
