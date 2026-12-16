import json
from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import asc, desc, or_
from sqlalchemy.orm import Session

from backend.app.agents.order_intake_agent import run_order_intake_agent
from backend.app.core.database import get_db
from backend.app.core.security import ai_rate_limiter, require_internal_user, require_leader
from backend.app.ml.risk_predictor import predict_order_delivery_risk
from backend.app.models.entities import (
    Allocation,
    AuditLog,
    Earning,
    Member,
    Order,
    OrderPricingHistory,
    Payout,
    ProductionUpdate,
    QualityInspection,
    RiskPrediction,
    User,
)
from backend.app.schemas.schemas import (
    OrderApprovalRequest,
    OrderCreate,
    OrderUpdate,
    PricingAIRecommendRequest,
    PricingCalculateRequest,
    PricingSaveRequest,
    VoiceExtractRequest,
)
from backend.app.services.audit_service import create_notification, record_approval, record_audit_log
from backend.app.services.monitoring_service import compute_order_monitoring_snapshot
from backend.app.services.pricing_ai_service import recommend_pricing
from backend.app.services.pricing_service import calculate_pricing_breakdown

router = APIRouter(tags=["Orders, AI Extraction, Pricing & Dashboard"])


def _serialize_order(order: Order, db: Session) -> dict:
    allocs = db.query(Allocation).filter(Allocation.order_id == order.id).all()
    assigned_members_count = len([a for a in allocs if a.assigned_quantity > 0])
    total_assigned = sum(a.assigned_quantity for a in allocs)

    prod_rows = db.query(ProductionUpdate.units_completed).filter(ProductionUpdate.order_id == order.id).all()
    completed_qty = sum(r[0] for r in prod_rows)

    qi_rows = (
        db.query(QualityInspection.accepted_quantity, QualityInspection.rejected_quantity)
        .filter(QualityInspection.order_id == order.id)
        .all()
    )
    accepted_qty = sum(r[0] for r in qi_rows)
    rejected_qty = sum(r[1] for r in qi_rows)
    pending_qty = max(order.quantity - accepted_qty, 0)
    pending_prod_qty = max(order.quantity - completed_qty, 0)
    progress_pct = round(min((accepted_qty / max(order.quantity, 1)) * 100.0, 100.0), 1)
    production_pct = round(min((completed_qty / max(order.quantity, 1)) * 100.0, 100.0), 1)

    latest_risk = (
        db.query(RiskPrediction)
        .filter(RiskPrediction.order_id == order.id)
        .order_by(RiskPrediction.predicted_at.desc())
        .first()
    )

    try:
        req_skills = json.loads(order.required_skills_json or "[]")
    except Exception:
        req_skills = []

    return {
        "id": order.id,
        "order_code": order.order_code,
        "buyer_name": order.buyer_name,
        "product_name": order.product_name,
        "product_description": order.product_description,
        "required_skills": req_skills,
        "quantity": order.quantity,
        "unit": order.unit,
        "material_cost_per_unit": order.material_cost_per_unit,
        "labour_cost_per_unit": order.labour_cost_per_unit,
        "overhead_cost_per_unit": order.overhead_cost_per_unit,
        "additional_cost_per_unit": order.additional_cost_per_unit,
        "total_cost_per_unit": order.total_cost_per_unit,
        "markup_percentage": order.markup_percentage,
        "recommended_selling_price": order.recommended_selling_price,
        "selling_price": order.selling_price,
        "expected_profit": order.expected_profit,
        "payout_rate_per_unit": order.payout_rate_per_unit,
        "payout_policy": order.payout_policy,
        "delivery_deadline": order.delivery_deadline.isoformat(),
        "days_remaining": (order.delivery_deadline - date.today()).days,
        "status": order.status,
        "source_type": order.source_type,
        "source_transcript": order.source_transcript,
        "source_language": order.source_language,
        "quality_requirements": order.quality_requirements,
        "notes": order.notes,
        "customer_user_id": order.customer_user_id,
        "customer_request_id": order.customer_request_id,
        "quotation_id": order.quotation_id,
        "delivery_location": order.delivery_location,
        "customer_status": order.customer_status,
        "dispatch_carrier": order.dispatch_carrier,
        "dispatch_tracking_ref": order.dispatch_tracking_ref,
        "dispatched_at": order.dispatched_at.isoformat() if order.dispatched_at else None,
        "delivered_at": order.delivered_at.isoformat() if order.delivered_at else None,
        "dispatch_notes": order.dispatch_notes,
        "is_demo": order.is_demo,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "assigned_members_count": assigned_members_count,
        "total_assigned_quantity": total_assigned,
        "completed_quantity": completed_qty,
        "accepted_quantity": accepted_qty,
        "rejected_quantity": rejected_qty,
        "pending_quantity": pending_qty,
        "pending_production_quantity": pending_prod_qty,
        "progress_pct": progress_pct,
        "production_pct": production_pct,
        "latest_risk": {
            "risk_category": latest_risk.risk_category,
            "delay_probability": latest_risk.delay_probability,
            "predicted_at": latest_risk.predicted_at.isoformat(),
        } if latest_risk else None,
    }


@router.get("/dashboard/summary")
def get_dashboard_summary(current_user: User = Depends(require_internal_user), db: Session = Depends(get_db)):
    gid = current_user.group_id
    orders = db.query(Order).filter(Order.group_id == gid).order_by(Order.created_at.desc()).all()
    members = db.query(Member).filter(Member.group_id == gid).all()

    active_statuses = {"draft", "awaiting_confirmation", "approved", "in_production", "quality_check"}
    pending_statuses = {"draft", "awaiting_confirmation"}
    completed_statuses = {"completed", "delivered"}

    total_active_orders = sum(1 for o in orders if o.status in active_statuses)
    orders_completed = sum(1 for o in orders if o.status in completed_statuses)
    orders_pending = sum(1 for o in orders if o.status in pending_statuses)

    serialized_orders = [_serialize_order(o, db) for o in orders]
    orders_at_risk = sum(
        1
        for o in serialized_orders
        if o["status"] in active_statuses
        and ((o["latest_risk"] and o["latest_risk"]["risk_category"] in ("High", "Moderate")) or o["days_remaining"] <= 5)
    )

    total_members = len(members)
    active_members = sum(1 for m in members if m.active_status)

    allocations = (
        db.query(Allocation)
        .join(Order, Allocation.order_id == Order.id)
        .filter(Order.group_id == gid)
        .all()
    )
    total_assigned_units = sum(a.assigned_quantity for a in allocations)

    prod_rows = (
        db.query(ProductionUpdate.units_completed)
        .join(Order, ProductionUpdate.order_id == Order.id)
        .filter(Order.group_id == gid)
        .all()
    )
    completed_production_units = sum(r[0] for r in prod_rows)

    qi_rows = (
        db.query(QualityInspection.accepted_quantity)
        .join(Order, QualityInspection.order_id == Order.id)
        .filter(Order.group_id == gid)
        .all()
    )
    accepted_production_units = sum(r[0] for r in qi_rows)

    # Payout totals
    earnings = db.query(Earning).filter(Earning.group_id == gid).all()
    payouts = db.query(Payout).filter(Payout.group_id == gid).all()
    payout_by_earning = {}
    for p in payouts:
        payout_by_earning.setdefault(p.earning_id, []).append(p)

    pending_payout_amount = 0.0
    for e in earnings:
        ep = payout_by_earning.get(e.id, [])
        if not ep:
            pending_payout_amount += e.total_earnings
        else:
            pending_payout_amount += sum(p.amount for p in ep if p.status == "pending")

    approved_payout_amount = sum(p.amount for p in payouts if p.status == "approved")
    paid_payout_amount = sum(p.amount for p in payouts if p.status in ("paid", "reconciled"))

    upcoming_deadlines = [
        o for o in serialized_orders if o["status"] in active_statuses
    ]
    upcoming_deadlines.sort(key=lambda x: x["days_remaining"])

    risk_notifications = []
    for o in orders:
        if o.status in active_statuses:
            snap = compute_order_monitoring_snapshot(db, o)
            for a in snap["alerts"]:
                risk_notifications.append({
                    "order_id": o.id,
                    "order_code": o.order_code,
                    "product_name": o.product_name,
                    **a,
                })

    member_workload = []
    for m in members:
        m_allocs = [a for a in allocations if a.member_id == m.id]
        assigned_u = sum(a.assigned_quantity for a in m_allocs)
        m_prod = sum(
            r[0]
            for r in db.query(ProductionUpdate.units_completed)
            .filter(ProductionUpdate.member_id == m.id)
            .all()
        )
        m_acc = sum(
            r[0]
            for r in db.query(QualityInspection.accepted_quantity)
            .filter(QualityInspection.member_id == m.id)
            .all()
        )
        member_workload.append({
            "member_id": m.id,
            "member_code": m.member_code,
            "full_name": m.full_name,
            "available_capacity": m.available_capacity,
            "assigned_units": assigned_u,
            "completed_units": m_prod,
            "accepted_units": m_acc,
            "active_status": m.active_status,
        })

    recent_activity = (
        db.query(AuditLog)
        .filter(AuditLog.group_id == gid)
        .order_by(AuditLog.created_at.desc())
        .limit(8)
        .all()
    )

    return {
        "metrics": {
            "total_active_orders": total_active_orders,
            "orders_completed": orders_completed,
            "orders_pending": orders_pending,
            "orders_at_risk": orders_at_risk,
            "total_members": total_members,
            "active_members": active_members,
            "total_assigned_units": total_assigned_units,
            "completed_production_units": completed_production_units,
            "accepted_production_units": accepted_production_units,
            "pending_payout_amount": round(pending_payout_amount, 2),
            "approved_payout_amount": round(approved_payout_amount, 2),
            "paid_payout_amount": round(paid_payout_amount, 2),
        },
        "recent_orders": serialized_orders[:6],
        "upcoming_deadlines": upcoming_deadlines[:5],
        "risk_notifications": risk_notifications[:6],
        "member_workload": member_workload,
        "recent_activity": [
            {
                "id": a.id,
                "user_name": a.user_name,
                "action": a.action,
                "entity_type": a.entity_type,
                "entity_id": a.entity_id,
                "created_at": a.created_at.isoformat(),
            }
            for a in recent_activity
        ],
        "has_demo_data": any(o.is_demo for o in orders),
        "is_empty": len(orders) == 0 and len(members) == 0,
    }


@router.post("/ai/extract-order")
def ai_extract_order(
    payload: VoiceExtractRequest,
    leader: User = Depends(require_leader),
):
    ai_rate_limiter.check(f"ai_extract:{leader.id}")
    return run_order_intake_agent(payload.transcript, payload.language)


@router.post("/pricing/calculate")
def calculate_pricing(
    payload: PricingCalculateRequest,
    _user: User = Depends(require_internal_user),
):
    return calculate_pricing_breakdown(
        material_cost=payload.material_cost,
        labour_cost=payload.labour_cost,
        overhead_cost=payload.overhead_cost,
        additional_cost=payload.additional_cost,
        quantity=payload.quantity,
        markup_percentage=payload.markup_percentage,
        custom_selling_price=payload.custom_selling_price,
    )


@router.post("/pricing/ai-recommend")
def ai_recommend_pricing(
    payload: PricingAIRecommendRequest,
    leader: User = Depends(require_leader),
):
    ai_rate_limiter.check(f"ai_pricing:{leader.id}")
    return recommend_pricing(payload)


@router.post("/pricing/save")
def save_pricing_to_order(
    payload: PricingSaveRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    calc = calculate_pricing_breakdown(
        material_cost=payload.material_cost,
        labour_cost=payload.labour_cost,
        overhead_cost=payload.overhead_cost,
        additional_cost=payload.additional_cost,
        quantity=payload.quantity,
        markup_percentage=payload.markup_percentage,
        custom_selling_price=payload.custom_selling_price,
    )

    prev = {"selling_price": order.selling_price, "total_cost_per_unit": order.total_cost_per_unit}
    order.quantity = payload.quantity
    order.material_cost_per_unit = calc["material_cost_per_unit"]
    order.labour_cost_per_unit = calc["labour_cost_per_unit"]
    order.overhead_cost_per_unit = calc["overhead_cost_per_unit"]
    order.additional_cost_per_unit = calc["additional_cost_per_unit"]
    order.total_cost_per_unit = calc["total_cost_per_unit"]
    order.markup_percentage = calc["markup_percentage"]
    order.recommended_selling_price = calc["recommended_price_per_unit"]
    order.selling_price = calc["selling_price_per_unit"]
    order.expected_profit = calc["expected_total_profit"]

    db.add(
        OrderPricingHistory(
            order_id=order.id,
            material_cost=calc["material_cost_per_unit"],
            labour_cost=calc["labour_cost_per_unit"],
            overhead_cost=calc["overhead_cost_per_unit"],
            additional_cost=calc["additional_cost_per_unit"],
            markup_percentage=calc["markup_percentage"],
            total_cost_per_unit=calc["total_cost_per_unit"],
            recommended_price_per_unit=calc["recommended_price_per_unit"],
            selling_price_per_unit=calc["selling_price_per_unit"],
            total_order_cost=calc["total_order_cost"],
            expected_total_profit=calc["expected_total_profit"],
            profit_margin_pct=calc["profit_margin_pct"],
            break_even_price=calc["break_even_price_per_unit"],
            calculated_by_id=leader.id,
        )
    )

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="order_pricing_updated",
        entity_type="order",
        entity_id=order.id,
        previous_state=prev,
        new_state={"selling_price": order.selling_price, "expected_profit": order.expected_profit},
    )
    db.commit()
    return {"pricing": calc, "order": _serialize_order(order, db)}


@router.get("/orders")
def list_orders(
    search: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    sort_by: str = "created_at",
    sort_dir: str = "desc",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=100),
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    query = db.query(Order).filter(Order.group_id == current_user.group_id)

    # Members see orders they are allocated to
    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        if not member:
            return {"items": [], "total": 0, "page": page, "page_size": page_size}
        alloc_order_ids = [
            a.order_id for a in db.query(Allocation.order_id).filter(Allocation.member_id == member.id).all()
        ]
        if not alloc_order_ids:
            return {"items": [], "total": 0, "page": page, "page_size": page_size}
        query = query.filter(Order.id.in_(alloc_order_ids))

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Order.order_code.ilike(term),
                Order.buyer_name.ilike(term),
                Order.product_name.ilike(term),
            )
        )
    if status_filter and status_filter != "all":
        query = query.filter(Order.status == status_filter)

    sort_col_map = {
        "created_at": Order.created_at,
        "delivery_deadline": Order.delivery_deadline,
        "quantity": Order.quantity,
        "selling_price": Order.selling_price,
        "order_code": Order.order_code,
    }
    sort_col = sort_col_map.get(sort_by, Order.created_at)
    query = query.order_by(asc(sort_col) if sort_dir == "asc" else desc(sort_col))

    total = query.count()
    items = query.offset((page - 1) * page_size).limit(page_size).all()
    return {
        "items": [_serialize_order(o, db) for o in items],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.post("/orders", status_code=status.HTTP_201_CREATED)
def create_order(
    payload: OrderCreate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    calc = calculate_pricing_breakdown(
        material_cost=payload.material_cost_per_unit,
        labour_cost=payload.labour_cost_per_unit,
        overhead_cost=payload.overhead_cost_per_unit,
        additional_cost=payload.additional_cost_per_unit,
        quantity=payload.quantity,
        markup_percentage=payload.markup_percentage,
        custom_selling_price=payload.selling_price,
    )

    year = date.today().year
    next_num = db.query(Order).count() + 1
    order_code = f"ORD-{year}-{next_num:03d}"
    while db.query(Order).filter(Order.order_code == order_code).first():
        next_num += 1
        order_code = f"ORD-{year}-{next_num:03d}"

    order = Order(
        group_id=leader.group_id,
        order_code=order_code,
        buyer_name=payload.buyer_name.strip(),
        product_name=payload.product_name.strip(),
        product_description=payload.product_description,
        required_skills_json=json.dumps(payload.required_skills),
        quantity=payload.quantity,
        unit=payload.unit.strip(),
        material_cost_per_unit=calc["material_cost_per_unit"],
        labour_cost_per_unit=calc["labour_cost_per_unit"],
        overhead_cost_per_unit=calc["overhead_cost_per_unit"],
        additional_cost_per_unit=calc["additional_cost_per_unit"],
        total_cost_per_unit=calc["total_cost_per_unit"],
        markup_percentage=calc["markup_percentage"],
        recommended_selling_price=calc["recommended_price_per_unit"],
        selling_price=calc["selling_price_per_unit"],
        expected_profit=calc["expected_total_profit"],
        payout_rate_per_unit=payload.payout_rate_per_unit,
        payout_policy=payload.payout_policy,
        delivery_deadline=payload.delivery_deadline,
        status=payload.status,
        source_type=payload.source_type,
        source_transcript=payload.source_transcript,
        source_language=payload.source_language,
        quality_requirements=payload.quality_requirements,
        notes=payload.notes,
        is_demo=False,
        created_by_id=leader.id,
    )
    db.add(order)
    db.flush()

    db.add(
        OrderPricingHistory(
            order_id=order.id,
            material_cost=calc["material_cost_per_unit"],
            labour_cost=calc["labour_cost_per_unit"],
            overhead_cost=calc["overhead_cost_per_unit"],
            additional_cost=calc["additional_cost_per_unit"],
            markup_percentage=calc["markup_percentage"],
            total_cost_per_unit=calc["total_cost_per_unit"],
            recommended_price_per_unit=calc["recommended_price_per_unit"],
            selling_price_per_unit=calc["selling_price_per_unit"],
            total_order_cost=calc["total_order_cost"],
            expected_total_profit=calc["expected_total_profit"],
            profit_margin_pct=calc["profit_margin_pct"],
            break_even_price=calc["break_even_price_per_unit"],
            calculated_by_id=leader.id,
        )
    )

    if order.status == "approved":
        record_approval(
            db,
            group_id=leader.group_id,
            entity_type="order",
            entity_id=order.id,
            approver=leader,
            status="approved",
            previous_status="awaiting_confirmation",
            new_status="approved",
            comments="Confirmed by leader upon order creation.",
        )

    predict_order_delivery_risk(db, order, persist=True)

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="order_created",
        entity_type="order",
        entity_id=order.id,
        new_state={"order_code": order.order_code, "product_name": order.product_name, "quantity": order.quantity, "status": order.status},
    )
    db.commit()
    db.refresh(order)
    return _serialize_order(order, db)


@router.get("/orders/{order_id}")
def get_order_detail(
    order_id: int,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id, Order.group_id == current_user.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        alloc = (
            db.query(Allocation)
            .filter(Allocation.order_id == order.id, Allocation.member_id == (member.id if member else -1))
            .first()
        )
        if not alloc:
            raise HTTPException(status_code=403, detail="You are not assigned to this order.")

    base = _serialize_order(order, db)
    allocations = db.query(Allocation).filter(Allocation.order_id == order.id).all()
    alloc_list = []
    for a in allocations:
        if current_user.role == "member":
            member = db.query(Member).filter(Member.user_id == current_user.id).first()
            if member and a.member_id != member.id:
                continue
        m = db.query(Member).filter(Member.id == a.member_id).first()
        prod = sum(
            r[0]
            for r in db.query(ProductionUpdate.units_completed)
            .filter(ProductionUpdate.allocation_id == a.id)
            .all()
        )
        qi = (
            db.query(QualityInspection.accepted_quantity, QualityInspection.rejected_quantity)
            .filter(QualityInspection.allocation_id == a.id)
            .all()
        )
        acc = sum(r[0] for r in qi)
        rej = sum(r[1] for r in qi)
        alloc_list.append({
            "id": a.id,
            "member_id": a.member_id,
            "member_code": m.member_code if m else "",
            "member_name": m.full_name if m else "",
            "recommended_quantity": a.recommended_quantity,
            "assigned_quantity": a.assigned_quantity,
            "completed_quantity": prod,
            "accepted_quantity": acc,
            "rejected_quantity": rej,
            "status": a.status,
            "score": a.score,
            "reasoning": a.reasoning,
            "capacity_override": a.capacity_override,
            "override_reason": a.override_reason,
        })

    monitoring = compute_order_monitoring_snapshot(db, order)
    risk = predict_order_delivery_risk(db, order, persist=False)

    return {
        **base,
        "allocations": alloc_list,
        "monitoring": monitoring,
        "risk_prediction": risk,
    }


@router.put("/orders/{order_id}")
def update_order(
    order_id: int,
    payload: OrderUpdate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    prev = {"status": order.status, "quantity": order.quantity, "selling_price": order.selling_price}

    if payload.buyer_name is not None:
        order.buyer_name = payload.buyer_name.strip()
    if payload.product_name is not None:
        order.product_name = payload.product_name.strip()
    if payload.product_description is not None:
        order.product_description = payload.product_description
    if payload.required_skills is not None:
        order.required_skills_json = json.dumps(payload.required_skills)
    if payload.quantity is not None:
        order.quantity = payload.quantity
    if payload.unit is not None:
        order.unit = payload.unit.strip()
    if payload.material_cost_per_unit is not None:
        order.material_cost_per_unit = payload.material_cost_per_unit
    if payload.labour_cost_per_unit is not None:
        order.labour_cost_per_unit = payload.labour_cost_per_unit
    if payload.overhead_cost_per_unit is not None:
        order.overhead_cost_per_unit = payload.overhead_cost_per_unit
    if payload.additional_cost_per_unit is not None:
        order.additional_cost_per_unit = payload.additional_cost_per_unit
    if payload.markup_percentage is not None:
        order.markup_percentage = payload.markup_percentage
    if payload.payout_rate_per_unit is not None:
        order.payout_rate_per_unit = payload.payout_rate_per_unit
    if payload.delivery_deadline is not None:
        order.delivery_deadline = payload.delivery_deadline
    if payload.status is not None:
        order.status = payload.status
    if payload.quality_requirements is not None:
        order.quality_requirements = payload.quality_requirements
    if payload.notes is not None:
        order.notes = payload.notes

    calc = calculate_pricing_breakdown(
        material_cost=order.material_cost_per_unit,
        labour_cost=order.labour_cost_per_unit,
        overhead_cost=order.overhead_cost_per_unit,
        additional_cost=order.additional_cost_per_unit,
        quantity=order.quantity,
        markup_percentage=order.markup_percentage,
        custom_selling_price=payload.selling_price if payload.selling_price is not None else order.selling_price,
    )
    order.total_cost_per_unit = calc["total_cost_per_unit"]
    order.recommended_selling_price = calc["recommended_price_per_unit"]
    order.selling_price = calc["selling_price_per_unit"]
    order.expected_profit = calc["expected_total_profit"]

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="order_updated",
        entity_type="order",
        entity_id=order.id,
        previous_state=prev,
        new_state={"status": order.status, "quantity": order.quantity, "selling_price": order.selling_price},
    )
    db.commit()
    return _serialize_order(order, db)


@router.post("/orders/{order_id}/approve")
def approve_order(
    order_id: int,
    payload: OrderApprovalRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    prev_status = order.status
    order.status = "approved"
    record_approval(
        db,
        group_id=leader.group_id,
        entity_type="order",
        entity_id=order.id,
        approver=leader,
        status="approved",
        previous_status=prev_status,
        new_status="approved",
        comments=payload.comments,
    )
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="order_approved",
        entity_type="order",
        entity_id=order.id,
        previous_state={"status": prev_status},
        new_state={"status": "approved"},
    )
    db.commit()
    return _serialize_order(order, db)


@router.delete("/orders/{order_id}")
def cancel_or_delete_order(
    order_id: int,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    if order.status in ("draft", "awaiting_confirmation"):
        code = order.order_code
        db.delete(order)
        record_audit_log(
            db,
            group_id=leader.group_id,
            user=leader,
            action="order_deleted",
            entity_type="order",
            entity_id=order_id,
            previous_state={"order_code": code},
        )
        db.commit()
        return {"message": f"Draft order {code} deleted."}

    prev_status = order.status
    order.status = "cancelled"
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="order_cancelled",
        entity_type="order",
        entity_id=order.id,
        previous_state={"status": prev_status},
        new_state={"status": "cancelled"},
    )
    db.commit()
    return {"message": f"Order {order.order_code} marked as cancelled."}
