from sqlalchemy.orm import Session

from backend.app.models.entities import Allocation, Member, Order, ProductionUpdate
from backend.app.services.allocation_service import (
    generate_allocation_recommendations,
    get_member_active_workload,
)


def run_work_allocation_agent(db: Session, order: Order) -> dict:
    """
    Work Allocation Agent:
    Evaluates current member assignments against skill match, fairness, and capacity,
    and recommends balanced assignments or redistribution when bottlenecks exist.
    """
    existing = db.query(Allocation).filter(Allocation.order_id == order.id).all()
    rec_bundle = generate_allocation_recommendations(db, order)

    total_assigned = sum(a.assigned_quantity for a in existing)
    unallocated = max(order.quantity - total_assigned, 0)

    overloaded_members = []
    underutilized_candidates = []
    for a in existing:
        m = db.query(Member).filter(Member.id == a.member_id).first()
        if not m:
            continue
        active_load = get_member_active_workload(db, m.id)
        prod_done = sum(
            r[0]
            for r in db.query(ProductionUpdate.units_completed)
            .filter(ProductionUpdate.allocation_id == a.id)
            .all()
        )
        remaining_on_order = max(a.assigned_quantity - prod_done, 0)
        if active_load > m.available_capacity:
            overloaded_members.append({
                "member_id": m.id,
                "member_name": m.full_name,
                "active_workload": active_load,
                "capacity": m.available_capacity,
                "remaining_on_order": remaining_on_order,
            })

    assigned_ids = {a.member_id for a in existing}
    for r in rec_bundle["recommendations"]:
        if r["remaining_capacity"] >= 20 and (r["member_id"] not in assigned_ids or r["existing_workload"] < r["available_capacity"] * 0.65):
            underutilized_candidates.append({
                "member_id": r["member_id"],
                "member_name": r["member_name"],
                "remaining_capacity": r["remaining_capacity"],
                "skills": r["skills"],
            })

    redistribution_suggestions = []
    if not existing:
        redistribution_suggestions.append(
            f"Order has {order.quantity} {order.unit} unassigned. Review the {len(rec_bundle['recommendations'])} member recommendations."
        )
    elif unallocated > 0:
        redistribution_suggestions.append(
            f"{unallocated} {order.unit} remain unallocated. Assign to available members with matching skills."
        )
    if overloaded_members and underutilized_candidates:
        src = overloaded_members[0]
        dst = underutilized_candidates[0]
        redistribution_suggestions.append(
            f"Shift 15–25 {order.unit} from {src['member_name']} (load {src['active_workload']}/{src['capacity']}) "
            f"to {dst['member_name']} ({dst['remaining_capacity']} {order.unit} free capacity)."
        )
    elif not redistribution_suggestions:
        redistribution_suggestions.append("Current workload distribution is balanced within member capacities.")

    return {
        "agent": "Work Allocation Agent",
        "order_id": order.id,
        "assigned_count": len(existing),
        "total_assigned": total_assigned,
        "unallocated_quantity": unallocated,
        "overloaded_members": overloaded_members,
        "available_relief_members": underutilized_candidates[:3],
        "redistribution_suggestions": redistribution_suggestions,
        "top_recommendations": rec_bundle["recommendations"][:4],
    }
