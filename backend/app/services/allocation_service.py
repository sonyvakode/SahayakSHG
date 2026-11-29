import json
from sqlalchemy.orm import Session

from backend.app.models.entities import Allocation, Member, Order, ProductionUpdate


def get_member_active_workload(db: Session, member_id: int, exclude_order_id: int | None = None) -> int:
    """Remaining uncompleted units assigned to a member across active orders."""
    query = (
        db.query(Allocation, Order)
        .join(Order, Allocation.order_id == Order.id)
        .filter(
            Allocation.member_id == member_id,
            Order.status.notin_(["completed", "delivered", "cancelled"]),
        )
    )
    if exclude_order_id is not None:
        query = query.filter(Order.id != exclude_order_id)

    total_remaining = 0
    for alloc, _order in query.all():
        completed = (
            db.query(ProductionUpdate)
            .filter(ProductionUpdate.allocation_id == alloc.id)
            .with_entities(ProductionUpdate.units_completed)
            .all()
        )
        completed_sum = sum(row[0] for row in completed)
        total_remaining += max(alloc.assigned_quantity - completed_sum, 0)
    return total_remaining


def generate_allocation_recommendations(
    db: Session,
    order: Order,
    *,
    skill_weight: float = 0.35,
    capacity_weight: float = 0.30,
    workload_fairness_weight: float = 0.25,
    reliability_weight: float = 0.10,
) -> dict:
    """
    Transparent, reproducible, deterministic workforce allocation recommendation engine.
    Returns per-member scores, natural-language reasoning, and capacity-bounded quantities.
    """
    total_w = skill_weight + capacity_weight + workload_fairness_weight + reliability_weight
    if total_w <= 0:
        skill_weight, capacity_weight, workload_fairness_weight, reliability_weight = 0.35, 0.30, 0.25, 0.10
        total_w = 1.0
    sw = skill_weight / total_w
    cw = capacity_weight / total_w
    ww = workload_fairness_weight / total_w
    rw = reliability_weight / total_w

    try:
        required_skills = [s.strip().lower() for s in json.loads(order.required_skills_json or "[]") if s.strip()]
    except Exception:
        required_skills = []

    members = (
        db.query(Member)
        .filter(
            Member.group_id == order.group_id,
            Member.active_status.is_(True),
            Member.is_available.is_(True),
        )
        .order_by(Member.id.asc())
        .all()
    )

    if not members:
        return {
            "order_id": order.id,
            "order_quantity": order.quantity,
            "total_recommended": 0,
            "unallocated_quantity": order.quantity,
            "recommendations": [],
            "weights_used": {
                "skill_weight": round(sw, 3),
                "capacity_weight": round(cw, 3),
                "workload_fairness_weight": round(ww, 3),
                "reliability_weight": round(rw, 3),
            },
        }

    candidates = []
    for m in members:
        member_skill_names = [link.skill.name.lower() for link in m.skill_links if link.skill]
        existing_workload = get_member_active_workload(db, m.id, exclude_order_id=order.id)
        remaining_capacity = max(m.available_capacity - existing_workload, 0)

        if required_skills:
            matched = [s for s in required_skills if any(s in ms or ms in s for ms in member_skill_names)]
            skill_score = len(matched) / len(required_skills)
        else:
            matched = member_skill_names[:2]
            skill_score = 0.75 if member_skill_names else 0.40

        capacity_ratio = min(remaining_capacity / max(order.quantity, 1), 1.0)
        # Normalize remaining capacity relative to member's total capacity for fairness
        if m.available_capacity > 0:
            fairness_score = max(0.0, 1.0 - (existing_workload / m.available_capacity))
        else:
            fairness_score = 0.0

        reliability_score = max(0.0, min(1.0, m.historical_completion_rate * (1.0 - m.past_delay_rate * 0.5)))

        composite = (
            sw * skill_score
            + cw * capacity_ratio
            + ww * fairness_score
            + rw * reliability_score
        )
        # Prioritize members with positive remaining capacity
        effective_priority = composite if remaining_capacity > 0 else composite * 0.05

        candidates.append(
            {
                "member": m,
                "member_skills": [link.skill.name for link in m.skill_links if link.skill],
                "matched_skills": matched,
                "existing_workload": existing_workload,
                "remaining_capacity": remaining_capacity,
                "skill_score": round(skill_score, 3),
                "capacity_score": round(capacity_ratio, 3),
                "fairness_score": round(fairness_score, 3),
                "reliability_score": round(reliability_score, 3),
                "composite_score": round(composite, 4),
                "effective_priority": effective_priority,
                "recommended_quantity": 0,
            }
        )

    # Distribute order quantity proportionally across candidates with remaining capacity
    eligible = [c for c in candidates if c["remaining_capacity"] > 0]
    remaining_to_assign = order.quantity

    # Iterative proportional fill respecting each member's remaining capacity
    while remaining_to_assign > 0 and eligible:
        weight_sum = sum(max(c["effective_priority"], 0.01) for c in eligible)
        assigned_this_round = 0
        next_eligible = []
        for idx, c in enumerate(eligible):
            cap_left = c["remaining_capacity"] - c["recommended_quantity"]
            if cap_left <= 0:
                continue
            share_float = remaining_to_assign * (max(c["effective_priority"], 0.01) / weight_sum)
            give = min(cap_left, max(1, int(round(share_float))) if remaining_to_assign >= len(eligible) else 1)
            give = min(give, remaining_to_assign - assigned_this_round)
            if give > 0:
                c["recommended_quantity"] += give
                assigned_this_round += give
            if c["remaining_capacity"] - c["recommended_quantity"] > 0:
                next_eligible.append(c)
            if assigned_this_round >= remaining_to_assign:
                break
        remaining_to_assign -= assigned_this_round
        if assigned_this_round == 0:
            break
        eligible = next_eligible

    recommendations = []
    for c in sorted(candidates, key=lambda x: (-x["recommended_quantity"], -x["composite_score"])):
        m = c["member"]
        qty = c["recommended_quantity"]
        skill_phrase = (
            f"matching {', '.join(c['matched_skills'])} skills"
            if c["matched_skills"]
            else f"available general skills ({', '.join(c['member_skills']) or 'none listed'})"
        )
        workload_phrase = (
            "low existing workload"
            if c["fairness_score"] >= 0.70
            else "moderate existing workload"
            if c["fairness_score"] >= 0.35
            else "high existing workload"
        )
        if qty > 0:
            reasoning = (
                f"{m.full_name} is recommended {qty} {order.unit} because she has {skill_phrase}, "
                f"{c['remaining_capacity']} {order.unit} of remaining capacity (out of {m.available_capacity}), "
                f"and {workload_phrase} ({c['existing_workload']} active units)."
            )
        else:
            reasoning = (
                f"{m.full_name} is recommended 0 {order.unit} because her remaining capacity is "
                f"{c['remaining_capacity']} {order.unit} ({c['existing_workload']} active units out of {m.available_capacity})."
            )

        recommendations.append(
            {
                "member_id": m.id,
                "member_code": m.member_code,
                "member_name": m.full_name,
                "skills": c["member_skills"],
                "available_capacity": m.available_capacity,
                "existing_workload": c["existing_workload"],
                "remaining_capacity": c["remaining_capacity"],
                "recommended_quantity": qty,
                "score": round(c["composite_score"] * 100.0, 1),
                "score_breakdown": {
                    "skill_match": round(c["skill_score"] * 100.0, 1),
                    "capacity_headroom": round(c["capacity_score"] * 100.0, 1),
                    "workload_fairness": round(c["fairness_score"] * 100.0, 1),
                    "reliability": round(c["reliability_score"] * 100.0, 1),
                },
                "reasoning": reasoning,
            }
        )

    total_rec = sum(r["recommended_quantity"] for r in recommendations)
    return {
        "order_id": order.id,
        "order_code": order.order_code,
        "order_quantity": order.quantity,
        "total_recommended": total_rec,
        "unallocated_quantity": max(order.quantity - total_rec, 0),
        "recommendations": recommendations,
        "weights_used": {
            "skill_weight": round(sw, 3),
            "capacity_weight": round(cw, 3),
            "workload_fairness_weight": round(ww, 3),
            "reliability_weight": round(rw, 3),
        },
    }


def recommend_single_member_target(db: Session, order: Order, member: Member) -> dict:
    """Computes target assignment recommendation context for a specific (order, member) pair."""
    existing_workload = get_member_active_workload(db, member.id, exclude_order_id=order.id)
    available_capacity = max(member.available_capacity - existing_workload, 0)
    member_skills = [link.skill.name for link in member.skill_links if link.skill]

    existing_alloc = (
        db.query(Allocation)
        .filter(Allocation.order_id == order.id, Allocation.member_id == member.id)
        .first()
    )
    other_assigned = sum(
        r[0]
        for r in db.query(Allocation.assigned_quantity)
        .filter(Allocation.order_id == order.id, Allocation.member_id != member.id)
        .all()
    )
    order_remaining_to_allocate = max(order.quantity - other_assigned, 0)

    rec_bundle = generate_allocation_recommendations(db, order)
    rec_item = next((r for r in rec_bundle["recommendations"] if r["member_id"] == member.id), None)

    if not member.active_status or not member.is_available:
        recommended_target = 0
        reasoning = (
            f"{member.full_name} is currently marked "
            f"{'inactive' if not member.active_status else 'unavailable'} and has a recommended target of 0 {order.unit}."
        )
        score = 0.0
    elif rec_item:
        recommended_target = min(rec_item["recommended_quantity"], available_capacity, order_remaining_to_allocate)
        if recommended_target == 0 and available_capacity > 0 and order_remaining_to_allocate > 0:
            recommended_target = min(available_capacity, order_remaining_to_allocate)
        reasoning = rec_item["reasoning"]
        score = rec_item["score"]
    else:
        recommended_target = min(available_capacity, order_remaining_to_allocate)
        reasoning = (
            f"Recommended target is {recommended_target} {order.unit} based on {available_capacity} {order.unit} "
            f"available capacity and {order_remaining_to_allocate} {order.unit} open on {order.order_code}."
        )
        score = 75.0

    try:
        order_req_skills = json.loads(order.required_skills_json or "[]")
    except Exception:
        order_req_skills = []

    try:
        curr_skills = (
            json.loads(existing_alloc.required_skills_json)
            if existing_alloc and existing_alloc.required_skills_json
            else order_req_skills
        )
    except Exception:
        curr_skills = order_req_skills

    eff_deadline = (
        existing_alloc.target_deadline.isoformat()
        if existing_alloc and existing_alloc.target_deadline
        else order.delivery_deadline.isoformat()
    )

    return {
        "order_id": order.id,
        "order_code": order.order_code,
        "order_name": order.product_name,
        "order_quantity": order.quantity,
        "unit": order.unit,
        "deadline": eff_deadline,
        "order_deadline": order.delivery_deadline.isoformat(),
        "order_required_skills": order_req_skills,
        "order_remaining_to_allocate": order_remaining_to_allocate,
        "member_id": member.id,
        "member_code": member.member_code,
        "member_name": member.full_name,
        "member_skills": member_skills,
        "member_capacity": member.available_capacity,
        "current_workload": existing_workload,
        "available_capacity": available_capacity,
        "current_target": existing_alloc.assigned_quantity if existing_alloc else 0,
        "current_required_skills": curr_skills,
        "current_notes": existing_alloc.notes if existing_alloc and existing_alloc.notes else "",
        "current_allocation_status": existing_alloc.status if existing_alloc else "unassigned",
        "recommended_target": recommended_target,
        "score": score,
        "reasoning": reasoning,
        "active_status": member.active_status,
        "is_available": member.is_available,
    }
