from sqlalchemy.orm import Session

from backend.app.models.entities import Allocation, Member, Order, ProductionUpdate, QualityInspection


def run_production_quality_agent(db: Session, order: Order) -> dict:
    """
    Production and Quality Agent:
    Tracks live completed output, pending inspection backlog, acceptance rate,
    and rework notes from persisted production and quality inspection records.
    """
    allocs = db.query(Allocation).filter(Allocation.order_id == order.id).all()
    prod_rows = db.query(ProductionUpdate).filter(ProductionUpdate.order_id == order.id).all()
    qi_rows = db.query(QualityInspection).filter(QualityInspection.order_id == order.id).all()

    completed = sum(p.units_completed for p in prod_rows)
    accepted = sum(q.accepted_quantity for q in qi_rows)
    rejected = sum(q.rejected_quantity for q in qi_rows)
    inspected = accepted + rejected
    awaiting_inspection = max(completed - inspected, 0)
    pending_production = max(order.quantity - completed, 0)

    rejection_rate_pct = round((rejected / inspected) * 100.0, 1) if inspected > 0 else 0.0
    completion_pct = round(min((completed / max(order.quantity, 1)) * 100.0, 100.0), 1)

    bottlenecks = []
    for a in allocs:
        m = db.query(Member).filter(Member.id == a.member_id).first()
        m_prod = sum(p.units_completed for p in prod_rows if p.member_id == a.member_id)
        m_acc = sum(q.accepted_quantity for q in qi_rows if q.member_id == a.member_id)
        m_rej = sum(q.rejected_quantity for q in qi_rows if q.member_id == a.member_id)
        if m_rej > 0:
            bottlenecks.append(
                f"{m.full_name if m else 'Member'} has {m_rej} {order.unit} marked for rework."
            )
        elif a.assigned_quantity > 0 and m_prod < a.assigned_quantity * 0.5:
            bottlenecks.append(
                f"{m.full_name if m else 'Member'} is at {m_prod}/{a.assigned_quantity} {order.unit} completed."
            )
        elif m_prod > (m_acc + m_rej):
            bottlenecks.append(
                f"{m_prod - (m_acc + m_rej)} {order.unit} submitted by {m.full_name if m else 'Member'} await quality inspection."
            )

    return {
        "agent": "Production and Quality Agent",
        "order_id": order.id,
        "completed_units": completed,
        "pending_production_units": pending_production,
        "completion_pct": completion_pct,
        "accepted_units": accepted,
        "rejected_units": rejected,
        "awaiting_inspection_units": awaiting_inspection,
        "rejection_rate_pct": rejection_rate_pct,
        "bottlenecks": bottlenecks[:5],
    }
