from sqlalchemy.orm import Session

from backend.app.agents.deadline_risk_agent import run_deadline_risk_agent
from backend.app.agents.earnings_payout_agent import run_earnings_payout_agent
from backend.app.agents.pricing_agent import run_pricing_agent
from backend.app.agents.production_quality_agent import run_production_quality_agent
from backend.app.agents.work_allocation_agent import run_work_allocation_agent
from backend.app.core.config import settings
from backend.app.ml.risk_predictor import get_model_metadata
from backend.app.models.entities import Order

AGENT_REGISTRY = [
    {
        "id": "order_intake",
        "name": "Order Intake Agent",
        "purpose": "Extracts structured bulk orders from Telugu, Hindi, Kannada, and English voice or text and flags missing inputs for leader review.",
        "mode": "Gemini + Multilingual Fallback",
    },
    {
        "id": "pricing",
        "name": "Pricing Agent",
        "purpose": "Calculates break-even cost, markup, profit margin, and fair per-unit member labour rates deterministically.",
        "mode": "Deterministic Financial Engine",
    },
    {
        "id": "work_allocation",
        "name": "Work Allocation Agent",
        "purpose": "Matches required order skills, remaining member capacity, and workload fairness with transparent explanations.",
        "mode": "Multi-Factor Optimization Engine",
    },
    {
        "id": "production_quality",
        "name": "Production and Quality Agent",
        "purpose": "Monitors completed units, uninspected submissions, accepted piece counts, and rework bottlenecks.",
        "mode": "Live Database Operations Engine",
    },
    {
        "id": "deadline_risk",
        "name": "Deadline-Risk Agent",
        "purpose": "Predicts delivery delay probability using the trained scikit-learn classifier and recommends early corrective steps.",
        "mode": "Scikit-Learn RandomForest + Pace Monitor",
    },
    {
        "id": "earnings_payout",
        "name": "Earnings and Payout Agent",
        "purpose": "Computes exact accepted-unit earnings, checks reconciliation consistency, and prepares regional audio summaries.",
        "mode": "Deterministic Ledger & Speech Engine",
    },
]


def get_agents_status_payload() -> dict:
    gemini_ready = bool(settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "MY_GEMINI_API_KEY")
    ml_meta = get_model_metadata()
    return {
        "orchestrator": "SahayakSHG Multi-Agent Coordinator",
        "gemini_configured": gemini_ready,
        "ml_model_version": ml_meta.get("model_version", "1.0.0-rf-synthetic"),
        "agents": [
            {
                **agent,
                "status": "active",
                "external_dependency": agent["id"] == "order_intake",
                "fallback_ready": True,
            }
            for agent in AGENT_REGISTRY
        ],
    }


def run_order_lifecycle_agents(db: Session, order: Order, lang: str = "en") -> dict:
    """
    Coordinates the operational agents for a given order without overwriting
    human approval decisions.
    """
    return {
        "order_id": order.id,
        "order_code": order.order_code,
        "product_name": order.product_name,
        "order_status": order.status,
        "pricing": run_pricing_agent(order),
        "work_allocation": run_work_allocation_agent(db, order),
        "production_quality": run_production_quality_agent(db, order),
        "deadline_risk": run_deadline_risk_agent(db, order),
        "earnings_payout": run_earnings_payout_agent(db, order, lang=lang),
    }
