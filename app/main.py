
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi import Depends
from sqlmodel import Session, select

from app.database import get_session
from fastapi.staticfiles import StaticFiles

from app.database import create_db_and_tables
from app.models import Widget


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Crear las tablas al iniciar la aplicación
    create_db_and_tables()
    yield



app = FastAPI(
    title="Masinguilla Control Deck",
    description="Panel de control personal",
    version="0.1.0",
    lifespan=lifespan
)

@app.get("/api/widgets")
def get_widgets(session: Session = Depends(get_session)):
    widgets = session.exec(select(Widget)).all()
    return widgets

@app.post("/api/widgets")
def create_widget(widget: Widget, session: Session = Depends(get_session)):
    session.add(widget)
    session.commit()
    session.refresh(widget)
    return widget

@app.patch("/api/widgets/{widget_id}")
def update_widget(
    widget_id: int,
    widget_data: dict,
    session: Session = Depends(get_session)
):
    widget = session.get(Widget, widget_id)

    if not widget:
        return {"error": "Widget no encontrado"}

    for key, value in widget_data.items():
        if hasattr(widget, key) and key != "id":
            setattr(widget, key, value)

    session.add(widget)
    session.commit()
    session.refresh(widget)

    return widget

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

    return {"message": "Widget eliminado correctamente"}

BASE_DIR = Path(__file__).resolve().parent

app.mount(
    "/",
    StaticFiles(directory=BASE_DIR / "static", html=True),
    name="static"
)
