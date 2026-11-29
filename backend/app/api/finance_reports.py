import csv
import io
import json
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, require_internal_user, require_leader
from backend.app.ml.risk_predictor import predict_order_delivery_risk
from backend.app.models.entities import (
    Allocation,
    AuditLog,
    Earning,
    Member,
    Notification,
    Order,
    Payout,
    ProductionUpdate,
    QualityInspection,
    ReconciliationRecord,
    User,
)
from backend.app.schemas.schemas import (
    GroupPayoutApproveRequest,
    PayoutApproveRequest,
    PayoutCreateRequest,
    PayoutMarkPaidRequest,
    ReconciliationRunRequest,
)
from backend.app.services.audit_service import create_notification, record_approval, record_audit_log
from backend.app.services.earnings_service import run_order_reconciliation

router = APIRouter(tags=["Earnings, Payouts, Reconciliation, Notifications, Reports & Audit"])


@router.get("/earnings")
def list_earnings(
    order_id: Optional[int] = None,
    member_id: Optional[int] = None,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    query = db.query(Earning).filter(Earning.group_id == current_user.group_id)
    if order_id is not None:
        query = query.filter(Earning.order_id == order_id)
    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        if not member:
            return {"items": [], "summary": {"total_earnings": 0, "accepted_units": 0, "pending": 0, "approved": 0, "paid": 0}}
        query = query.filter(Earning.member_id == member.id)
    elif member_id is not None:
        query = query.filter(Earning.member_id == member_id)

    rows = query.order_by(Earning.updated_at.desc()).all()
    items = []
    for e in rows:
        order = db.query(Order).filter(Order.id == e.order_id).first()
        member = db.query(Member).filter(Member.id == e.member_id).first()
        payout = db.query(Payout).filter(Payout.earning_id == e.id).order_by(Payout.id.desc()).first()
        items.append({
            "id": e.id,
            "order_id": e.order_id,
            "order_code": order.order_code if order else "",
            "product_name": order.product_name if order else "",
            "unit": order.unit if order else "units",
            "member_id": e.member_id,
            "member_code": member.member_code if member else "",
            "member_name": member.full_name if member else "",
            "assigned_units": e.assigned_units,
            "completed_units": e.completed_units,
            "accepted_units": e.accepted_units,
            "rejected_units": e.rejected_units,
            "rate_per_unit": e.rate_per_unit,
            "total_earnings": e.total_earnings,
            "payment_status": e.payment_status,
            "payout_id": payout.id if payout else None,
            "payout_code": payout.payout_code if payout else None,
            "updated_at": e.updated_at.isoformat() if e.updated_at else None,
        })

    summary = {
        "total_earnings": round(sum(i["total_earnings"] for i in items), 2),
        "accepted_units": sum(i["accepted_units"] for i in items),
        "pending": round(sum(i["total_earnings"] for i in items if i["payment_status"] == "pending"), 2),
        "approved": round(sum(i["total_earnings"] for i in items if i["payment_status"] == "approved"), 2),
        "paid": round(sum(i["total_earnings"] for i in items if i["payment_status"] in ("paid", "reconciled")), 2),
    }
    return {"items": items, "summary": summary}


@router.get("/earnings/my-summary")
def my_earnings_summary(
    lang: str = "en",
    member_id: Optional[int] = None,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    """Generates live database-driven member earnings and multilingual summary text."""
    if current_user.role == "leader":
        if member_id is not None:
            member = (
                db.query(Member)
                .filter(Member.id == member_id, Member.group_id == current_user.group_id)
                .first()
            )
        else:
            member = (
                db.query(Member)
                .filter(Member.group_id == current_user.group_id)
                .order_by(Member.id.asc())
                .first()
            )
    else:
        member = db.query(Member).filter(Member.user_id == current_user.id).first()

    if not member:
        raise HTTPException(status_code=404, detail="No member profile linked to this user.")

    group_members = []
    if current_user.role == "leader":
        group_members = [
            {"id": m.id, "member_code": m.member_code, "full_name": m.full_name}
            for m in db.query(Member).filter(Member.group_id == current_user.group_id).order_by(Member.id.asc()).all()
        ]

    earnings = db.query(Earning).filter(Earning.member_id == member.id).all()
    payouts = db.query(Payout).filter(Payout.member_id == member.id).order_by(Payout.created_at.desc()).all()

    total_accepted = sum(e.accepted_units for e in earnings)
    total_earnings = round(sum(e.total_earnings for e in earnings), 2)
    pending_amt = round(sum(e.total_earnings for e in earnings if e.payment_status == "pending"), 2)
    approved_amt = round(sum(e.total_earnings for e in earnings if e.payment_status == "approved"), 2)
    paid_amt = round(sum(e.total_earnings for e in earnings if e.payment_status in ("paid", "reconciled")), 2)

    items = []
    for e in earnings:
        o = db.query(Order).filter(Order.id == e.order_id).first()
        items.append({
            "id": e.id,
            "order_id": e.order_id,
            "order_code": o.order_code if o else "",
            "product_name": o.product_name if o else "",
            "unit": o.unit if o else "units",
            "assigned_units": e.assigned_units,
            "completed_units": e.completed_units,
            "accepted_units": e.accepted_units,
            "rejected_units": e.rejected_units,
            "rate_per_unit": e.rate_per_unit,
            "total_earnings": e.total_earnings,
            "payment_status": e.payment_status,
        })

    # Construct primary summary from real database records
    primary = items[0] if items else None
    if primary:
        status_map_en = {
            "pending": "awaiting approval",
            "approved": "approved for payout",
            "paid": "paid",
            "reconciled": "paid and reconciled",
        }
        status_map_hi = {
            "pending": "अनुमोदन की प्रतीक्षा में है",
            "approved": "भुगतान के लिए स्वीकृत है",
            "paid": "भुगतान किया जा चुका है",
            "reconciled": "भुगतान और मिलान पूर्ण हो चुका है",
        }
        status_map_te = {
            "pending": "ఆమోదం కోసం వేచి ఉంది",
            "approved": "చెల్లింపుకు ఆమోదించబడింది",
            "paid": "చెల్లించబడింది",
            "reconciled": "చెల్లించి సరిపోల్చబడింది",
        }
        status_map_kn = {
            "pending": "ಅನುಮೋದನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ",
            "approved": "ಪಾವತಿಗೆ ಅನುಮೋದಿಸಲಾಗಿದೆ",
            "paid": "ಪಾವತಿಸಲಾಗಿದೆ",
            "reconciled": "ಪಾವತಿಸಿ ಹೊಂದಾಣಿಕೆ ಮಾಡಲಾಗಿದೆ",
        }
        st = primary["payment_status"]
        if lang == "hi":
            speech_text = (
                f"नमस्ते {member.full_name}। आपने {primary['product_name']} के {primary['accepted_units']} स्वीकृत {primary['unit']} पूरे किए हैं। "
                f"आपकी दर {primary['rate_per_unit']:g} रुपये प्रति यूनिट है। आपकी कुल कमाई {primary['total_earnings']:,.0f} रुपये है। "
                f"आपका भुगतान {status_map_hi.get(st, st)}।"
            )
        elif lang == "te":
            speech_text = (
                f"నమస్కారం {member.full_name}. మీరు {primary['product_name']} లో {primary['accepted_units']} ఆమోదించబడిన యూనిట్లు పూర్తి చేశారు. "
                f"మీ రేటు యూనిట్‌కు {primary['rate_per_unit']:g} రూపాయలు. మీ మొత్తం సంపాదన {primary['total_earnings']:,.0f} రూపాయలు. "
                f"మీ చెల్లింపు {status_map_te.get(st, st)}."
            )
        elif lang == "kn":
            speech_text = (
                f"ನಮಸ್ಕಾರ {member.full_name}. ನೀವು {primary['product_name']} ನಲ್ಲಿ {primary['accepted_units']} ಅಂಗೀಕೃತ ಘಟಕಗಳನ್ನು ಪೂರ್ಣಗೊಳಿಸಿದ್ದೀರಿ. "
                f"ನಿಮ್ಮ ದರ ಪ್ರತಿ ಘಟಕಕ್ಕೆ {primary['rate_per_unit']:g} ರೂಪಾಯಿಗಳು. ನಿಮ್ಮ ಒಟ್ಟು ಗಳಿಕೆ {primary['total_earnings']:,.0f} ರೂಪಾಯಿಗಳು. "
                f"ನಿಮ್ಮ ಪಾವತಿ {status_map_kn.get(st, st)}."
            )
        else:
            speech_text = (
                f"You completed {primary['accepted_units']} accepted {primary['unit']} for {primary['product_name']}. "
                f"Your rate is {primary['rate_per_unit']:g} rupees per unit. "
                f"Your total earnings are {primary['total_earnings']:,.0f} rupees. "
                f"Your payment is {status_map_en.get(st, st)}."
            )
    else:
        if lang == "hi":
            speech_text = f"नमस्ते {member.full_name}। अभी तक कोई स्वीकृत आय दर्ज नहीं हुई है।"
        elif lang == "te":
            speech_text = f"నమస్కారం {member.full_name}. ఇంకా ఆమోదించబడిన సంపాదన నమోదు కాలేదు."
        elif lang == "kn":
            speech_text = f"ನಮಸ್ಕಾರ {member.full_name}. ಇದುವರೆಗೆ ಯಾವುದೇ ಅಂಗೀಕೃತ ಗಳಿಕೆ ದಾಖಲಾಗಿಲ್ಲ."
        else:
            speech_text = f"Hello {member.full_name}. No accepted earnings have been recorded yet."

    return {
        "member": {
            "id": member.id,
            "member_code": member.member_code,
            "full_name": member.full_name,
            "preferred_language": member.preferred_language,
        },
        "group_members": group_members,
        "totals": {
            "total_accepted_units": total_accepted,
            "total_earnings": total_earnings,
            "pending_amount": pending_amt,
            "approved_amount": approved_amt,
            "paid_amount": paid_amt,
        },
        "earnings": items,
        "payouts": [
            {
                "id": p.id,
                "payout_code": p.payout_code,
                "order_id": p.order_id,
                "amount": p.amount,
                "status": p.status,
                "payout_reference": p.payout_reference,
                "paid_at": p.paid_at.isoformat() if p.paid_at else None,
                "created_at": p.created_at.isoformat(),
            }
            for p in payouts
        ],
        "speech_summary": {
            "language": lang,
            "text": speech_text,
        },
    }


# --- Payouts ---
@router.get("/payouts")
def list_payouts(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    query = db.query(Payout).filter(Payout.group_id == current_user.group_id)
    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        if not member:
            return []
        query = query.filter(Payout.member_id == member.id)
    if status_filter and status_filter != "all":
        query = query.filter(Payout.status == status_filter)

    rows = query.order_by(Payout.created_at.desc()).all()
    out = []
    for p in rows:
        order = db.query(Order).filter(Order.id == p.order_id).first()
        member = db.query(Member).filter(Member.id == p.member_id).first()
        out.append({
            "id": p.id,
            "payout_code": p.payout_code,
            "order_id": p.order_id,
            "order_code": order.order_code if order else "",
            "product_name": order.product_name if order else "",
            "member_id": p.member_id,
            "member_name": member.full_name if member else "",
            "earning_id": p.earning_id,
            "accepted_units_snapshot": p.accepted_units_snapshot,
            "rate_snapshot": p.rate_snapshot,
            "amount": p.amount,
            "status": p.status,
            "payout_reference": p.payout_reference,
            "payment_method_note": p.payment_method_note,
            "approved_at": p.approved_at.isoformat() if p.approved_at else None,
            "paid_at": p.paid_at.isoformat() if p.paid_at else None,
            "notes": p.notes,
            "created_at": p.created_at.isoformat(),
        })
    return out


@router.get("/payouts/order-summary")
def get_order_payout_summary(
    order_id: Optional[int] = None,
    lang: str = "en",
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    orders = (
        db.query(Order)
        .filter(Order.group_id == leader.group_id, Order.status != "cancelled")
        .order_by(Order.id.asc())
        .all()
    )
    if not orders:
        return {"orders": [], "selected_order": None, "members": [], "summary": None, "speech_summary": None}

    target_order = None
    if order_id is not None:
        target_order = next((o for o in orders if o.id == order_id), None)
        if not target_order:
            raise HTTPException(status_code=404, detail="Order not found.")
    else:
        # Pick first order that has earnings, otherwise first order
        for o in orders:
            if db.query(Earning).filter(Earning.order_id == o.id, Earning.accepted_units > 0).first():
                target_order = o
                break
        if not target_order:
            target_order = orders[0]

    earnings = (
        db.query(Earning)
        .filter(Earning.order_id == target_order.id, Earning.group_id == leader.group_id)
        .order_by(Earning.member_id.asc())
        .all()
    )

    member_rows = []
    for e in earnings:
        member = db.query(Member).filter(Member.id == e.member_id).first()
        payout = db.query(Payout).filter(Payout.earning_id == e.id).order_by(Payout.id.desc()).first()
        member_rows.append({
            "earning_id": e.id,
            "member_id": e.member_id,
            "member_code": member.member_code if member else "",
            "member_name": member.full_name if member else "",
            "assigned_units": e.assigned_units,
            "completed_units": e.completed_units,
            "accepted_units": e.accepted_units,
            "rejected_units": e.rejected_units,
            "rate_per_unit": e.rate_per_unit,
            "total_earnings": e.total_earnings,
            "payment_status": e.payment_status,
            "payout_id": payout.id if payout else None,
            "payout_code": payout.payout_code if payout else None,
            "payout_status": payout.status if payout else "uninitiated",
            "payout_reference": payout.payout_reference if payout else None,
            "paid_at": payout.paid_at.isoformat() if payout and payout.paid_at else None,
        })

    eligible_rows = [r for r in member_rows if r["accepted_units"] > 0]
    total_accepted = sum(r["accepted_units"] for r in member_rows)
    total_payout = round(sum(r["total_earnings"] for r in member_rows), 2)

    if not eligible_rows:
        approval_status = "no_accepted_units"
        payment_status = "unpaid"
    else:
        approved_or_paid = sum(1 for r in eligible_rows if r["payout_status"] in ("approved", "paid", "reconciled"))
        paid_count = sum(1 for r in eligible_rows if r["payout_status"] in ("paid", "reconciled"))
        if approved_or_paid == len(eligible_rows):
            approval_status = "approved"
        elif approved_or_paid > 0:
            approval_status = "partially_approved"
        else:
            approval_status = "pending_approval"

        if paid_count == len(eligible_rows):
            payment_status = "paid"
        elif paid_count > 0:
            payment_status = "partially_paid"
        else:
            payment_status = "awaiting_payment"

    if lang == "hi":
        speech_text = (
            f"ऑर्डर {target_order.order_code}, {target_order.product_name} के लिए कुल {total_accepted} स्वीकृत {target_order.unit} हैं। "
            f"प्रति यूनिट दर {target_order.payout_rate_per_unit:g} रुपये है। कुल समूह भुगतान {total_payout:,.0f} रुपये है।"
        )
    elif lang == "te":
        speech_text = (
            f"ఆర్డర్ {target_order.order_code}, {target_order.product_name} కోసం మొత్తం {total_accepted} ఆమోదించబడిన యూనిట్లు ఉన్నాయి. "
            f"యూనిట్‌కు రేటు {target_order.payout_rate_per_unit:g} రూపాయలు. మొత్తం గ్రూప్ చెల్లింపు {total_payout:,.0f} రూపాయలు."
        )
    elif lang == "kn":
        speech_text = (
            f"ಆರ್ಡರ್ {target_order.order_code}, {target_order.product_name} ಗಾಗಿ ಒಟ್ಟು {total_accepted} ಅಂಗೀಕೃತ ಘಟಕಗಳಿವೆ. "
            f"ಪ್ರತಿ ಘಟಕದ ದರ {target_order.payout_rate_per_unit:g} ರೂಪಾಯಿಗಳು. ಒಟ್ಟು ಗುಂಪು ಪಾವತಿ {total_payout:,.0f} ರೂಪಾಯಿಗಳು."
        )
    else:
        speech_text = (
            f"Payout summary for {target_order.product_name}, order {target_order.order_code}. "
            f"Total accepted pieces are {total_accepted} {target_order.unit} at {target_order.payout_rate_per_unit:g} rupees per unit. "
            f"Total group payout is {total_payout:,.0f} rupees across {len(eligible_rows)} members."
        )

    return {
        "orders": [
            {
                "id": o.id,
                "order_code": o.order_code,
                "product_name": o.product_name,
                "unit": o.unit,
                "payout_rate_per_unit": o.payout_rate_per_unit,
            }
            for o in orders
        ],
        "selected_order": {
            "id": target_order.id,
            "order_code": target_order.order_code,
            "product_name": target_order.product_name,
            "unit": target_order.unit,
            "quantity": target_order.quantity,
            "payout_rate_per_unit": target_order.payout_rate_per_unit,
        },
        "members": member_rows,
        "summary": {
            "total_accepted_pieces": total_accepted,
            "total_group_payout": total_payout,
            "approval_status": approval_status,
            "payment_status": payment_status,
            "pending_count": sum(1 for r in eligible_rows if r["payout_status"] in ("uninitiated", "pending")),
        },
        "speech_summary": {
            "language": lang,
            "text": speech_text,
        },
    }


@router.post("/payouts/approve-order")
def approve_order_group_payout(
    payload: GroupPayoutApproveRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    earnings = (
        db.query(Earning)
        .filter(Earning.order_id == order.id, Earning.group_id == leader.group_id, Earning.accepted_units > 0)
        .all()
    )
    if not earnings:
        raise HTTPException(status_code=400, detail="No accepted units with earnings exist for this order yet.")

    now = datetime.now(timezone.utc)
    approved_count = 0
    total_approved_amount = 0.0

    for earning in earnings:
        expected = round(earning.accepted_units * earning.rate_per_unit, 2)
        if abs(expected - earning.total_earnings) > 0.01:
            raise HTTPException(
                status_code=409,
                detail="Financial mismatch detected on member earning record. Run quality/earning sync first.",
            )

        payout = db.query(Payout).filter(Payout.earning_id == earning.id).first()
        if not payout:
            count = db.query(Payout).count() + 1
            code = f"PAY-{datetime.now(timezone.utc).year}-{count:03d}"
            while db.query(Payout).filter(Payout.payout_code == code).first():
                count += 1
                code = f"PAY-{datetime.now(timezone.utc).year}-{count:03d}"
            payout = Payout(
                group_id=leader.group_id,
                payout_code=code,
                order_id=order.id,
                member_id=earning.member_id,
                earning_id=earning.id,
                accepted_units_snapshot=earning.accepted_units,
                rate_snapshot=earning.rate_per_unit,
                amount=expected,
                status="pending",
                notes="Created during group payout approval.",
            )
            db.add(payout)
            db.flush()

        if payout.status == "pending":
            if abs(payout.amount - expected) > 0.01 or payout.accepted_units_snapshot != earning.accepted_units:
                payout.accepted_units_snapshot = earning.accepted_units
                payout.rate_snapshot = earning.rate_per_unit
                payout.amount = expected
            prev = payout.status
            payout.status = "approved"
            payout.approved_by_id = leader.id
            payout.approved_at = now
            earning.payment_status = "approved"
            approved_count += 1
            total_approved_amount += payout.amount

            member = db.query(Member).filter(Member.id == payout.member_id).first()
            if member and member.user_id:
                create_notification(
                    db,
                    group_id=leader.group_id,
                    user_id=member.user_id,
                    title=f"Payout Approved: {payout.payout_code}",
                    message=f"Your payout of ₹{payout.amount:,.2f} for {order.product_name} has been approved.",
                    category="payout",
                    entity_type="payout",
                    entity_id=payout.id,
                )
            record_approval(
                db,
                group_id=leader.group_id,
                entity_type="payout",
                entity_id=payout.id,
                approver=leader,
                status="approved",
                previous_status=prev,
                new_status="approved",
                comments=payload.comments or f"Group payout approved for {order.order_code}",
            )

    if approved_count == 0:
        raise HTTPException(status_code=400, detail="All eligible payouts for this order are already approved or paid.")

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="group_payout_approved",
        entity_type="order",
        entity_id=order.id,
        new_state={"order_code": order.order_code, "approved_count": approved_count, "amount": round(total_approved_amount, 2)},
    )
    db.commit()
    return {
        "message": f"Approved {approved_count} member payouts totaling ₹{total_approved_amount:,.2f}.",
        "approved_count": approved_count,
        "total_approved_amount": round(total_approved_amount, 2),
    }


@router.post("/payouts", status_code=status.HTTP_201_CREATED)
def create_payout_from_earning(
    payload: PayoutCreateRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    earning = (
        db.query(Earning)
        .filter(Earning.id == payload.earning_id, Earning.group_id == leader.group_id)
        .first()
    )
    if not earning:
        raise HTTPException(status_code=404, detail="Earning record not found.")
    if earning.accepted_units <= 0 or earning.total_earnings <= 0:
        raise HTTPException(status_code=400, detail="Cannot create payout for zero accepted units.")

    existing = db.query(Payout).filter(Payout.earning_id == earning.id).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Payout {existing.payout_code} already exists for this earning record.",
        )

    expected = round(earning.accepted_units * earning.rate_per_unit, 2)
    if abs(expected - earning.total_earnings) > 0.01:
        raise HTTPException(
            status_code=400,
            detail="Inconsistent earning calculation detected. Run quality/earning sync before creating payout.",
        )

    count = db.query(Payout).count() + 1
    code = f"PAY-{datetime.now(timezone.utc).year}-{count:03d}"
    while db.query(Payout).filter(Payout.payout_code == code).first():
        count += 1
        code = f"PAY-{datetime.now(timezone.utc).year}-{count:03d}"

    payout = Payout(
        group_id=leader.group_id,
        payout_code=code,
        order_id=earning.order_id,
        member_id=earning.member_id,
        earning_id=earning.id,
        accepted_units_snapshot=earning.accepted_units,
        rate_snapshot=earning.rate_per_unit,
        amount=expected,
        status="pending",
        notes=payload.notes,
    )
    db.add(payout)
    db.flush()

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="payout_created",
        entity_type="payout",
        entity_id=payout.id,
        new_state={"payout_code": code, "amount": expected, "accepted_units": earning.accepted_units},
    )
    db.commit()
    return {"id": payout.id, "payout_code": payout.payout_code, "amount": payout.amount, "status": payout.status}


@router.post("/payouts/{payout_id}/approve")
def approve_payout(
    payout_id: int,
    payload: PayoutApproveRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    payout = db.query(Payout).filter(Payout.id == payout_id, Payout.group_id == leader.group_id).first()
    if not payout:
        raise HTTPException(status_code=404, detail="Payout not found.")
    if payout.status != "pending":
        raise HTTPException(status_code=400, detail=f"Payout is already {payout.status}.")

    earning = db.query(Earning).filter(Earning.id == payout.earning_id).first()
    if not earning:
        raise HTTPException(status_code=400, detail="Linked earning record is missing.")

    # Prevent approving inconsistent financial records
    expected = round(earning.accepted_units * earning.rate_per_unit, 2)
    if abs(payout.amount - expected) > 0.01 or payout.accepted_units_snapshot != earning.accepted_units:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Financial mismatch: payout amount (₹{payout.amount}) or accepted units snapshot "
                f"({payout.accepted_units_snapshot}) differs from current accepted earnings (₹{expected}, {earning.accepted_units} units)."
            ),
        )

    prev = payout.status
    payout.status = "approved"
    payout.approved_by_id = leader.id
    payout.approved_at = datetime.now(timezone.utc)
    earning.payment_status = "approved"

    member = db.query(Member).filter(Member.id == payout.member_id).first()
    if member and member.user_id:
        create_notification(
            db,
            group_id=leader.group_id,
            user_id=member.user_id,
            title=f"Payout Approved: {payout.payout_code}",
            message=f"Your payout of ₹{payout.amount:,.2f} has been approved by the Group Leader.",
            category="payout",
            entity_type="payout",
            entity_id=payout.id,
        )

    record_approval(
        db,
        group_id=leader.group_id,
        entity_type="payout",
        entity_id=payout.id,
        approver=leader,
        status="approved",
        previous_status=prev,
        new_status="approved",
        comments=payload.comments,
    )
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="payout_approved",
        entity_type="payout",
        entity_id=payout.id,
        previous_state={"status": prev},
        new_state={"status": "approved", "amount": payout.amount},
    )
    db.commit()
    return {"id": payout.id, "status": payout.status, "amount": payout.amount}


@router.post("/payouts/{payout_id}/mark-paid")
def mark_payout_paid(
    payout_id: int,
    payload: PayoutMarkPaidRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    payout = db.query(Payout).filter(Payout.id == payout_id, Payout.group_id == leader.group_id).first()
    if not payout:
        raise HTTPException(status_code=404, detail="Payout not found.")
    if payout.status != "approved":
        raise HTTPException(status_code=400, detail="Payout must be approved before recording payment.")

    prev = payout.status
    payout.status = "paid"
    payout.payout_reference = payload.payout_reference.strip()
    payout.payment_method_note = payload.payment_method_note.strip()
    payout.paid_at = datetime.now(timezone.utc)
    if payload.notes:
        payout.notes = payload.notes

    earning = db.query(Earning).filter(Earning.id == payout.earning_id).first()
    if earning:
        earning.payment_status = "paid"

    member = db.query(Member).filter(Member.id == payout.member_id).first()
    if member and member.user_id:
        create_notification(
            db,
            group_id=leader.group_id,
            user_id=member.user_id,
            title=f"Payment Recorded: {payout.payout_code}",
            message=f"Payment of ₹{payout.amount:,.2f} recorded (Ref: {payout.payout_reference}).",
            category="payout",
            entity_type="payout",
            entity_id=payout.id,
        )

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="payout_marked_paid",
        entity_type="payout",
        entity_id=payout.id,
        previous_state={"status": prev},
        new_state={"status": "paid", "payout_reference": payout.payout_reference},
    )
    db.commit()
    return {"id": payout.id, "status": payout.status, "payout_reference": payout.payout_reference}


# --- Reconciliation ---
@router.get("/reconciliation")
def list_reconciliations(leader: User = Depends(require_leader), db: Session = Depends(get_db)):
    rows = (
        db.query(ReconciliationRecord)
        .filter(ReconciliationRecord.group_id == leader.group_id)
        .order_by(ReconciliationRecord.created_at.desc())
        .all()
    )
    out = []
    for r in rows:
        order = db.query(Order).filter(Order.id == r.order_id).first()
        out.append({
            "id": r.id,
            "reconciliation_code": r.reconciliation_code,
            "order_id": r.order_id,
            "order_code": order.order_code if order else "",
            "product_name": order.product_name if order else "",
            "total_accepted_units": r.total_accepted_units,
            "total_payout_units": r.total_payout_units,
            "agreed_rate": r.agreed_rate,
            "expected_total_amount": r.expected_total_amount,
            "approved_payout_amount": r.approved_payout_amount,
            "paid_payout_amount": r.paid_payout_amount,
            "discrepancy_amount": r.discrepancy_amount,
            "status": r.status,
            "details": json.loads(r.details_json or "{}"),
            "created_at": r.created_at.isoformat(),
        })
    return out


@router.post("/reconciliation/run")
def execute_reconciliation(
    payload: ReconciliationRunRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    rec = run_order_reconciliation(db, order, leader)
    db.commit()
    return {
        "id": rec.id,
        "reconciliation_code": rec.reconciliation_code,
        "status": rec.status,
        "expected_total_amount": rec.expected_total_amount,
        "approved_payout_amount": rec.approved_payout_amount,
        "paid_payout_amount": rec.paid_payout_amount,
        "discrepancy_amount": rec.discrepancy_amount,
        "details": json.loads(rec.details_json or "{}"),
    }


# --- Notifications ---
@router.get("/notifications")
def list_notifications(
    category: Optional[str] = None,
    unread_only: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Notification).filter(Notification.user_id == current_user.id)
    if category and category != "all":
        query = query.filter(Notification.category == category)
    if unread_only:
        query = query.filter(Notification.is_read.is_(False))
    rows = query.order_by(Notification.created_at.desc()).limit(50).all()
    unread_count = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .count()
    )
    return {
        "unread_count": unread_count,
        "items": [
            {
                "id": n.id,
                "title": n.title,
                "message": n.message,
                "category": n.category,
                "entity_type": n.entity_type,
                "entity_id": n.entity_id,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat(),
            }
            for n in rows
        ],
    }


@router.post("/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == current_user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    n.is_read = True
    db.commit()
    return {"message": "Notification marked as read."}


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(Notification).filter(
        Notification.user_id == current_user.id, Notification.is_read.is_(False)
    ).update({"is_read": True})
    db.commit()
    return {"message": "All notifications marked as read."}


# --- Reports & CSV Export ---
def _build_report_rows(
    db: Session,
    *,
    group_id: int,
    report_type: str,
    order_id: Optional[int],
    member_id: Optional[int],
    status_filter: Optional[str],
) -> tuple[list[str], list[dict]]:
    if report_type == "order_performance":
        q = db.query(Order).filter(Order.group_id == group_id)
        if order_id:
            q = q.filter(Order.id == order_id)
        if status_filter and status_filter != "all":
            q = q.filter(Order.status == status_filter)
        rows = []
        for o in q.order_by(Order.created_at.desc()).all():
            acc = sum(r[0] for r in db.query(QualityInspection.accepted_quantity).filter(QualityInspection.order_id == o.id).all())
            rej = sum(r[0] for r in db.query(QualityInspection.rejected_quantity).filter(QualityInspection.order_id == o.id).all())
            rows.append({
                "order_code": o.order_code,
                "buyer_name": o.buyer_name,
                "product_name": o.product_name,
                "quantity": o.quantity,
                "accepted_units": acc,
                "rejected_units": rej,
                "selling_price": o.selling_price,
                "expected_profit": o.expected_profit,
                "deadline": o.delivery_deadline.isoformat(),
                "status": o.status,
            })
        return ["order_code", "buyer_name", "product_name", "quantity", "accepted_units", "rejected_units", "selling_price", "expected_profit", "deadline", "status"], rows

    if report_type == "member_performance":
        q = db.query(Member).filter(Member.group_id == group_id)
        if member_id:
            q = q.filter(Member.id == member_id)
        rows = []
        for m in q.all():
            assigned = sum(r[0] for r in db.query(Allocation.assigned_quantity).filter(Allocation.member_id == m.id).all())
            completed = sum(r[0] for r in db.query(ProductionUpdate.units_completed).filter(ProductionUpdate.member_id == m.id).all())
            acc = sum(r[0] for r in db.query(QualityInspection.accepted_quantity).filter(QualityInspection.member_id == m.id).all())
            earn = round(sum(r[0] for r in db.query(Earning.total_earnings).filter(Earning.member_id == m.id).all()), 2)
            rows.append({
                "member_code": m.member_code,
                "full_name": m.full_name,
                "available_capacity": m.available_capacity,
                "assigned_units": assigned,
                "completed_units": completed,
                "accepted_units": acc,
                "total_earnings": earn,
                "active_status": "Active" if m.active_status else "Inactive",
            })
        return ["member_code", "full_name", "available_capacity", "assigned_units", "completed_units", "accepted_units", "total_earnings", "active_status"], rows

    if report_type == "production":
        q = db.query(ProductionUpdate).join(Order, ProductionUpdate.order_id == Order.id).filter(Order.group_id == group_id)
        if order_id:
            q = q.filter(ProductionUpdate.order_id == order_id)
        if member_id:
            q = q.filter(ProductionUpdate.member_id == member_id)
        rows = []
        for p in q.order_by(ProductionUpdate.created_at.desc()).all():
            o = db.query(Order).filter(Order.id == p.order_id).first()
            m = db.query(Member).filter(Member.id == p.member_id).first()
            rows.append({
                "report_date": p.report_date.isoformat(),
                "order_code": o.order_code if o else "",
                "product_name": o.product_name if o else "",
                "member_name": m.full_name if m else "",
                "units_completed": p.units_completed,
                "status": p.status,
                "notes": p.notes or "",
            })
        return ["report_date", "order_code", "product_name", "member_name", "units_completed", "status", "notes"], rows

    if report_type == "quality":
        q = db.query(QualityInspection).join(Order, QualityInspection.order_id == Order.id).filter(Order.group_id == group_id)
        if order_id:
            q = q.filter(QualityInspection.order_id == order_id)
        if member_id:
            q = q.filter(QualityInspection.member_id == member_id)
        rows = []
        for qi in q.order_by(QualityInspection.created_at.desc()).all():
            o = db.query(Order).filter(Order.id == qi.order_id).first()
            m = db.query(Member).filter(Member.id == qi.member_id).first()
            rows.append({
                "inspection_date": qi.inspection_date.isoformat(),
                "order_code": o.order_code if o else "",
                "member_name": m.full_name if m else "",
                "submitted_quantity": qi.submitted_quantity,
                "accepted_quantity": qi.accepted_quantity,
                "rejected_quantity": qi.rejected_quantity,
                "rejection_reason": qi.rejection_reason or "",
            })
        return ["inspection_date", "order_code", "member_name", "submitted_quantity", "accepted_quantity", "rejected_quantity", "rejection_reason"], rows

    if report_type == "payout":
        q = db.query(Payout).filter(Payout.group_id == group_id)
        if order_id:
            q = q.filter(Payout.order_id == order_id)
        if member_id:
            q = q.filter(Payout.member_id == member_id)
        if status_filter and status_filter != "all":
            q = q.filter(Payout.status == status_filter)
        rows = []
        for p in q.order_by(Payout.created_at.desc()).all():
            o = db.query(Order).filter(Order.id == p.order_id).first()
            m = db.query(Member).filter(Member.id == p.member_id).first()
            rows.append({
                "payout_code": p.payout_code,
                "order_code": o.order_code if o else "",
                "member_name": m.full_name if m else "",
                "accepted_units": p.accepted_units_snapshot,
                "rate": p.rate_snapshot,
                "amount": p.amount,
                "status": p.status,
                "payout_reference": p.payout_reference or "",
            })
        return ["payout_code", "order_code", "member_name", "accepted_units", "rate", "amount", "status", "payout_reference"], rows

    if report_type == "risk":
        q = db.query(Order).filter(Order.group_id == group_id, Order.status != "cancelled")
        if order_id:
            q = q.filter(Order.id == order_id)
        rows = []
        for o in q.all():
            pred = predict_order_delivery_risk(db, o, persist=False)
            rows.append({
                "order_code": o.order_code,
                "product_name": o.product_name,
                "deadline": o.delivery_deadline.isoformat(),
                "risk_category": pred["risk_category"],
                "delay_probability_pct": pred["delay_probability_pct"],
                "completion_pct": pred["features"]["completion_pct"],
                "top_action": pred["recommended_actions"][0] if pred["recommended_actions"] else "",
            })
        return ["order_code", "product_name", "deadline", "risk_category", "delay_probability_pct", "completion_pct", "top_action"], rows

    # workload report
    q = db.query(Allocation).join(Order, Allocation.order_id == Order.id).filter(Order.group_id == group_id)
    if order_id:
        q = q.filter(Allocation.order_id == order_id)
    if member_id:
        q = q.filter(Allocation.member_id == member_id)
    rows = []
    for a in q.all():
        o = db.query(Order).filter(Order.id == a.order_id).first()
        m = db.query(Member).filter(Member.id == a.member_id).first()
        prod = sum(r[0] for r in db.query(ProductionUpdate.units_completed).filter(ProductionUpdate.allocation_id == a.id).all())
        rows.append({
            "order_code": o.order_code if o else "",
            "member_name": m.full_name if m else "",
            "assigned_quantity": a.assigned_quantity,
            "completed_quantity": prod,
            "remaining_quantity": max(a.assigned_quantity - prod, 0),
            "allocation_status": a.status,
        })
    return ["order_code", "member_name", "assigned_quantity", "completed_quantity", "remaining_quantity", "allocation_status"], rows


@router.get("/reports")
def get_report(
    report_type: str = Query(default="order_performance"),
    order_id: Optional[int] = None,
    member_id: Optional[int] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    columns, rows = _build_report_rows(
        db,
        group_id=leader.group_id,
        report_type=report_type,
        order_id=order_id,
        member_id=member_id,
        status_filter=status_filter,
    )
    return {"report_type": report_type, "columns": columns, "rows": rows}


@router.get("/reports/csv")
def download_report_csv(
    report_type: str = Query(default="order_performance"),
    order_id: Optional[int] = None,
    member_id: Optional[int] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    columns, rows = _build_report_rows(
        db,
        group_id=leader.group_id,
        report_type=report_type,
        order_id=order_id,
        member_id=member_id,
        status_filter=status_filter,
    )
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=columns)
    writer.writeheader()
    for r in rows:
        writer.writerow(r)
    buf.seek(0)
    filename = f"sahayakshg_{report_type}_report.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --- Append-only Audit Logs (no edit/delete endpoints) ---
@router.get("/audit-logs")
def list_audit_logs(
    entity_type: Optional[str] = None,
    action: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    query = db.query(AuditLog).filter(AuditLog.group_id == leader.group_id)
    if entity_type and entity_type != "all":
        query = query.filter(AuditLog.entity_type == entity_type)
    if action and action.strip():
        query = query.filter(AuditLog.action.ilike(f"%{action.strip()}%"))

    rows = query.order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [
        {
            "id": a.id,
            "user_id": a.user_id,
            "user_name": a.user_name,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "previous_state": json.loads(a.previous_state_json) if a.previous_state_json else None,
            "new_state": json.loads(a.new_state_json) if a.new_state_json else None,
            "metadata": json.loads(a.metadata_json) if a.metadata_json else None,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]
