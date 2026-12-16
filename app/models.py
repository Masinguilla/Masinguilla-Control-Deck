
from datetime import datetime, timezone
from typing import List, Optional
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


class Task(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    title: str
    completed: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class TaskCreate(SQLModel):
    title: str


class TaskUpdate(SQLModel):
    title: Optional[str] = None
    completed: Optional[bool] = None


class PlannerEntry(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    entry_date: str = Field(index=True)
    title: str
    kind: str = "task"
    completed: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class PlannerEntryCreate(SQLModel):
    entry_date: str
    title: str
    kind: str = "task"


class PlannerEntryUpdate(SQLModel):
    title: Optional[str] = None
    completed: Optional[bool] = None
    entry_date: Optional[str] = None


class HomeAssistantFavorite(SQLModel, table=True):
    entity_id: str = Field(primary_key=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class HomeAssistantFavoriteSetup(SQLModel, table=True):
    id: int = Field(default=1, primary_key=True)
    defaults_imported: bool = True


class HomeAssistantFavoritesUpdate(SQLModel):
    entity_ids: List[str]
