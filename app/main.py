
# ============================================================
# MASINGUILLA CONTROL DECK
# Backend principal de la aplicación
# ============================================================


# ----------------------------
# 1. IMPORTACIONES
# ----------------------------

from contextlib import asynccontextmanager
import os
from pathlib import Path
import secrets
import socket
import time

import docker
import psutil
from fastapi import FastAPI, Depends, HTTPException
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.staticfiles import StaticFiles

from sqlmodel import Session, select

from app.database import get_session, create_db_and_tables
from app.models import Widget

security = HTTPBasic()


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
            _read_ts3_response(stream)

            stream.write(
                ("login " + _ts3_escape(username) + " " + _ts3_escape(password) + "\n").encode("utf-8")
            )
            stream.flush()
            _read_ts3_response(stream)

            stream.write(("use sid=" + server_id + "\n").encode("ascii"))
            stream.flush()
            _read_ts3_response(stream)

            stream.write(b"clientlist\n")
            stream.flush()
            client_response = _read_ts3_response(stream)

            stream.write(b"serverinfo\n")
            stream.flush()
            server_response = _read_ts3_response(stream)
            stream.write(b"quit\n")
            stream.flush()
            stream.close()

        client_records = client_response.split("|") if client_response else []
        user_count = sum("client_type=0" in record for record in client_records)
        server_info = {}
        for item in server_response.replace("\n", " ").split():
            if "=" in item:
                key, value = item.split("=", 1)
                server_info[key] = value
        return {
            "available": True,
            "clients": user_count,
            "max_clients": int(server_info.get("virtualserver_maxclients", "0")),
            "server_name": server_info.get("virtualserver_name", "TeamSpeak 3"),
        }
    except (OSError, RuntimeError, ValueError) as error:
        return {"available": False, "message": f"No se pudo consultar TeamSpeak: {error}"}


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
