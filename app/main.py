
# ============================================================
# MASINGUILLA CONTROL DECK
# Backend principal de la aplicación
# ============================================================


# ----------------------------
# 1. IMPORTACIONES
# ----------------------------

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Depends
from fastapi.staticfiles import StaticFiles

from sqlmodel import Session, select

from app.database import get_session, create_db_and_tables
from app.models import Widget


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


# ----------------------------
# 4. API DE WIDGETS
# ----------------------------

# Obtener todos los widgets
@app.get("/api/widgets")
def get_widgets(session: Session = Depends(get_session)):

    widgets = session.exec(select(Widget)).all()

    return widgets


# Crear un nuevo widget
@app.post("/api/widgets")
def create_widget(
    widget: Widget,
    session: Session = Depends(get_session)
):

    session.add(widget)
    session.commit()
    session.refresh(widget)

    return widget


# Actualizar un widget existente
@app.patch("/api/widgets/{widget_id}")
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
@app.delete("/api/widgets/{widget_id}")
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
