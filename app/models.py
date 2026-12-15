
from typing import Optional
from sqlmodel import SQLModel, Field


class Widget(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)

    # Identificación
    name: str
    widget_type: str

    # Organización
    page: str = "Inicio"
    position: int = 0
    width: int = 1
    height: int = 1

    # Estado
    visible: bool = True
    enabled: bool = True

    # Configuración adicional
    config: str = "{}"
