# SahayakSHG Deployment & PostgreSQL Migration Guide

## 1. Local / Academic Demo Architecture

In local development and AI Studio, `server.ts` starts the Python FastAPI backend (`uvicorn backend.main:app --port 8000`) and serves the Vite React application on port `3000`, proxying `/api/*`, `/docs`, `/redoc`, and `/openapi.json` to FastAPI.

## 2. Frontend Deployment (Vercel)

1. Push the repository to GitHub (ensure `.env`, `.venv`, `*.db`, and `backend/uploads/*` are excluded by `.gitignore`).
2. Import the repository in **Vercel**:
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Configure `vercel.json` rewrites if hosting frontend separately from Render backend:
   ```json
   {
     "rewrites": [
       { "source": "/api/(.*)", "destination": "https://your-fastapi-backend.onrender.com/api/$1" },
       { "source": "/(.*)", "destination": "/index.html" }
     ]
   }
   ```
4. Never place `GEMINI_API_KEY` or `JWT_SECRET` in Vercel frontend environment variables.

## 3. Backend Deployment (Render / Railway / Cloud Run)

1. Create a Python Web Service on **Render**:
   - **Build Command**: `pip install -r backend/requirements.txt && python ml/training/train_risk_model.py`
   - **Start Command**: `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
2. Set Environment Variables in the Render dashboard:
   - `GEMINI_API_KEY` — Your Google Gemini API key
   - `JWT_SECRET` — A 64-character cryptographically random secret
   - `DATABASE_URL` — Managed PostgreSQL connection string (e.g., `postgresql+psycopg://user:pass@host:5432/sahayakshg`)
   - `ALLOWED_ORIGINS` — Your Vercel frontend URL (`https://your-app.vercel.app`)
   - `APP_URL` — Your Vercel frontend URL

## 4. Migrating from SQLite to PostgreSQL

SahayakSHG uses **SQLAlchemy 2.0** declarative models without SQLite-specific raw SQL:
1. Install the PostgreSQL driver (`pip install psycopg[binary]`).
2. Update `DATABASE_URL` in `.env` from `sqlite:///./backend/sahayakshg.db` to `postgresql+psycopg://<user>:<password>@<host>:5432/<dbname>`.
3. Start FastAPI (`uvicorn backend.main:app`) or run `python -c "from backend.app.core.database import init_db; init_db()"` to create all 17 normalized tables, foreign keys, constraints, and indexes automatically.
4. For production photo evidence persistence on ephemeral containers (like Render free tier), attach a persistent disk at `UPLOAD_DIR` or replace local disk storage in `backend/app/api/operations.py` with S3/GCS object storage.
