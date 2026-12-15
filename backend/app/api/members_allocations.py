import json
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import hash_password, require_internal_user, require_leader
from backend.app.models.entities import (
    Allocation,
    Earning,
    Member,
    MemberSkill,
    Order,
    ProductionUpdate,
    QualityInspection,
    SHGGroup,
    Skill,
    User,
)
from backend.app.schemas.schemas import (
    AddRegisteredMemberRequest,
    AllocationApproveRequest,
    AllocationRecommendRequest,
    AllocationSaveRequest,
    AssignTargetRequest,
    MemberCreate,
    MemberUpdate,
    SkillCreate,
)
from backend.app.services.allocation_service import (
    generate_allocation_recommendations,
    get_member_active_workload,
    recommend_single_member_target,
)
from backend.app.services.audit_service import create_notification, record_approval, record_audit_log
from backend.app.services.earnings_service import recalculate_member_order_earning

router = APIRouter(tags=["Skills, Members & Allocations"])


def _serialize_member(member: Member, db: Session) -> dict:
    skills = [link.skill.name for link in member.skill_links if link.skill]
    assigned_workload = get_member_active_workload(db, member.id)
    total_assigned = sum(
        r[0] for r in db.query(Allocation.assigned_quantity).filter(Allocation.member_id == member.id).all()
    )
    completed_workload = sum(
        r[0]
        for r in db.query(ProductionUpdate.units_completed)
        .filter(ProductionUpdate.member_id == member.id)
        .all()
    )
    accepted_units = sum(
        r[0]
        for r in db.query(QualityInspection.accepted_quantity)
        .filter(QualityInspection.member_id == member.id)
        .all()
    )
    total_earnings = round(
        sum(r[0] for r in db.query(Earning.total_earnings).filter(Earning.member_id == member.id).all()),
        2,
    )
    user = db.query(User).filter(User.id == member.user_id).first() if member.user_id else None

    return {
        "id": member.id,
        "member_code": member.member_code,
        "user_id": member.user_id,
        "email": user.email if user else None,
        "full_name": member.full_name,
        "phone": member.phone,
        "skills": skills,
        "available_capacity": member.available_capacity,
        "assigned_workload": assigned_workload,
        "remaining_capacity": max(member.available_capacity - assigned_workload, 0),
        "total_assigned_historical": total_assigned,
        "completed_workload": completed_workload,
        "accepted_units": accepted_units,
        "total_earnings": total_earnings,
        "is_available": member.is_available,
        "active_status": member.active_status,
        "preferred_language": member.preferred_language,
        "historical_completion_rate": member.historical_completion_rate,
        "past_delay_rate": member.past_delay_rate,
        "joined_date": member.joined_date.isoformat() if member.joined_date else None,
        "is_demo": member.is_demo,
    }


@router.get("/skills")
def list_skills(current_user: User = Depends(require_internal_user), db: Session = Depends(get_db)):
    skills = (
        db.query(Skill)
        .filter(Skill.group_id == current_user.group_id)
        .order_by(Skill.name.asc())
        .all()
    )
    return [{"id": s.id, "name": s.name, "description": s.description} for s in skills]


@router.post("/skills", status_code=status.HTTP_201_CREATED)
def create_skill(
    payload: SkillCreate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    clean = payload.name.strip()
    existing = (
        db.query(Skill)
        .filter(Skill.group_id == leader.group_id, Skill.name.ilike(clean))
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="Skill already exists.")
    sk = Skill(group_id=leader.group_id, name=clean, description=payload.description)
    db.add(sk)
    db.flush()
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="skill_created",
        entity_type="skill",
        entity_id=sk.id,
        new_state={"name": sk.name},
    )
    db.commit()
    return {"id": sk.id, "name": sk.name, "description": sk.description}


@router.get("/members")
def list_members(
    search: Optional[str] = None,
    skill: Optional[str] = None,
    active_only: bool = False,
    available_only: bool = False,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    query = db.query(Member).filter(Member.group_id == current_user.group_id)
    if active_only:
        query = query.filter(Member.active_status.is_(True))
    if available_only:
        query = query.filter(Member.is_available.is_(True))
    if current_user.role == "member":
        # Members only view their own full financial profile
        query = query.filter(Member.user_id == current_user.id)

    members = query.order_by(Member.id.asc()).all()
    result = [_serialize_member(m, db) for m in members]

    if search and search.strip():
        q = search.strip().lower()
        result = [
            m
            for m in result
            if q in m["full_name"].lower() or q in m["member_code"].lower() or q in m["phone"].lower()
        ]
    if skill and skill != "all":
        sk_lower = skill.lower()
        result = [m for m in result if any(s.lower() == sk_lower for s in m["skills"])]
    return result


@router.post("/members", status_code=status.HTTP_201_CREATED)
def create_member(
    payload: MemberCreate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    user_id = None
    if payload.create_login:
        if not payload.email or not payload.password:
            raise HTTPException(
                status_code=400,
                detail="Email and password are required when creating a member login account.",
            )
        email = str(payload.email).lower().strip()
        if db.query(User).filter(User.email == email).first():
            raise HTTPException(status_code=409, detail="An account with this email already exists.")

        user = User(
            group_id=leader.group_id,
            email=email,
            phone=payload.phone.strip(),
            full_name=payload.full_name.strip(),
            password_hash=hash_password(payload.password),
            role="member",
            preferred_language=payload.preferred_language,
            is_active=payload.active_status,
            is_demo=False,
        )
        db.add(user)
        db.flush()
        user_id = user.id

    next_num = db.query(Member).count() + 1
    code = f"MEM-{next_num:03d}"
    while db.query(Member).filter(Member.member_code == code).first():
        next_num += 1
        code = f"MEM-{next_num:03d}"

    member = Member(
        group_id=leader.group_id,
        user_id=user_id,
        member_code=code,
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip(),
        available_capacity=payload.available_capacity,
        is_available=payload.is_available,
        active_status=payload.active_status,
        preferred_language=payload.preferred_language,
        joined_date=payload.joined_date or date.today(),
        is_demo=False,
    )
    db.add(member)
    db.flush()

    for sname in payload.skills:
        clean_name = sname.strip()
        if not clean_name:
            continue
        sk = (
            db.query(Skill)
            .filter(Skill.group_id == leader.group_id, Skill.name.ilike(clean_name))
            .first()
        )
        if not sk:
            sk = Skill(group_id=leader.group_id, name=clean_name)
            db.add(sk)
            db.flush()
        db.add(MemberSkill(member_id=member.id, skill_id=sk.id, proficiency_level=4))

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="member_created",
        entity_type="member",
        entity_id=member.id,
        new_state={"member_code": code, "full_name": member.full_name, "capacity": member.available_capacity},
    )
    db.commit()
    db.refresh(member)
    return _serialize_member(member, db)


def _sync_member_skills(db: Session, member: Member, group_id: int, skill_names: list[str]) -> None:
    db.query(MemberSkill).filter(MemberSkill.member_id == member.id).delete()
    seen: set[str] = set()
    for sname in skill_names:
        clean_name = sname.strip()
        if not clean_name:
            continue
        key = clean_name.lower()
        if key in seen:
            continue
        seen.add(key)
        sk = db.query(Skill).filter(Skill.group_id == group_id, Skill.name.ilike(clean_name)).first()
        if not sk:
            sk = Skill(group_id=group_id, name=clean_name)
            db.add(sk)
            db.flush()
        db.add(MemberSkill(member_id=member.id, skill_id=sk.id, proficiency_level=4))


@router.get("/members/registered-candidates")
def list_registered_member_candidates(
    search: Optional[str] = None,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    """Lists self-registered non-demo member users not yet active in this leader's SHG group."""
    from sqlalchemy import or_

    query = db.query(User).filter(
        User.role == "member",
        User.is_demo.is_(False),
        User.is_active.is_(True),
    )
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                User.full_name.ilike(term),
                User.email.ilike(term),
                User.phone.ilike(term),
            )
        )

    users = query.order_by(User.id.desc()).limit(50).all()
    candidates = []
    for u in users:
        existing_member = db.query(Member).filter(Member.user_id == u.id).first()
        if u.group_id == leader.group_id and existing_member is not None:
            continue

        current_group = db.query(SHGGroup).filter(SHGGroup.id == u.group_id).first()
        has_active_work = False
        if existing_member and current_group and not current_group.is_demo:
            has_active_work = (
                db.query(Allocation)
                .join(Order, Allocation.order_id == Order.id)
                .filter(
                    Allocation.member_id == existing_member.id,
                    Allocation.status.in_(["assigned", "in_progress"]),
                    Order.group_id != leader.group_id,
                    Order.status.notin_(["completed", "delivered", "cancelled"]),
                )
                .count()
                > 0
            )

        candidates.append({
            "user_id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "phone": u.phone or (existing_member.phone if existing_member else "Not provided"),
            "preferred_language": u.preferred_language,
            "member_code": existing_member.member_code if existing_member else None,
            "available_capacity": existing_member.available_capacity if existing_member else 120,
            "skills": (
                [link.skill.name for link in existing_member.skill_links if link.skill]
                if existing_member
                else []
            ),
            "current_group_name": current_group.name if current_group else None,
            "is_current_group_demo": bool(current_group.is_demo) if current_group else False,
            "has_active_work": has_active_work,
        })
    return candidates


@router.post("/members/add-registered")
def add_registered_member_to_group(
    payload: AddRegisteredMemberRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    """Adds a previously registered SHG Member user into the leader's SHG group."""
    if payload.user_id is None and not payload.email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide either a registered member's email or user ID.",
        )

    target_user: Optional[User] = None
    if payload.user_id is not None:
        target_user = db.query(User).filter(User.id == payload.user_id).first()
    elif payload.email:
        target_user = db.query(User).filter(User.email == str(payload.email).lower().strip()).first()

    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No registered member account found with that email or ID.",
        )
    if target_user.is_demo:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Built-in Sakhi Women's SHG accounts cannot be reassigned.",
        )
    if target_user.role != "member":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Account '{target_user.email}' is registered as a {target_user.role}, not an SHG Member.",
        )
    if not target_user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This member account is currently inactive.",
        )

    member = db.query(Member).filter(Member.user_id == target_user.id).first()
    if target_user.group_id == leader.group_id and member is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{target_user.full_name} is already a member of your SHG group.",
        )

    previous_group = db.query(SHGGroup).filter(SHGGroup.id == target_user.group_id).first()
    if member and previous_group and not previous_group.is_demo:
        active_allocs = (
            db.query(Allocation)
            .join(Order, Allocation.order_id == Order.id)
            .filter(
                Allocation.member_id == member.id,
                Allocation.status.in_(["assigned", "in_progress"]),
                Order.group_id != leader.group_id,
                Order.status.notin_(["completed", "delivered", "cancelled"]),
            )
            .count()
        )
        if active_allocs > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"{target_user.full_name} currently has active work targets in {previous_group.name}.",
            )

    prev_group_id = target_user.group_id
    target_user.group_id = leader.group_id
    if payload.preferred_language is not None:
        target_user.preferred_language = payload.preferred_language

    if member:
        existing_skill_names = [link.skill.name for link in member.skill_links if link.skill]
        member.group_id = leader.group_id
        member.active_status = True
        member.is_available = True
        if payload.available_capacity is not None:
            member.available_capacity = payload.available_capacity
        if payload.preferred_language is not None:
            member.preferred_language = payload.preferred_language
        skills_to_sync = payload.skills if payload.skills is not None else existing_skill_names
        _sync_member_skills(db, member, leader.group_id, skills_to_sync)
    else:
        next_num = db.query(Member).count() + 1
        code = f"MEM-{next_num:03d}"
        while db.query(Member).filter(Member.member_code == code).first():
            next_num += 1
            code = f"MEM-{next_num:03d}"
        member = Member(
            group_id=leader.group_id,
            user_id=target_user.id,
            member_code=code,
            full_name=target_user.full_name,
            phone=target_user.phone or "Not provided",
            available_capacity=payload.available_capacity if payload.available_capacity is not None else 120,
            is_available=True,
            active_status=True,
            preferred_language=target_user.preferred_language,
            joined_date=date.today(),
            is_demo=False,
        )
        db.add(member)
        db.flush()
        if payload.skills:
            _sync_member_skills(db, member, leader.group_id, payload.skills)

    leader_group = db.query(SHGGroup).filter(SHGGroup.id == leader.group_id).first()
    group_label = leader_group.name if leader_group else "your SHG group"
    create_notification(
        db,
        group_id=leader.group_id,
        user_id=target_user.id,
        title=f"Added to {group_label}",
        message=f"SHG Leader {leader.full_name} added you to {group_label}. You can now receive work targets and submit production updates.",
        category="info",
        entity_type="member",
        entity_id=member.id,
    )
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="member_added_to_group",
        entity_type="member",
        entity_id=member.id,
        previous_state={"group_id": prev_group_id},
        new_state={"group_id": leader.group_id, "user_id": target_user.id, "email": target_user.email},
    )
    db.commit()
    db.refresh(member)
    return _serialize_member(member, db)


@router.get("/members/{member_id}")
def get_member_detail(
    member_id: int,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    member = db.query(Member).filter(Member.id == member_id, Member.group_id == current_user.group_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")
    if current_user.role == "member" and member.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only view your own member record.")

    base = _serialize_member(member, db)
    allocs = db.query(Allocation).filter(Allocation.member_id == member.id).all()
    assigned_orders = []
    for a in allocs:
        order = db.query(Order).filter(Order.id == a.order_id).first()
        if not order:
            continue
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
        assigned_orders.append({
            "order_id": order.id,
            "order_code": order.order_code,
            "product_name": order.product_name,
            "order_status": order.status,
            "delivery_deadline": order.delivery_deadline.isoformat(),
            "assigned_quantity": a.assigned_quantity,
            "completed_quantity": prod,
            "accepted_quantity": sum(r[0] for r in qi),
            "rejected_quantity": sum(r[1] for r in qi),
            "allocation_status": a.status,
        })

    prod_history = (
        db.query(ProductionUpdate)
        .filter(ProductionUpdate.member_id == member.id)
        .order_by(ProductionUpdate.created_at.desc())
        .limit(20)
        .all()
    )
    earnings = db.query(Earning).filter(Earning.member_id == member.id).all()
    earning_history = []
    for e in earnings:
        o = db.query(Order).filter(Order.id == e.order_id).first()
        earning_history.append({
            "id": e.id,
            "order_id": e.order_id,
            "order_code": o.order_code if o else "",
            "product_name": o.product_name if o else "",
            "accepted_units": e.accepted_units,
            "rate_per_unit": e.rate_per_unit,
            "total_earnings": e.total_earnings,
            "payment_status": e.payment_status,
        })

    return {
        **base,
        "assigned_orders": assigned_orders,
        "production_history": [
            {
                "id": p.id,
                "order_id": p.order_id,
                "units_completed": p.units_completed,
                "report_date": p.report_date.isoformat(),
                "status": p.status,
                "notes": p.notes,
            }
            for p in prod_history
        ],
        "earning_history": earning_history,
    }


@router.put("/members/{member_id}")
def update_member(
    member_id: int,
    payload: MemberUpdate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    member = db.query(Member).filter(Member.id == member_id, Member.group_id == leader.group_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")

    prev = {
        "full_name": member.full_name,
        "capacity": member.available_capacity,
        "is_available": member.is_available,
        "active": member.active_status,
    }
    if payload.full_name is not None:
        member.full_name = payload.full_name.strip()
    if payload.phone is not None:
        member.phone = payload.phone.strip()
    if payload.available_capacity is not None:
        member.available_capacity = payload.available_capacity
    if payload.preferred_language is not None:
        member.preferred_language = payload.preferred_language
    if payload.is_available is not None:
        member.is_available = payload.is_available
    if payload.joined_date is not None:
        member.joined_date = payload.joined_date
    if payload.active_status is not None:
        member.active_status = payload.active_status
        if member.user:
            member.user.is_active = payload.active_status

    if payload.skills is not None:
        db.query(MemberSkill).filter(MemberSkill.member_id == member.id).delete()
        for sname in payload.skills:
            clean = sname.strip()
            if not clean:
                continue
            sk = (
                db.query(Skill)
                .filter(Skill.group_id == leader.group_id, Skill.name.ilike(clean))
                .first()
            )
            if not sk:
                sk = Skill(group_id=leader.group_id, name=clean)
                db.add(sk)
                db.flush()
            db.add(MemberSkill(member_id=member.id, skill_id=sk.id, proficiency_level=4))

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="member_updated",
        entity_type="member",
        entity_id=member.id,
        previous_state=prev,
        new_state={"full_name": member.full_name, "capacity": member.available_capacity, "active": member.active_status},
    )
    db.commit()
    db.refresh(member)
    return _serialize_member(member, db)


@router.delete("/members/{member_id}")
def deactivate_member(
    member_id: int,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    member = db.query(Member).filter(Member.id == member_id, Member.group_id == leader.group_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")
    member.active_status = False
    if member.user:
        member.user.is_active = False
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="member_deactivated",
        entity_type="member",
        entity_id=member.id,
        new_state={"active_status": False},
    )
    db.commit()
    return {"message": f"Member {member.full_name} deactivated."}


# --- Intelligent Work Allocation Endpoints ---
@router.post("/allocations/recommend")
def recommend_allocations(
    payload: AllocationRecommendRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    w = payload.weights
    return generate_allocation_recommendations(
        db,
        order,
        skill_weight=w.skill_weight if w else 0.35,
        capacity_weight=w.capacity_weight if w else 0.30,
        workload_fairness_weight=w.workload_fairness_weight if w else 0.25,
        reliability_weight=w.reliability_weight if w else 0.10,
    )


@router.get("/allocations")
def list_allocations(
    order_id: Optional[int] = None,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    query = (
        db.query(Allocation)
        .join(Order, Allocation.order_id == Order.id)
        .filter(Order.group_id == current_user.group_id)
    )
    if order_id is not None:
        query = query.filter(Allocation.order_id == order_id)
    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        if not member:
            return []
        query = query.filter(Allocation.member_id == member.id)

    allocs = query.order_by(Allocation.order_id.desc(), Allocation.id.asc()).all()
    results = []
    for a in allocs:
        order = db.query(Order).filter(Order.id == a.order_id).first()
        member = db.query(Member).filter(Member.id == a.member_id).first()
        prod = sum(
            r[0]
            for r in db.query(ProductionUpdate.units_completed)
            .filter(ProductionUpdate.allocation_id == a.id)
            .all()
        )
        qi_rows = (
            db.query(QualityInspection)
            .filter(QualityInspection.allocation_id == a.id)
            .order_by(QualityInspection.id.desc())
            .all()
        )
        acc = sum(q.accepted_quantity for q in qi_rows)
        rej = sum(q.rejected_quantity for q in qi_rows)
        rework_reasons = [q.rejection_reason for q in qi_rows if q.rejected_quantity > 0 and q.rejection_reason]
        if not qi_rows:
            quality_status = "pending_inspection" if prod > 0 else "not_submitted"
        elif rej > 0:
            quality_status = "rework_needed"
        else:
            quality_status = "approved"

        earning = (
            db.query(Earning)
            .filter(Earning.order_id == a.order_id, Earning.member_id == a.member_id)
            .first()
        )
        try:
            req_skills = json.loads(
                a.required_skills_json or (order.required_skills_json if order else "[]") or "[]"
            )
        except Exception:
            req_skills = []

        eff_deadline = a.target_deadline or (order.delivery_deadline if order else None)
        results.append({
            "id": a.id,
            "order_id": a.order_id,
            "order_code": order.order_code if order else "",
            "buyer_name": order.buyer_name if order else "",
            "product_name": order.product_name if order else "",
            "product_description": order.product_description if order else "",
            "quality_requirements": order.quality_requirements if order else "",
            "order_quantity": order.quantity if order else 0,
            "unit": order.unit if order else "units",
            "delivery_deadline": eff_deadline.isoformat() if eff_deadline else None,
            "payout_rate_per_unit": order.payout_rate_per_unit if order else 0,
            "member_id": a.member_id,
            "member_code": member.member_code if member else "",
            "member_name": member.full_name if member else "",
            "recommended_quantity": a.recommended_quantity,
            "assigned_quantity": a.assigned_quantity,
            "completed_quantity": prod,
            "accepted_quantity": acc,
            "rejected_quantity": rej,
            "quality_status": quality_status,
            "rework_notes": "; ".join(rework_reasons) if rework_reasons else None,
            "earning_amount": earning.total_earnings if earning else round(acc * (order.payout_rate_per_unit if order else 0), 2),
            "payment_status": earning.payment_status if earning else "pending",
            "required_skills": req_skills,
            "assignment_notes": a.notes,
            "remaining_to_complete": max(a.assigned_quantity - prod, 0),
            "progress_pct": round(min((prod / max(a.assigned_quantity, 1)) * 100.0, 100.0), 1),
            "capacity_override": a.capacity_override,
            "override_reason": a.override_reason,
            "score": a.score,
            "reasoning": a.reasoning,
            "status": a.status,
            "approved_at": a.approved_at.isoformat() if a.approved_at else None,
        })
    return results


@router.post("/allocations/save-draft")
def save_draft_allocations(
    payload: AllocationSaveRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    seen_members = set()
    total_assigned = 0
    for item in payload.items:
        if item.member_id in seen_members:
            raise HTTPException(status_code=400, detail="Duplicate member allocation detected in request.")
        seen_members.add(item.member_id)
        total_assigned += item.assigned_quantity

        member = db.query(Member).filter(Member.id == item.member_id, Member.group_id == leader.group_id).first()
        if not member:
            raise HTTPException(status_code=404, detail=f"Member ID {item.member_id} not found.")

        existing_workload = get_member_active_workload(db, member.id, exclude_order_id=order.id)
        remaining_cap = max(member.available_capacity - existing_workload, 0)
        if item.assigned_quantity > remaining_cap and not item.capacity_override:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"{member.full_name} has only {remaining_cap} {order.unit} of remaining capacity "
                    f"(assigned {item.assigned_quantity}). Enable explicit capacity override with a reason if intended."
                ),
            )
        if item.capacity_override and item.assigned_quantity > remaining_cap and not (item.override_reason and item.override_reason.strip()):
            raise HTTPException(
                status_code=400,
                detail=f"Override reason is required when exceeding {member.full_name}'s capacity.",
            )

    if total_assigned > order.quantity:
        raise HTTPException(
            status_code=400,
            detail=f"Total assigned quantity ({total_assigned}) exceeds order quantity ({order.quantity}).",
        )

    # Replace draft/existing allocations cleanly inside transaction
    for item in payload.items:
        existing = (
            db.query(Allocation)
            .filter(Allocation.order_id == order.id, Allocation.member_id == item.member_id)
            .first()
        )
        if item.assigned_quantity == 0:
            if existing and existing.status == "draft":
                db.delete(existing)
            continue

        if existing:
            prev_qty = existing.assigned_quantity
            existing.recommended_quantity = item.recommended_quantity
            existing.assigned_quantity = item.assigned_quantity
            existing.capacity_override = item.capacity_override
            existing.override_reason = item.override_reason
            existing.score = item.score
            existing.reasoning = item.reasoning
            if prev_qty != item.assigned_quantity and existing.status == "approved":
                existing.status = "draft"
                existing.approved_by_id = None
                existing.approved_at = None
        else:
            db.add(
                Allocation(
                    order_id=order.id,
                    member_id=item.member_id,
                    recommended_quantity=item.recommended_quantity,
                    assigned_quantity=item.assigned_quantity,
                    capacity_override=item.capacity_override,
                    override_reason=item.override_reason,
                    score=item.score,
                    reasoning=item.reasoning,
                    status="draft",
                )
            )
        db.flush()
        recalculate_member_order_earning(db, order, item.member_id)

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="allocation_draft_saved",
        entity_type="order",
        entity_id=order.id,
        new_state={"total_assigned": total_assigned, "member_count": len(seen_members)},
    )
    db.commit()
    return {"message": "Draft allocation saved.", "total_assigned": total_assigned, "remaining": order.quantity - total_assigned}


@router.post("/allocations/approve")
def approve_allocations(
    payload: AllocationApproveRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    allocs = db.query(Allocation).filter(Allocation.order_id == order.id, Allocation.assigned_quantity > 0).all()
    if not allocs:
        raise HTTPException(status_code=400, detail="No allocations exist for this order yet.")

    total_assigned = sum(a.assigned_quantity for a in allocs)
    if total_assigned > order.quantity:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot approve: assigned units ({total_assigned}) exceed order quantity ({order.quantity}).",
        )

    now = datetime.now(timezone.utc)
    for a in allocs:
        prev_s = a.status
        a.status = "approved"
        a.approved_by_id = leader.id
        a.approved_at = now
        recalculate_member_order_earning(db, order, a.member_id)

        m = db.query(Member).filter(Member.id == a.member_id).first()
        if m and m.user_id:
            create_notification(
                db,
                group_id=leader.group_id,
                user_id=m.user_id,
                title=f"Allocation Approved: {order.product_name}",
                message=f"You have been assigned {a.assigned_quantity} {order.unit} for {order.order_code} (₹{order.payout_rate_per_unit}/unit).",
                category="allocation",
                entity_type="order",
                entity_id=order.id,
            )
        record_approval(
            db,
            group_id=leader.group_id,
            entity_type="allocation",
            entity_id=a.id,
            approver=leader,
            status="approved",
            previous_status=prev_s,
            new_status="approved",
            comments=payload.comments,
        )

    if order.status in ("draft", "awaiting_confirmation", "approved"):
        order.status = "in_production"

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="allocation_approved",
        entity_type="order",
        entity_id=order.id,
        new_state={"total_assigned": total_assigned, "order_status": order.status},
    )
    db.commit()
    return {"message": "Allocation approved and members notified.", "total_assigned": total_assigned}


# --- Individual Member Target Assignment Endpoints ---
@router.get("/targets/recommendation")
def get_target_recommendation(
    order_id: int = Query(...),
    member_id: int = Query(...),
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    member = db.query(Member).filter(Member.id == member_id, Member.group_id == leader.group_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")
    return recommend_single_member_target(db, order, member)


@router.post("/targets/assign")
def assign_member_target(
    payload: AssignTargetRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    member = db.query(Member).filter(Member.id == payload.member_id, Member.group_id == leader.group_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")

    if not member.active_status:
        raise HTTPException(status_code=400, detail=f"{member.full_name} is inactive and cannot receive new targets.")

    rec_info = recommend_single_member_target(db, order, member)
    remaining_cap = rec_info["available_capacity"]
    if payload.target_quantity > remaining_cap and not payload.capacity_override:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Target ({payload.target_quantity} {order.unit}) exceeds {member.full_name}'s available capacity "
                f"({remaining_cap} {order.unit}). Enable explicit capacity override with a reason if intended."
            ),
        )
    if (
        payload.capacity_override
        and payload.target_quantity > remaining_cap
        and not (payload.override_reason and payload.override_reason.strip())
    ):
        raise HTTPException(
            status_code=400,
            detail=f"Override reason is required when exceeding {member.full_name}'s available capacity.",
        )

    other_assigned = order.quantity - rec_info["order_remaining_to_allocate"]
    if (other_assigned + payload.target_quantity) > order.quantity:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Total order allocation ({other_assigned + payload.target_quantity}) would exceed order quantity "
                f"({order.quantity} {order.unit}). Only {rec_info['order_remaining_to_allocate']} {order.unit} remain unallocated."
            ),
        )

    eff_deadline = payload.deadline or order.delivery_deadline
    clean_skills = [s.strip() for s in payload.required_skills if s and s.strip()]
    if not clean_skills:
        try:
            clean_skills = json.loads(order.required_skills_json or "[]")
        except Exception:
            clean_skills = []
    clean_notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None

    existing = (
        db.query(Allocation)
        .filter(Allocation.order_id == order.id, Allocation.member_id == member.id)
        .first()
    )
    now = datetime.now(timezone.utc)
    target_status = "approved" if payload.approve_immediately else "draft"

    if existing:
        existing.recommended_quantity = rec_info["recommended_target"]
        existing.assigned_quantity = payload.target_quantity
        existing.capacity_override = payload.capacity_override
        existing.override_reason = payload.override_reason
        existing.score = rec_info["score"]
        existing.reasoning = rec_info["reasoning"]
        existing.target_deadline = eff_deadline
        existing.required_skills_json = json.dumps(clean_skills)
        existing.notes = clean_notes
        existing.status = target_status
        if payload.approve_immediately:
            existing.approved_by_id = leader.id
            existing.approved_at = now
        alloc = existing
    else:
        alloc = Allocation(
            order_id=order.id,
            member_id=member.id,
            recommended_quantity=rec_info["recommended_target"],
            assigned_quantity=payload.target_quantity,
            capacity_override=payload.capacity_override,
            override_reason=payload.override_reason,
            score=rec_info["score"],
            reasoning=rec_info["reasoning"],
            target_deadline=eff_deadline,
            required_skills_json=json.dumps(clean_skills),
            notes=clean_notes,
            status=target_status,
            approved_by_id=leader.id if payload.approve_immediately else None,
            approved_at=now if payload.approve_immediately else None,
        )
        db.add(alloc)
    db.flush()

    if payload.approve_immediately and order.status in ("draft", "awaiting_confirmation", "approved"):
        order.status = "in_production"

    recalculate_member_order_earning(db, order, member.id)

    if payload.approve_immediately and member.user_id and payload.target_quantity > 0:
        create_notification(
            db,
            group_id=leader.group_id,
            user_id=member.user_id,
            title=f"Target Assigned: {order.product_name}",
            message=f"You have been assigned a target of {payload.target_quantity} {order.unit} for {order.order_code} due {order.delivery_deadline.isoformat()}.",
            category="allocation",
            entity_type="order",
            entity_id=order.id,
        )

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="member_target_assigned",
        entity_type="allocation",
        entity_id=alloc.id,
        new_state={
            "order_code": order.order_code,
            "member_name": member.full_name,
            "target_quantity": payload.target_quantity,
            "status": target_status,
        },
    )
    db.commit()
    return {
        "message": f"Assigned target of {payload.target_quantity} {order.unit} to {member.full_name}.",
        "allocation_id": alloc.id,
        "order_id": order.id,
        "member_id": member.id,
        "target_quantity": alloc.assigned_quantity,
        "status": alloc.status,
    }
