from sqlalchemy.orm import Session

from backend.app.ml.risk_predictor import predict_order_delivery_risk
from backend.app.models.entities import Order
from backend.app.services.monitoring_service import compute_order_monitoring_snapshot


def run_deadline_risk_agent(db: Session, order: Order) -> dict:
    """
    Deadline-Risk Agent:
    Combines ML delivery risk classification with live monitoring pace alerts
    to surface early deadline warnings and actionable corrective steps.
    """
    monitoring = compute_order_monitoring_snapshot(db, order)
    risk = predict_order_delivery_risk(db, order, persist=False)

    corrective_actions: list[dict] = []
    if monitoring["assigned_units"] < order.quantity or risk["risk_category"] in ("High", "Moderate"):
        corrective_actions.append({
            "action": "Redistribute work",
            "reason": "Rebalance pending units toward available members with matching skills.",
            "route": f"/allocations?orderId={order.id}",
        })
    if risk["risk_category"] in ("High", "Moderate"):
        corrective_actions.append({
            "action": "Review member availability",
            "reason": "Check active member capacity and availability before assigning rush batches.",
            "route": "/members",
        })
        corrective_actions.append({
            "action": "Adjust internal targets",
            "reason": "Assign focused individual batch targets with clear deadlines and notes.",
            "route": f"/targets/assign?orderId={order.id}",
        })
    if monitoring["days_remaining"] <= 5 and monitoring["pending_units"] > 0:
        corrective_actions.append({
            "action": "Review deadline",
            "reason": f"Only {monitoring['days_remaining']} day(s) remain with {monitoring['pending_units']} {order.unit} pending.",
            "route": f"/orders/{order.id}",
        })
    if not corrective_actions:
        corrective_actions.append({
            "action": "Continue routine inspection",
            "reason": "Production pace and member capacity are aligned with the delivery date.",
            "route": f"/orders/{order.id}",
        })

    return {
        "agent": "Deadline-Risk Agent",
        "order_id": order.id,
        "risk_category": risk["risk_category"],
        "delay_probability_pct": risk["delay_probability_pct"],
        "days_remaining": monitoring["days_remaining"],
        "planned_progress_pct": monitoring["planned_progress_pct"],
        "actual_progress_pct": monitoring["actual_progress_pct"],
        "alerts": monitoring["alerts"],
        "corrective_actions": corrective_actions,
    }
