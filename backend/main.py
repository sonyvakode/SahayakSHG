import threading
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from backend.app.api.agents import router as agents_router
from backend.app.api.auth import router as auth_router
from backend.app.api.catalog_customer import router as catalog_customer_router
from backend.app.api.finance_reports import router as finance_router
from backend.app.api.members_allocations import router as members_router
from backend.app.api.operations import router as operations_router
from backend.app.api.orders import router as orders_router
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal, init_db
from backend.app.models.entities import Member, Order
from backend.app.services.seed_service import (
    ensure_catalog_and_customer_seed,
    get_demo_group,
    reset_demo_dataset,
    seed_demo_dataset,
)

_bootstrap_lock = threading.Lock()
_bootstrapped = False


def _ensure_bootstrapped() -> None:
    global _bootstrapped
    if _bootstrapped:
        return
    with _bootstrap_lock:
        if _bootstrapped:
            return
        init_db()
        db = SessionLocal()
        try:
            grp = get_demo_group(db)
            if not grp:
                seed_demo_dataset(db)
            else:
                sunita = db.query(Member).filter(Member.group_id == grp.id, Member.full_name == "Sunita Sharma").first()
                sunita_skills = sorted([link.skill.name for link in sunita.skill_links if link.skill]) if sunita else []
                has_legacy_order = db.query(Order).filter(Order.group_id == grp.id, Order.order_code == "ORD-DEMO-001").first()
                if has_legacy_order or sunita_skills != ["Finishing", "Stitching"]:
                    reset_demo_dataset(db)
                else:
                    ensure_catalog_and_customer_seed(db, grp)
            _bootstrapped = True
        finally:
            db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _ensure_bootstrapped()
    yield


app = FastAPI(
    title="SahayakSHG API",
    description=(
        "AI-Powered Order, Workforce and Earnings Management Platform for "
        "Women's Self-Help Groups (SHGs). Swagger documentation at /docs."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def ensure_serverless_bootstrap(request: Request, call_next):
    if not _bootstrapped:
        _ensure_bootstrapped()
    return await call_next(request)


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(_request: Request, _exc: SQLAlchemyError):
    return JSONResponse(
        status_code=500,
        content={"detail": "A database error occurred while processing your request."},
    )


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "SahayakSHG FastAPI Backend",
        "gemini_configured": bool(settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "MY_GEMINI_API_KEY"),
    }


app.include_router(auth_router, prefix=settings.API_V1_PREFIX)
app.include_router(orders_router, prefix=settings.API_V1_PREFIX)
app.include_router(members_router, prefix=settings.API_V1_PREFIX)
app.include_router(operations_router, prefix=settings.API_V1_PREFIX)
app.include_router(finance_router, prefix=settings.API_V1_PREFIX)
app.include_router(agents_router, prefix=settings.API_V1_PREFIX)
app.include_router(catalog_customer_router, prefix=settings.API_V1_PREFIX)
