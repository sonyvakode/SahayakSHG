from datetime import date, datetime, timezone
from sqlalchemy.orm import Session

from backend.app.models.entities import (
    Allocation,
    Earning,
    Order,
    Payout,
    ProductionUpdate,
    QualityInspection,
)


def compute_order_monitoring_snapshot(db: Session, order: Order) -> dict:
    today = date.today()
    created_date = order.created_at.date() if order.created_at else today
    total_duration = max((order.delivery_deadline - created_date).days, 1)
    elapsed_days = max((today - created_date).days, 0)
    days_remaining = (order.delivery_deadline - today).days

    planned_progress_pct = round(min(max((elapsed_days / total_duration) * 100.0, 0.0), 100.0), 1)
    planned_units = int(round((planned_progress_pct / 100.0) * order.quantity))

    allocations = db.query(Allocation).filter(Allocation.order_id == order.id).all()
    assigned_units = sum(a.assigned_quantity for a in allocations)

    prod_rows = (
        db.query(ProductionUpdate)
        .filter(ProductionUpdate.order_id == order.id)
        .order_by(ProductionUpdate.created_at.desc())
        .all()
    )
    completed_units = sum(p.units_completed for p in prod_rows)
    latest_prod_date = prod_rows[0].created_at.date() if prod_rows else None

    qi_rows = db.query(QualityInspection).filter(QualityInspection.order_id == order.id).all()
    accepted_units = sum(q.accepted_quantity for q in qi_rows)
    rejected_units = sum(q.rejected_quantity for q in qi_rows)
    inspected_total = accepted_units + rejected_units

    actual_progress_pct = round(min((completed_units / max(order.quantity, 1)) * 100.0, 100.0), 1)
    accepted_progress_pct = round(min((accepted_units / max(order.quantity, 1)) * 100.0, 100.0), 1)
    pending_units = max(order.quantity - accepted_units, 0)

    alerts = []
    if order.status not in ("completed", "delivered", "cancelled"):
        if days_remaining < 0:
            alerts.append({
                "severity": "high",
                "type": "deadline_overdue",
                "message": f"Deadline passed {abs(days_remaining)} day(s) ago with {pending_units} pending units.",
            })
        elif days_remaining <= 5 and accepted_units < order.quantity:
            alerts.append({
                "severity": "high",
                "type": "deadline_approaching",
                "message": f"Only {days_remaining} day(s) left before deadline; {pending_units} units pending.",
            })

        if planned_progress_pct - actual_progress_pct >= 15.0:
            alerts.append({
                "severity": "moderate",
                "type": "below_planned_pace",
                "message": f"Actual production ({actual_progress_pct}%) is behind planned pace ({planned_progress_pct}%).",
            })

        if latest_prod_date and (today - latest_prod_date).days >= 4 and completed_units < order.quantity:
            alerts.append({
                "severity": "moderate",
                "type": "progress_stalled",
                "message": f"No production updates logged in {(today - latest_prod_date).days} days.",
            })

    if inspected_total > 0 and (rejected_units / inspected_total) > 0.12:
        rej_pct = round((rejected_units / inspected_total) * 100.0, 1)
        alerts.append({
            "severity": "high",
            "type": "high_rejection_rate",
            "message": f"Quality rejection rate is {rej_pct}% ({rejected_units}/{inspected_total} inspected units).",
        })

    # Check if accepted units differ from payout snapshots
    earnings = db.query(Earning).filter(Earning.order_id == order.id).all()
    payouts = db.query(Payout).filter(Payout.order_id == order.id).all()
    expected_amt = round(sum(e.total_earnings for e in earnings), 2)
    payout_amt = round(sum(p.amount for p in payouts), 2)
    if expected_amt > 0 and abs(expected_amt - payout_amt) > 0.01:
        alerts.append({
            "severity": "moderate",
            "type": "reconciliation_needed",
            "message": f"Earnings (₹{expected_amt:,.2f}) vs payout records (₹{payout_amt:,.2f}) require reconciliation.",
        })

    return {
        "order_id": order.id,
        "order_code": order.order_code,
        "product_name": order.product_name,
        "status": order.status,
        "delivery_deadline": order.delivery_deadline.isoformat(),
        "days_remaining": days_remaining,
        "order_quantity": order.quantity,
        "assigned_units": assigned_units,
        "planned_units": planned_units,
        "planned_progress_pct": planned_progress_pct,
        "completed_units": completed_units,
        "actual_progress_pct": actual_progress_pct,
        "accepted_units": accepted_units,
        "rejected_units": rejected_units,
        "accepted_progress_pct": accepted_progress_pct,
        "pending_units": pending_units,
        "alerts": alerts,
    }
