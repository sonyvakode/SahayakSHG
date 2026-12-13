import json
import math
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Optional

from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.models.entities import (
    Allocation,
    Member,
    Order,
    ProductionUpdate,
    QualityInspection,
    RiskPrediction,
)
from backend.app.services.allocation_service import get_member_active_workload


FEATURE_COLUMNS = [
    "order_quantity",
    "days_remaining",
    "total_workload",
    "assigned_member_count",
    "avg_member_workload",
    "completion_pct",
    "historical_completion_rate",
    "capacity_utilization",
    "skill_match_score",
    "past_delay_rate",
]

FEATURE_LABELS = {
    "order_quantity": "Order Quantity",
    "days_remaining": "Days Remaining",
    "total_workload": "Total Active Workload",
    "assigned_member_count": "Assigned Members",
    "avg_member_workload": "Avg Workload / Member",
    "completion_pct": "Completion Progress (%)",
    "historical_completion_rate": "Historical Completion Rate",
    "capacity_utilization": "Capacity Utilization",
    "skill_match_score": "Team Skill Match",
    "past_delay_rate": "Historical Delay Rate",
}

_MODEL_CACHE = None
_META_CACHE = None
_LIGHTWEIGHT_MODE = False


def _ensure_model_loaded():
    global _MODEL_CACHE, _META_CACHE, _LIGHTWEIGHT_MODE
    model_path = settings.ml_model_dir / "delivery_risk_model.joblib"
    meta_path = settings.ml_model_dir / "model_metadata.json"

    if _META_CACHE is None and meta_path.exists():
        _META_CACHE = json.loads(meta_path.read_text(encoding="utf-8"))

    if _LIGHTWEIGHT_MODE:
        return None, (_META_CACHE or {})

    try:
        import joblib
        import pandas as pd  # noqa: F401
        if not model_path.exists():
            from ml.training.train_risk_model import train_and_save
            train_and_save()
        if _MODEL_CACHE is None:
            _MODEL_CACHE = joblib.load(model_path)
    except Exception:
        _LIGHTWEIGHT_MODE = True
        _MODEL_CACHE = None

    return _MODEL_CACHE, (_META_CACHE or {})


def _predict_lightweight(features: dict) -> float:
    score = -1.1
    score += max(0.0, (1.0 - features["days_remaining"] / 15.0)) * 1.4
    score += max(0.0, (features["capacity_utilization"] - 0.8)) * 1.8
    score += max(0.0, (70.0 - features["completion_pct"]) / 70.0) * 1.1
    score += max(0.0, (0.75 - features["skill_match_score"])) * 1.2
    score += features["past_delay_rate"] * 1.5
    if features["raw_assigned_member_count"] == 0:
        score += 1.3
    return 1.0 / (1.0 + math.exp(-score))


def get_model_metadata() -> dict:
    _, meta = _ensure_model_loaded()
    return meta


def extract_order_features(db: Session, order: Order) -> dict:
    days_remaining = max((order.delivery_deadline - date.today()).days, 0)
    allocations = db.query(Allocation).filter(Allocation.order_id == order.id).all()
    assigned_member_count = len([a for a in allocations if a.assigned_quantity > 0])

    # Production & accepted progress on this order
    prod_rows = (
        db.query(ProductionUpdate.units_completed)
        .filter(ProductionUpdate.order_id == order.id)
        .all()
    )
    completed_units = sum(r[0] for r in prod_rows)
    completion_pct = round(min((completed_units / max(order.quantity, 1)) * 100.0, 100.0), 2)

    if assigned_member_count > 0:
        member_ids = [a.member_id for a in allocations if a.assigned_quantity > 0]
        members = db.query(Member).filter(Member.id.in_(member_ids)).all()
        workloads = [get_member_active_workload(db, m.id) for m in members]
        # Include this order's remaining if order is active
        total_workload = sum(workloads) if workloads else order.quantity
        total_workload = max(total_workload, max(order.quantity - completed_units, 0))
        avg_member_workload = round(total_workload / assigned_member_count, 2)
        total_capacity = sum(m.available_capacity for m in members)
        capacity_utilization = round(total_workload / max(total_capacity, 1), 3)
        historical_completion_rate = round(
            sum(m.historical_completion_rate for m in members) / len(members), 3
        )
        past_delay_rate = round(sum(m.past_delay_rate for m in members) / len(members), 3)

        try:
            req_skills = [s.lower() for s in json.loads(order.required_skills_json or "[]")]
        except Exception:
            req_skills = []
        if req_skills:
            match_scores = []
            for m in members:
                ms = [l.skill.name.lower() for l in m.skill_links if l.skill]
                matched = sum(1 for rs in req_skills if any(rs in s or s in rs for s in ms))
                match_scores.append(matched / len(req_skills))
            skill_match_score = round(sum(match_scores) / len(match_scores), 3)
        else:
            skill_match_score = 0.80
    else:
        # Unallocated order defaults to cautious capacity signal
        assigned_member_count = 0
        total_workload = order.quantity
        avg_member_workload = float(order.quantity)
        capacity_utilization = 1.35
        historical_completion_rate = 0.80
        skill_match_score = 0.50
        past_delay_rate = 0.20

    return {
        "order_quantity": int(order.quantity),
        "days_remaining": int(days_remaining),
        "total_workload": int(total_workload),
        "assigned_member_count": int(max(assigned_member_count, 1)),
        "raw_assigned_member_count": int(assigned_member_count),
        "avg_member_workload": float(avg_member_workload),
        "completion_pct": float(completion_pct),
        "historical_completion_rate": float(historical_completion_rate),
        "capacity_utilization": float(capacity_utilization),
        "skill_match_score": float(skill_match_score),
        "past_delay_rate": float(past_delay_rate),
    }


def predict_order_delivery_risk(db: Session, order: Order, persist: bool = True) -> dict:
    model, meta = _ensure_model_loaded()
    features = extract_order_features(db, order)

    if model is not None:
        import pandas as pd

        row_df = pd.DataFrame([{col: features[col] for col in FEATURE_COLUMNS}])
        delay_prob = float(model.predict_proba(row_df)[0][1])
    else:
        delay_prob = _predict_lightweight(features)

    # Domain safety adjustment if order has 0 assigned members and deadline is near
    if features["raw_assigned_member_count"] == 0 and features["days_remaining"] <= 10:
        delay_prob = max(delay_prob, 0.72)

    delay_prob = round(min(max(delay_prob, 0.01), 0.99), 4)

    if delay_prob >= 0.65:
        risk_category = "High"
    elif delay_prob >= 0.35:
        risk_category = "Moderate"
    else:
        risk_category = "Low"

    importances = meta.get("feature_importances", {})
    means = meta.get("training_feature_means", {})

    reasons = []
    if features["raw_assigned_member_count"] == 0:
        reasons.append({
            "feature": "assigned_member_count",
            "label": "No Members Assigned",
            "impact": "high",
            "detail": "Work has not been allocated to any SHG members yet.",
        })
    if features["capacity_utilization"] > 0.95:
        reasons.append({
            "feature": "capacity_utilization",
            "label": "High Capacity Utilization",
            "impact": "high",
            "detail": f"Assigned team workload is at {features['capacity_utilization'] * 100:.0f}% of capacity.",
        })
    if features["days_remaining"] <= 7 and features["completion_pct"] < 70:
        reasons.append({
            "feature": "days_remaining",
            "label": "Tight Deadline vs Progress",
            "impact": "high",
            "detail": f"Only {features['days_remaining']} days remain with {features['completion_pct']:.1f}% completed.",
        })
    if features["skill_match_score"] < 0.65:
        reasons.append({
            "feature": "skill_match_score",
            "label": "Partial Skill Alignment",
            "impact": "moderate",
            "detail": f"Average required skill match is {features['skill_match_score'] * 100:.0f}%.",
        })
    if features["past_delay_rate"] > 0.18:
        reasons.append({
            "feature": "past_delay_rate",
            "label": "Historical Delay Signal",
            "impact": "moderate",
            "detail": f"Assigned team's historical delay rate is {features['past_delay_rate'] * 100:.0f}%.",
        })
    if not reasons:
        reasons.append({
            "feature": "completion_pct",
            "label": "On-Track Pace & Capacity",
            "impact": "low",
            "detail": (
                f"{features['completion_pct']:.1f}% completed with {features['days_remaining']} days left "
                f"and {features['capacity_utilization'] * 100:.0f}% capacity utilization."
            ),
        })

    # Attach top model feature importances for transparency
    top_factors = sorted(
        [
            {
                "feature": col,
                "label": FEATURE_LABELS.get(col, col),
                "importance": round(float(importances.get(col, 0.1)), 4),
                "order_value": features[col],
                "training_baseline": means.get(col),
            }
            for col in FEATURE_COLUMNS
        ],
        key=lambda x: -x["importance"],
    )[:5]

    actions = []
    if features["raw_assigned_member_count"] == 0:
        actions.append("Generate and approve a workforce allocation immediately.")
    if features["capacity_utilization"] > 0.90 or risk_category in ("Moderate", "High"):
        actions.append("Increase allocation by adding available SHG members with matching skills.")
    if features["days_remaining"] <= 7 and features["completion_pct"] < 75:
        actions.append("Contact assigned members to verify daily output and check raw material availability.")
    if risk_category == "High":
        actions.append("Review delivery deadline with the buyer early if additional capacity is unavailable.")
    if not actions:
        actions.append("Continue routine production tracking and quality inspection checkpoints.")

    model_version = meta.get("model_version", "1.0.0-rf-synthetic")
    data_source_label = (
        "Synthetic-Data Estimate: RandomForestClassifier trained on documented synthetic SHG data "
        "(not historical field records)."
    )

    if persist:
        record = RiskPrediction(
            order_id=order.id,
            risk_category=risk_category,
            delay_probability=delay_prob,
            model_version=model_version,
            data_source_label=data_source_label,
            features_json=json.dumps(features),
            reasons_json=json.dumps(reasons),
            recommended_actions_json=json.dumps(actions),
        )
        db.add(record)
        db.flush()

    return {
        "order_id": order.id,
        "order_code": order.order_code,
        "product_name": order.product_name,
        "delivery_deadline": order.delivery_deadline.isoformat(),
        "risk_category": risk_category,
        "delay_probability": delay_prob,
        "delay_probability_pct": round(delay_prob * 100.0, 1),
        "is_estimate": True,
        "model_version": model_version,
        "data_source_label": data_source_label,
        "features": features,
        "reasons": reasons,
        "top_model_factors": top_factors,
        "recommended_actions": actions,
        "predicted_at": datetime.now(timezone.utc).isoformat(),
    }
