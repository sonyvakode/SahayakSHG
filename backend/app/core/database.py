from sqlalchemy import create_engine, event
from sqlalchemy import inspect as sqlalchemy_inspect
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from backend.app.core.config import settings


def _build_engine(database_url: str):
    is_sqlite = database_url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    eng = create_engine(
        database_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        future=True,
    )
    if is_sqlite:
        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    return eng


engine = _build_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_sqlite_columns() -> None:
    if not settings.DATABASE_URL.startswith("sqlite"):
        return
    with engine.begin() as conn:
        def _cols(table: str) -> set[str]:
            return {row[1] for row in conn.exec_driver_sql(f"PRAGMA table_info({table})").fetchall()}

        if "is_demo" not in _cols("shg_groups"):
            conn.exec_driver_sql("ALTER TABLE shg_groups ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT 0")
        if "is_demo" not in _cols("users"):
            conn.exec_driver_sql("ALTER TABLE users ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT 0")
        if "is_available" not in _cols("members"):
            conn.exec_driver_sql("ALTER TABLE members ADD COLUMN is_available BOOLEAN NOT NULL DEFAULT 1")
        if "target_deadline" not in _cols("allocations"):
            conn.exec_driver_sql("ALTER TABLE allocations ADD COLUMN target_deadline DATE")
        if "required_skills_json" not in _cols("allocations"):
            conn.exec_driver_sql("ALTER TABLE allocations ADD COLUMN required_skills_json TEXT")
        if "notes" not in _cols("allocations"):
            conn.exec_driver_sql("ALTER TABLE allocations ADD COLUMN notes TEXT")
        if "client_submission_id" not in _cols("production_updates"):
            conn.exec_driver_sql("ALTER TABLE production_updates ADD COLUMN client_submission_id VARCHAR(100)")
        if "organization_name" not in _cols("users"):
            conn.exec_driver_sql("ALTER TABLE users ADD COLUMN organization_name VARCHAR(160)")
        order_cols = _cols("orders")
        if "customer_user_id" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN customer_user_id INTEGER")
        if "customer_request_id" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN customer_request_id INTEGER")
        if "quotation_id" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN quotation_id INTEGER")
        if "delivery_location" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN delivery_location VARCHAR(255)")
        if "customer_status" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN customer_status VARCHAR(50)")
        if "dispatch_carrier" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN dispatch_carrier VARCHAR(120)")
        if "dispatch_tracking_ref" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN dispatch_tracking_ref VARCHAR(120)")
        if "dispatched_at" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN dispatched_at DATETIME")
        if "delivered_at" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN delivered_at DATETIME")
        if "dispatch_notes" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE orders ADD COLUMN dispatch_notes TEXT")


def init_db() -> None:
    # Import models so metadata is registered before create_all
    import backend.app.models.entities  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_columns()
    if "scorecard_json" not in {
        column["name"] for column in sqlalchemy_inspect(engine).get_columns("quality_inspections")
    }:
        with engine.begin() as conn:
            conn.exec_driver_sql("ALTER TABLE quality_inspections ADD COLUMN scorecard_json TEXT")
