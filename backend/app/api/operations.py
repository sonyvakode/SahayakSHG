import json
import os
import secrets
from datetime import date
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.core.security import require_internal_user, require_leader
from backend.app.ml.risk_predictor import get_model_metadata, predict_order_delivery_risk
from backend.app.models.entities import (
    Allocation,
    Member,
    Order,
    ProductionUpdate,
    QualityInspection,
    RiskPrediction,
    User,
)
from backend.app.schemas.schemas import (
    ProductionCreateRequest,
    QualityInspectionCreate,
    RiskPredictRequest,
)
from backend.app.services.audit_service import create_notification, record_approval, record_audit_log
from backend.app.services.earnings_service import recalculate_member_order_earning
from backend.app.services.monitoring_service import compute_order_monitoring_snapshot
from backend.app.services.quality_scorecard import QUALITY_SCORECARD, calculate_quality_scorecard

router = APIRouter(tags=["Production, Quality, Risk & Monitoring"])

ALLOWED_IMAGE_MIMES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB


@router.post("/production/upload-photo")
async def upload_production_photo(
    file: UploadFile = File(...),
    current_user: User = Depends(require_internal_user),
):
    if file.content_type not in ALLOWED_IMAGE_MIMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only JPEG, PNG, and WebP image files are permitted for production evidence.",
        )

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Image size must not exceed 5 MB.")

    # Verify magic bytes match allowed image signatures
    is_valid_magic = (
        content.startswith(b"\xff\xd8\xff")  # JPEG
        or content.startswith(b"\x89PNG\r\n\x1a\n")  # PNG
        or (content[:4] == b"RIFF" and content[8:12] == b"WEBP")  # WebP
    )
    if not is_valid_magic:
        raise HTTPException(status_code=400, detail="File signature does not match a valid image format.")

    ext = ALLOWED_IMAGE_MIMES[file.content_type]
    safe_name = f"prod_{current_user.group_id}_{current_user.id}_{secrets.token_hex(8)}{ext}"
    upload_root = settings.upload_dir
    dest = (upload_root / safe_name).resolve()
    if not str(dest).startswith(str(upload_root) + os.sep):
        raise HTTPException(status_code=400, detail="Invalid file path.")

    dest.write_bytes(content)
    return {
        "photo_filename": safe_name,
        "photo_mime": file.content_type,
        "photo_size": len(content),
    }


@router.get("/production/photos/{filename}")
def get_production_photo(
    filename: str,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    # Strict filename & directory confinement check
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    upload_root = settings.upload_dir
    target = (upload_root / filename).resolve()
    if not str(target).startswith(str(upload_root) + os.sep) or not target.exists():
        raise HTTPException(status_code=404, detail="Photo evidence not found.")

    record = db.query(ProductionUpdate).filter(ProductionUpdate.photo_filename == filename).first()
    if not record:
        raise HTTPException(status_code=404, detail="Photo metadata not found.")
    order = db.query(Order).filter(Order.id == record.order_id, Order.group_id == current_user.group_id).first()
    if not order:
        raise HTTPException(status_code=403, detail="Access denied.")
    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        if not member or record.member_id != member.id:
            raise HTTPException(status_code=403, detail="Access denied.")

    return FileResponse(target, media_type=record.photo_mime or "image/jpeg")


@router.get("/production")
def list_production_updates(
    order_id: Optional[int] = None,
    member_id: Optional[int] = None,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    query = (
        db.query(ProductionUpdate)
        .join(Order, ProductionUpdate.order_id == Order.id)
        .filter(Order.group_id == current_user.group_id)
    )
    if order_id is not None:
        query = query.filter(ProductionUpdate.order_id == order_id)
    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        if not member:
            return []
        query = query.filter(ProductionUpdate.member_id == member.id)
    elif member_id is not None:
        query = query.filter(ProductionUpdate.member_id == member_id)

    rows = query.order_by(ProductionUpdate.created_at.desc()).all()
    results = []
    for r in rows:
        order = db.query(Order).filter(Order.id == r.order_id).first()
        member = db.query(Member).filter(Member.id == r.member_id).first()
        results.append({
            "id": r.id,
            "order_id": r.order_id,
            "order_code": order.order_code if order else "",
            "product_name": order.product_name if order else "",
            "unit": order.unit if order else "units",
            "allocation_id": r.allocation_id,
            "member_id": r.member_id,
            "member_name": member.full_name if member else "",
            "member_code": member.member_code if member else "",
            "units_completed": r.units_completed,
            "report_date": r.report_date.isoformat(),
            "status": r.status,
            "notes": r.notes,
            "photo_filename": r.photo_filename,
            "created_at": r.created_at.isoformat(),
        })
    return results


@router.post("/production", status_code=status.HTTP_201_CREATED)
def log_production_update(
    payload: ProductionCreateRequest,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == current_user.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        if not member:
            raise HTTPException(status_code=404, detail="Member profile not linked to your account.")
        target_member_id = member.id
        if payload.leader_override:
            raise HTTPException(status_code=403, detail="Only a Group Leader can override assigned limits.")
    else:
        if not payload.member_id:
            raise HTTPException(status_code=400, detail="member_id is required when logging on behalf of a member.")
        target_member_id = payload.member_id

    alloc = (
        db.query(Allocation)
        .filter(Allocation.order_id == order.id, Allocation.member_id == target_member_id)
        .first()
    )
    if not alloc:
        raise HTTPException(status_code=400, detail="Member is not allocated to this order.")
    if alloc.status != "approved":
        raise HTTPException(status_code=400, detail="Allocation must be approved by the Group Leader before logging production.")

    if payload.client_submission_id:
        existing_dup = (
            db.query(ProductionUpdate)
            .filter(
                ProductionUpdate.member_id == target_member_id,
                ProductionUpdate.client_submission_id == payload.client_submission_id,
            )
            .first()
        )
        if existing_dup:
            return {
                "id": existing_dup.id,
                "message": "Production update already synced.",
                "units_completed": existing_dup.units_completed,
                "duplicate_prevented": True,
            }

    already_completed = sum(
        r[0]
        for r in db.query(ProductionUpdate.units_completed)
        .filter(ProductionUpdate.allocation_id == alloc.id)
        .all()
    )
    if (already_completed + payload.units_completed) > alloc.assigned_quantity and not payload.leader_override:
        remaining = max(alloc.assigned_quantity - already_completed, 0)
        raise HTTPException(
            status_code=400,
            detail=(
                f"Cannot report {payload.units_completed} units: only {remaining} of {alloc.assigned_quantity} "
                f"assigned units remain (without Group Leader approval)."
            ),
        )

    entry = ProductionUpdate(
        order_id=order.id,
        allocation_id=alloc.id,
        member_id=target_member_id,
        units_completed=payload.units_completed,
        report_date=payload.report_date or date.today(),
        status="reviewed" if current_user.role == "leader" else payload.status,
        notes=payload.notes,
        photo_filename=payload.photo_filename,
        photo_mime=payload.photo_mime,
        photo_size=payload.photo_size,
        client_submission_id=payload.client_submission_id,
        reviewed_by_id=current_user.id if current_user.role == "leader" else None,
    )
    db.add(entry)
    db.flush()

    if order.status == "approved":
        order.status = "in_production"

    recalculate_member_order_earning(db, order, target_member_id)

    # Notify group leader when a member submits production
    member_obj = db.query(Member).filter(Member.id == target_member_id).first()
    if current_user.role == "member":
        leaders = db.query(User).filter(User.group_id == current_user.group_id, User.role == "leader").all()
        for ldr in leaders:
            create_notification(
                db,
                group_id=current_user.group_id,
                user_id=ldr.id,
                title=f"Production Update: {order.order_code}",
                message=f"{member_obj.full_name if member_obj else 'Member'} submitted {payload.units_completed} {order.unit} for {order.product_name}.",
                category="production",
                entity_type="order",
                entity_id=order.id,
            )

    record_audit_log(
        db,
        group_id=current_user.group_id,
        user=current_user,
        action="production_logged",
        entity_type="production_update",
        entity_id=entry.id,
        new_state={"order_code": order.order_code, "member_id": target_member_id, "units": payload.units_completed},
    )
    db.commit()
    return {
        "id": entry.id,
        "message": "Production update recorded.",
        "units_completed": entry.units_completed,
        "duplicate_prevented": False,
    }


@router.post("/production/{update_id}/review")
def review_production_update(
    update_id: int,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    entry = db.query(ProductionUpdate).filter(ProductionUpdate.id == update_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Production update not found.")
    order = db.query(Order).filter(Order.id == entry.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=403, detail="Access denied.")
    entry.status = "reviewed"
    entry.reviewed_by_id = leader.id
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="production_reviewed",
        entity_type="production_update",
        entity_id=entry.id,
    )
    db.commit()
    return {"message": "Production update marked as reviewed."}


# --- Quality Inspection ---
@router.get("/quality")
def list_quality_inspections(
    order_id: Optional[int] = None,
    current_user: User = Depends(require_internal_user),
    db: Session = Depends(get_db),
):
    query = (
        db.query(QualityInspection)
        .join(Order, QualityInspection.order_id == Order.id)
        .filter(Order.group_id == current_user.group_id)
    )
    if order_id is not None:
        query = query.filter(QualityInspection.order_id == order_id)
    if current_user.role == "member":
        member = db.query(Member).filter(Member.user_id == current_user.id).first()
        if not member:
            return []
        query = query.filter(QualityInspection.member_id == member.id)

    rows = query.order_by(QualityInspection.created_at.desc()).all()
    results = []
    for r in rows:
        order = db.query(Order).filter(Order.id == r.order_id).first()
        member = db.query(Member).filter(Member.id == r.member_id).first()
        inspector = db.query(User).filter(User.id == r.inspector_id).first() if r.inspector_id else None
        results.append({
            "id": r.id,
            "order_id": r.order_id,
            "order_code": order.order_code if order else "",
            "product_name": order.product_name if order else "",
            "unit": order.unit if order else "units",
            "member_id": r.member_id,
            "member_name": member.full_name if member else "",
            "submitted_quantity": r.submitted_quantity,
            "accepted_quantity": r.accepted_quantity,
            "rejected_quantity": r.rejected_quantity,
            "rejection_reason": r.rejection_reason,
            "inspection_date": r.inspection_date.isoformat(),
            "inspector_name": inspector.full_name if inspector else "Leader",
            "approval_status": r.approval_status,
            "notes": r.notes,
            "scorecard": json.loads(r.scorecard_json) if r.scorecard_json else None,
            "created_at": r.created_at.isoformat(),
        })
    return results


@router.get("/quality/scorecard")
def get_quality_scorecard(_user: User = Depends(require_internal_user)):
    return QUALITY_SCORECARD


@router.post("/quality", status_code=status.HTTP_201_CREATED)
def submit_quality_inspection(
    payload: QualityInspectionCreate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    alloc = (
        db.query(Allocation)
        .filter(Allocation.order_id == order.id, Allocation.member_id == payload.member_id)
        .first()
    )
    if not alloc:
        raise HTTPException(status_code=400, detail="Member is not allocated to this order.")

    if (payload.accepted_quantity + payload.rejected_quantity) > payload.submitted_quantity:
        raise HTTPException(
            status_code=400,
            detail="Accepted quantity plus rejected quantity cannot exceed submitted quantity.",
        )

    # Validate against total produced units minus already inspected units
    total_produced = sum(
        r[0]
        for r in db.query(ProductionUpdate.units_completed)
        .filter(ProductionUpdate.allocation_id == alloc.id)
        .all()
    )
    already_inspected = sum(
        r[0] + r[1]
        for r in db.query(QualityInspection.accepted_quantity, QualityInspection.rejected_quantity)
        .filter(QualityInspection.allocation_id == alloc.id)
        .all()
    )
    available_to_inspect = max(total_produced - already_inspected, 0)
    if payload.submitted_quantity > available_to_inspect:
        raise HTTPException(
            status_code=400,
            detail=f"Only {available_to_inspect} uninspected produced units remain for this member on this order.",
        )

    scorecard = (
        calculate_quality_scorecard(payload.scorecard_ratings.model_dump())
        if payload.scorecard_ratings
        else None
    )
    qi = QualityInspection(
        order_id=order.id,
        allocation_id=alloc.id,
        member_id=payload.member_id,
        submitted_quantity=payload.submitted_quantity,
        accepted_quantity=payload.accepted_quantity,
        rejected_quantity=payload.rejected_quantity,
        rejection_reason=payload.rejection_reason,
        inspection_date=payload.inspection_date or date.today(),
        inspector_id=leader.id,
        approval_status="approved",
        notes=payload.notes,
        scorecard_json=json.dumps(scorecard) if scorecard else None,
    )
    db.add(qi)
    db.flush()

    earning = recalculate_member_order_earning(db, order, payload.member_id)

    # Check if total accepted meets order quantity
    total_accepted_order = sum(
        r[0]
        for r in db.query(QualityInspection.accepted_quantity)
        .filter(QualityInspection.order_id == order.id)
        .all()
    )
    if total_accepted_order >= order.quantity:
        order.status = "completed"
    elif order.status in ("approved", "in_production"):
        order.status = "quality_check"

    member_obj = db.query(Member).filter(Member.id == payload.member_id).first()
    if member_obj and member_obj.user_id:
        create_notification(
            db,
            group_id=leader.group_id,
            user_id=member_obj.user_id,
            title=f"Quality Inspection Result: {order.order_code}",
            message=(
                f"{payload.accepted_quantity} accepted, {payload.rejected_quantity} rejected out of "
                f"{payload.submitted_quantity} {order.unit}. Updated earnings: ₹{earning.total_earnings:,.2f}."
            ),
            category="quality",
            entity_type="order",
            entity_id=order.id,
        )

    record_approval(
        db,
        group_id=leader.group_id,
        entity_type="quality",
        entity_id=qi.id,
        approver=leader,
        status="approved",
        previous_status="submitted",
        new_status="approved",
        comments=payload.notes or payload.rejection_reason,
    )
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="quality_inspected",
        entity_type="quality_inspection",
        entity_id=qi.id,
        new_state={
            "order_code": order.order_code,
            "member_id": payload.member_id,
            "accepted": payload.accepted_quantity,
            "rejected": payload.rejected_quantity,
            "updated_earnings": earning.total_earnings,
        },
    )
    db.commit()
    return {
        "id": qi.id,
        "accepted_quantity": qi.accepted_quantity,
        "rejected_quantity": qi.rejected_quantity,
        "scorecard": scorecard,
        "updated_member_earnings": earning.total_earnings,
    }


# --- ML Delivery Risk & Monitoring ---
@router.get("/risk/model-info")
def risk_model_info(_user: User = Depends(require_internal_user)):
    return get_model_metadata()


@router.get("/risk/orders")
def list_orders_risk(current_user: User = Depends(require_internal_user), db: Session = Depends(get_db)):
    orders = (
        db.query(Order)
        .filter(
            Order.group_id == current_user.group_id,
            Order.status.notin_(["completed", "delivered", "cancelled"]),
        )
        .order_by(Order.delivery_deadline.asc())
        .all()
    )
    predictions = [predict_order_delivery_risk(db, o, persist=False) for o in orders]
    monitoring = [compute_order_monitoring_snapshot(db, o) for o in orders]
    mon_map = {m["order_id"]: m for m in monitoring}
    for p in predictions:
        p["monitoring"] = mon_map.get(p["order_id"])
    return predictions


@router.post("/risk/predict")
def run_risk_prediction(
    payload: RiskPredictRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == payload.order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    result = predict_order_delivery_risk(db, order, persist=True)
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="risk_prediction_run",
        entity_type="order",
        entity_id=order.id,
        new_state={"risk_category": result["risk_category"], "delay_probability": result["delay_probability"]},
    )
    db.commit()
    return result


@router.get("/monitoring/alerts")
def get_monitoring_alerts(current_user: User = Depends(require_internal_user), db: Session = Depends(get_db)):
    orders = (
        db.query(Order)
        .filter(Order.group_id == current_user.group_id, Order.status != "cancelled")
        .order_by(Order.delivery_deadline.asc())
        .all()
    )
    return [compute_order_monitoring_snapshot(db, o) for o in orders]
