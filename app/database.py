
from pathlib import Path

from sqlmodel import SQLModel, Session, create_engine

# Ruta de almacenamiento de la base de datos
BASE_DIR = Path(__file__).resolve().parent
DATABASE_PATH = BASE_DIR / "control_deck.db"

# Conexión SQLite
DATABASE_URL = f"sqlite:///{DATABASE_PATH.as_posix()}"

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False}
)

# Crear las tablas de la base de datos
def create_db_and_tables():
    SQLModel.metadata.create_all(engine)

# Crear sesiones para consultar y modificar datos
def get_session():
    with Session(engine) as session:
        yield session
