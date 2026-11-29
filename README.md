# SahayakSHG — AI-Powered Order, Workforce and Earnings Management Platform for Women's Self-Help Groups

## Project Description
**SahayakSHG** is a production-structured full-stack operations, AI voice intake, workforce allocation, quality control, ML delivery risk assessment, and transparent earnings platform built for Women's Self-Help Groups (SHGs) in India.

## Problem Statement
Women's Self-Help Groups frequently coordinate bulk institutional and retail orders using paper notebooks, phone calls, and verbal agreements. This leads to:
- Ambiguous order specifications and under-priced quotes
- Uneven workload distribution across members
- Disputes over accepted vs. rejected units
- Delayed deliveries without early warning
- Lack of accessible, local-language earnings transparency for members

## Objectives
1. Enable multilingual voice-to-structured-order intake in Telugu, Hindi, Kannada, and English using browser Speech Recognition + Google Gemini structured extraction.
2. Provide deterministic cost, markup, margin, and break-even pricing calculations controlled by the backend.
3. Recommend transparent, reproducible, skill- and capacity-aware work allocations with human leader approval.
4. Track member-wise production, quality inspection outcomes, and deterministic accepted-unit earnings.
5. Predict order delivery delay risk using a real `scikit-learn` Random Forest model with explainable factors.
6. Maintain role-based security, financial reconciliation checks, and an append-only audit log.

## Implemented Features
- **Product Introduction Home Page (`/`)**: Plain-language academic & product overview explaining Self-Help Groups, potential challenges, the 11-step lifecycle, Sakhi Women's Self-Help Group live preview, AI/ML transparency, and one-click `Launch Interactive Demo` / `Start 10-Step Guided Project Demo`.
- **10-Step Guided Project Demo**: Interactive bottom walkthrough dock navigating live screens across all 10 stages (Introduction, Order Creation, Member Onboarding, Target Assignment, Production Tracking, Quality Inspection, Earnings & Payouts, Audio Accessibility, AI & ML Risk Engine, Conclusion).
- **Authentication & RBAC**: JWT + HttpOnly cookie authentication, `bcrypt` password hashing, Leader vs. Member roles, first-run SHG bootstrap, member self-registration, isolated Demo Mode (`is_demo=True`), and leader-only safe demo reset.
- **Live Operations Dashboard**: Real-time SQLite/PostgreSQL metrics (active/completed/pending/at-risk orders, members, assigned/completed/accepted units, pending/approved payouts, deadlines, workload bars, activity timeline).
- **Order Management & Pricing Engine**: Full CRUD, automatic `ORD-YYYY-NNN` codes, search/filter/sort/pagination, deterministic cost + markup vs. profit margin calculator, below-cost warnings.
- **AI Voice Order Intake (Screen 1)**: Web Speech API (`te-IN`, `hi-IN`, `kn-IN`, `en-IN`) with explicit microphone permission status, editable transcript fallback, and server-side Gemini (`gemini-4-hydrogen`) structured JSON extraction validated with Pydantic. Orders always require leader confirmation.
- **New Member Onboarding (`/members/new`) & Skill Management**: Dedicated member onboarding flow with skills (plus inline custom skill creation), max capacity, availability toggle, joining date, active status, and optional member login credentials.
- **Assign Work Target (`/targets/assign`) & Intelligent Work Allocation (Screen 2)**: Individual target assignment screen with live open order quantity, member capacity/workload, backend AI-recommended target, capacity override confirmation, plus batch weighted scoring across skill match, capacity, workload fairness, and reliability.
- **Order Progress & Quality Control (Screen 3)**: Circular progress ring, member-wise production cards, validated image photo uploads (JPEG/PNG/WebP magic-byte & size checks), and inline quality inspection (`accepted + rejected <= submitted`) driving earnings recalculation.
- **ML Delivery Risk Prediction**: `scikit-learn` `RandomForestClassifier` trained on a documented synthetic SHG dataset (`ml/datasets/shg_synthetic_orders.csv`), returning delay probability, risk category (`Low`/`Moderate`/`High`), feature explanations, and advisory actions.
- **Payout Summary, Reconciliation & Audit Logs (Screen 4)**: Deterministic earnings (`accepted_units * agreed_rate`), group payout summary with audio playback, group/individual payout approvals preventing inconsistent records, manual payment reference tracking, reconciliation reports, CSV export across 7 report types, and append-only audit logs.
- **Member Portal & Member Audio Playback (Screen 5)**: Simplified mobile-first member portal (`My Work`, `My Progress`, `My Earnings`, `Audio Earnings`, `Notifications`, `Profile`) and live database-driven Text-to-Speech summaries in Telugu, Hindi, Kannada, and English using `window.speechSynthesis`.

## Technology Stack
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Recharts, Lucide Icons, React Hook Form, Zod, TanStack Query.
- **Backend**: Python 3.11, FastAPI, SQLAlchemy 2.0, Pydantic v2, PyJWT, bcrypt, `google-genai`.
- **Database**: SQLite (default local) with PostgreSQL-ready ORM models.
- **ML**: `scikit-learn`, `pandas`, `numpy`, `joblib`.

## AI/ML Architecture (Honest Transparency)
1. **Gemini NLP Order Extraction (`backend/app/ai/gemini_order_extractor.py`)**:
   - Uses `gemini-4-hydrogen` on the server with `response_schema=GeminiExtractedOrderSchema`.
   - Requires `GEMINI_API_KEY` in the server environment; returns an explicit `503` message if not configured rather than fabricating fake AI outputs.
   - Never auto-approves orders.
2. **ML Delivery Risk Model (`ml/training/train_risk_model.py` & `backend/app/ml/risk_predictor.py`)**:
   - Uses a `scikit-learn` `Pipeline` (`SimpleImputer` -> `StandardScaler` -> `RandomForestClassifier`).
   - Because no genuine historical SHG order-delay dataset exists in the repository, the model is trained on a documented **1,500-row synthetic dataset** (`ml/scripts/generate_synthetic_dataset.py`).
   - Every prediction in the UI and API is explicitly labeled **"Synthetic-Data Estimate"**.
   - Test split evaluation on the synthetic dataset: Accuracy ~92.0%, F1 ~0.854, ROC-AUC ~0.974.

## System Architecture
```
React + TypeScript (Vite, Port 3000)
        │  (/api/*, /docs proxied via server.ts in dev)
        ▼
FastAPI Backend (Uvicorn, Port 8001)
  ├── Auth & RBAC (PyJWT + bcrypt + HttpOnly Cookie / Bearer)
  ├── Business Services (Pricing, Allocation, Earnings, Monitoring, Reconciliation)
  ├── AI Service (Google Gemini structured extraction)
  └── ML Service (scikit-learn RandomForest inference)
        │
        ▼
SQLAlchemy 2.0 ORM ──▶ SQLite (sahayakshg.db) / PostgreSQL
```

## Database Design
17 normalized tables in `backend/app/models/entities.py`:
`shg_groups`, `users`, `skills`, `member_skills`, `members`, `orders`, `order_pricing_history`, `allocations`, `production_updates`, `quality_inspections`, `earnings`, `payouts`, `approvals`, `notifications`, `audit_logs`, `risk_predictions`, `reconciliation_records`.

## API Architecture & Swagger Docs
All REST routes are mounted under `/api/*` and documented interactively at `/docs` (Swagger UI) and `/redoc`.

## Project Folder Structure
```
.
├── backend/
│   ├── app/
│   │   ├── ai/                 # Gemini structured order extraction
│   │   ├── api/                # FastAPI routers (auth, orders, members, ops, finance)
│   │   ├── core/               # Config, SQLAlchemy engine, JWT/bcrypt security
│   │   ├── ml/                 # scikit-learn inference service
│   │   ├── models/             # SQLAlchemy 2.0 normalized schema
│   │   ├── schemas/            # Pydantic v2 request/response schemas
│   │   └── services/           # Pricing, allocation, earnings, monitoring, seed, audit
│   ├── tests/                  # Pytest integration & unit test suite
│   ├── main.py                 # FastAPI entrypoint
│   ├── seed.py                 # Optional CLI demo dataset seeder
│   └── requirements.txt
├── ml/
│   ├── datasets/               # Synthetic SHG training CSV
│   ├── models/                 # Persisted .joblib model & evaluation JSON
│   ├── scripts/                # Synthetic dataset generator
│   └── training/               # scikit-learn training & evaluation pipeline
├── src/                        # React + TypeScript frontend (Vite root for Vercel/AI Studio)
│   ├── components/
│   ├── contexts/
│   ├── layouts/
│   ├── pages/                  # All 25 application pages (including Home, Add Member, Assign Target)
│   ├── services/
│   ├── types/
│   └── utils/
├── docs/
│   └── DEPLOYMENT.md
├── server.ts                   # Unified Node/Express + FastAPI bridge for port 3000
├── .env.example
└── package.json
```

## Setup & Installation

### 1. Environment Variables
Copy `.env.example` to `.env` and configure:
- `GEMINI_API_KEY`: Your Google AI Studio / Gemini API key (server-side only).
- `JWT_SECRET`: Strong random string for JWT signing.
- `DATABASE_URL`: Defaults to SQLite `sqlite:///./backend/sahayakshg.db`.

### 2. Python Backend & ML Setup
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

# Generate synthetic dataset and train the scikit-learn risk model
python ml/scripts/generate_synthetic_dataset.py
python ml/training/train_risk_model.py
```

### 3. Database Initialization & Optional Demo Seed
Database tables are initialized automatically on FastAPI startup (`init_db()`).
To optionally populate the local demonstration dataset via CLI:
```bash
python backend/seed.py
```
Or click **"Initialize Optional Demo Dataset"** on the first-run Login screen in the UI.

### 4. Frontend Setup & Running the Application
```bash
npm install
npm run dev
```
This launches the unified server on `http://localhost:3000` (and FastAPI internally on port `8001`, with Swagger docs at `http://localhost:3000/docs`).

## Running Tests
```bash
# Backend integration & unit tests (pytest)
.venv/bin/pytest -v backend/tests/test_sahayakshg.py

# Frontend TypeScript check & production build
npm run lint
npm run build
```

## Demo Credentials (Local Academic Demo Only)
> **Warning**: Never use demo credentials in a deployed production system. Remove or change them before public hosting.

When seeded via `backend/seed.py` or launched via **"Launch Interactive Demo"**:
- **SHG Group (Fictional Demo Dataset)**: Sakhi Women's Self-Help Group (Hyderabad, Telangana) — `ORD-DEMO-001` Hyderabad Handcrafts Collective: **600 Handmade Cotton Bags**, 20-day deadline, 525 completed / 75 pending, 500 accepted / 25 rejected @ ₹25 = **₹12,500**
- **Group Leader**: `kavitha.demo@sahayakshg.org` / `SahayakDemo@2026` (Kavitha Rao)
- **SHG Members (6 Fictional Members)**:
  - `anjali.demo@sahayakshg.org` — Anjali Devi (110 assigned, 100 completed, 100 accepted, 0 rejected = ₹2,500, Telugu)
  - `lakshmi.demo@sahayakshg.org` — Lakshmi N. (100 assigned, 90 completed, 90 accepted, 0 rejected = ₹2,250, Hindi)
  - `meena.demo@sahayakshg.org` — Meena Kumari (110 assigned, 95 completed, 95 accepted, 0 rejected = ₹2,375, Telugu)
  - `rani.demo@sahayakshg.org` — Rani Bai (100 assigned, 85 completed, 85 accepted, 0 rejected = ₹2,125, Kannada)
  - `fatima.demo@sahayakshg.org` — Fatima Begum (90 assigned, 80 completed, 75 accepted, 5 rejected = ₹1,875, Hindi)
  - `sunita.demo@sahayakshg.org` — Sunita Sharma (90 assigned, 75 completed, 55 accepted, 20 rejected = ₹1,375, English)

## Screenshots Section
*(Capture screenshots of the Leader Dashboard, Voice Order Intake, Intelligent Work Allocation, Order Progress & Quality, Payout Summary, and Member Audio Playback after starting the local demo for project report submission.)*

## Known Limitations & External Configuration
1. **Gemini API Extraction**: Requires a valid `GEMINI_API_KEY` set on the server. Without it, the endpoint returns a clear configuration notice and manual order entry remains fully functional.
2. **Browser Speech-to-Text & Text-to-Speech**: Uses the browser's Web Speech API (`SpeechRecognition`) and `SpeechSynthesis`. Availability of Telugu (`te-IN`), Hindi (`hi-IN`), and Kannada (`kn-IN`) voices depends on the user's browser and OS voice packs; an editable transcript and readable text summary fallback are always provided.
3. **ML Risk Training Data**: Trained on documented synthetic SHG data rather than historical field records.
4. **Payment Disbursements**: Payouts record manual bank/cash voucher references; no live UPI/Razorpay/NEFT payment gateway is integrated.
5. **Photo Uploads**: Stored on local server filesystem (`backend/uploads/`) for development; configure object storage for multi-instance cloud hosting.

## Future Improvements
- Collect real SHG order history to retrain and calibrate the delivery risk model on field data.
- Integrate server-side Whisper / Google Cloud Speech-to-Text for browsers lacking Web Speech API support.
- Add Alembic database migrations for multi-stage production PostgreSQL schema evolution.
- Integrate verified UPI/bank payout rail APIs with two-factor leader approval.
