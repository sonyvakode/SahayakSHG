import hashlib
import json
import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[3]
load_dotenv(PROJECT_ROOT / ".env", override=False)


def _load_firebase_project_id() -> str | None:
    env_pid = (os.environ.get("FIREBASE_PROJECT_ID") or "").strip()
    if env_pid and env_pid != "remixed-project-id":
        return env_pid
    cfg_path = PROJECT_ROOT / "firebase-applet-config.json"
    if cfg_path.exists():
        try:
            data = json.loads(cfg_path.read_text(encoding="utf-8"))
            pid = (data.get("projectId") or "").strip()
            if pid and pid != "remixed-project-id":
                return pid
        except Exception:
            pass
    return None


def _resolve_database_url() -> str:
    explicit = (os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL") or "").strip()
    if explicit:
        if explicit.startswith("postgres://"):
            return explicit.replace("postgres://", "postgresql+psycopg://", 1)
        return explicit
    if os.environ.get("VERCEL"):
        return "sqlite:////tmp/sahayakshg.db"
    return f"sqlite:///{(PROJECT_ROOT / 'backend' / 'sahayakshg.db').as_posix()}"


# Ephemeral runtime fallback if JWT_SECRET is not provided in environment
_RUNTIME_JWT_FALLBACK = secrets.token_urlsafe(48)


def _resolve_jwt_secret() -> str:
    explicit = (os.environ.get("JWT_SECRET") or "").strip()
    if explicit:
        return explicit
    if os.environ.get("VERCEL") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"):
        parts = [
            os.environ.get("VERCEL_PROJECT_ID") or "",
            os.environ.get("VERCEL_DEPLOYMENT_ID") or "",
            os.environ.get("VERCEL_URL") or "",
            os.environ.get("AWS_LAMBDA_FUNCTION_NAME") or "",
            os.environ.get("VERCEL_GIT_COMMIT_SHA") or "",
            os.environ.get("VERCEL_ENV") or "",
        ]
        seed = "|".join(p for p in parts if p)
        if seed:
            print("[config] Warning: JWT_SECRET env var not set; using deployment-scoped ephemeral signing key.")
            return hashlib.sha256(seed.encode("utf-8")).hexdigest()
    return _RUNTIME_JWT_FALLBACK


class Settings:
    PROJECT_NAME: str = "SahayakSHG API"
    API_V1_PREFIX: str = "/api"

    DATABASE_URL: str = _resolve_database_url()

    GEMINI_API_KEY: str | None = os.environ.get("GEMINI_API_KEY") or None
    GEMINI_MODEL: str = "gemini-4-hydrogen"

    FIREBASE_PROJECT_ID: str | None = _load_firebase_project_id()

    JWT_SECRET: str = _resolve_jwt_secret()
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.environ.get("ACCESS_TOKEN_EXPIRE_MINUTES", "480"))

    APP_URL: str = os.environ.get("APP_URL", "http://localhost:3000")

    @property
    def allowed_origins(self) -> list[str]:
        raw = os.environ.get(
            "ALLOWED_ORIGINS",
            "http://localhost:3000,http://127.0.0.1:3000",
        )
        origins = [o.strip() for o in raw.split(",") if o.strip()]
        if self.APP_URL and self.APP_URL not in origins:
            origins.append(self.APP_URL)
        vercel_url = (os.environ.get("VERCEL_URL") or "").strip()
        if vercel_url:
            full_vercel = vercel_url if vercel_url.startswith("http") else f"https://{vercel_url}"
            if full_vercel not in origins:
                origins.append(full_vercel)
        return origins

    @property
    def upload_dir(self) -> Path:
        raw_dir = os.environ.get("UPLOAD_DIR")
        if raw_dir:
            p = Path(raw_dir)
        elif os.environ.get("VERCEL"):
            p = Path("/tmp/sahayakshg_uploads")
        else:
            p = PROJECT_ROOT / "backend" / "uploads"
        if not p.is_absolute():
            p = PROJECT_ROOT / p
        p.mkdir(parents=True, exist_ok=True)
        return p.resolve()

    @property
    def ml_model_dir(self) -> Path:
        return PROJECT_ROOT / "ml" / "models"


settings = Settings()
