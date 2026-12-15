import json
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import require_customer, require_leader
from backend.app.ml.risk_predictor import predict_order_delivery_risk
from backend.app.models.entities import (
    Allocation,
    CustomerOrderRequest,
    Member,
    Order,
    OrderPricingHistory,
    Product,
    ProductionUpdate,
    QualityInspection,
    Quotation,
    SHGGroup,
    User,
)
from backend.app.schemas.schemas import (
    CustomerOrderRequestCreate,
    OrderDispatchUpdateRequest,
    ProductCreate,
    ProductUpdate,
    QuotationCreate,
    QuotationRespondRequest,
)
from backend.app.services.allocation_service import get_member_active_workload
from backend.app.services.audit_service import create_notification, record_approval, record_audit_log
from backend.app.services.pricing_service import calculate_pricing_breakdown

router = APIRouter(tags=["Product Catalog, Customer Orders, Quotations & Dispatch"])

CUSTOMER_STATUS_LABELS = {
    "request_submitted": "Request Submitted",
    "quotation_ready": "Quotation Ready",
    "awaiting_customer_confirmation": "Awaiting Customer Confirmation",
    "order_confirmed": "Order Confirmed",
    "production_started": "Production Started",
    "production_in_progress": "Production in Progress",
    "quality_checking": "Quality Checking",
    "ready_for_dispatch": "Ready for Dispatch",
    "dispatched": "Dispatched",
    "delivered": "Delivered",
    "completed": "Completed",
    "declined": "Declined",
    "cancelled": "Cancelled",
}


def _resolve_storefront_group(db: Session) -> Optional[SHGGroup]:
    grp_with_products = (
        db.query(SHGGroup)
        .join(Product, Product.group_id == SHGGroup.id)
        .filter(Product.is_active.is_(True))
        .order_by(SHGGroup.is_demo.asc(), SHGGroup.id.asc())
        .first()
    )
    if grp_with_products:
        return grp_with_products

    grp = db.query(SHGGroup).filter(SHGGroup.is_demo.is_(False)).order_by(SHGGroup.id.asc()).first()
    if not grp:
        grp = db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
    if not grp:
        from backend.app.services.seed_service import seed_demo_dataset

        seed_demo_dataset(db)
        grp = db.query(SHGGroup).order_by(SHGGroup.id.asc()).first()
    return grp


def _serialize_product(p: Product, group: Optional[SHGGroup] = None) -> dict:
    try:
        custom_opts = json.loads(p.customization_options_json or "[]")
    except Exception:
        custom_opts = []
    try:
        req_skills = json.loads(p.required_skills_json or "[]")
    except Exception:
        req_skills = []
    return {
        "id": p.id,
        "product_code": p.product_code,
        "name": p.name,
        "category": p.category,
        "description": p.description,
        "image_key": p.image_key,
        "indicative_price": p.indicative_price,
        "unit": p.unit,
        "minimum_order_quantity": p.minimum_order_quantity,
        "lead_time_days": p.lead_time_days,
        "material_cost_estimate": p.material_cost_estimate,
        "labour_cost_estimate": p.labour_cost_estimate,
        "overhead_cost_estimate": p.overhead_cost_estimate,
        "recommended_payout_rate": p.recommended_payout_rate,
        "customization_options": custom_opts,
        "required_skills": req_skills,
        "availability_status": p.availability_status,
        "is_active": p.is_active,
        "group_name": group.name if group else "Sakhi Women's Self-Help Group",
        "group_location": (
            ", ".join(x for x in [group.village_or_city, group.state] if x)
            if group
            else "Hyderabad, Telangana"
        ),
        "created_at": p.created_at.isoformat() if p.created_at else None,
    }


def _serialize_quotation(q: Quotation, include_internal_costs: bool = False) -> dict:
    payload = {
        "id": q.id,
        "quotation_code": q.quotation_code,
        "request_id": q.request_id,
        "product_name": q.product_name,
        "quantity": q.quantity,
        "unit": q.unit,
        "unit_price": q.unit_price,
        "total_price": q.total_price,
        "customization_summary": q.customization_summary,
        "estimated_delivery_date": q.estimated_delivery_date.isoformat(),
        "lead_time_days": q.lead_time_days,
        "advance_payment_pct": q.advance_payment_pct,
        "advance_amount": round(q.total_price * (q.advance_payment_pct / 100.0), 2),
        "terms_and_conditions": q.terms_and_conditions,
        "leader_notes": q.leader_notes,
        "status": q.status,
        "responded_at": q.responded_at.isoformat() if q.responded_at else None,
        "customer_response_note": q.customer_response_note,
        "created_at": q.created_at.isoformat() if q.created_at else None,
    }
    if include_internal_costs:
        payload.update({
            "material_cost_per_unit": q.material_cost_per_unit,
            "labour_cost_per_unit": q.labour_cost_per_unit,
            "overhead_cost_per_unit": q.overhead_cost_per_unit,
            "markup_percentage": q.markup_percentage,
            "payout_rate_per_unit": q.payout_rate_per_unit,
        })
    return payload


def _serialize_request(
    req: CustomerOrderRequest,
    db: Session,
    *,
    include_internal_costs: bool = False,
) -> dict:
    quotations = (
        db.query(Quotation)
        .filter(Quotation.request_id == req.id)
        .order_by(Quotation.created_at.desc())
        .all()
    )
    active_quote = next((q for q in quotations if q.status in ("sent", "accepted")), quotations[0] if quotations else None)
    order = db.query(Order).filter(Order.id == req.order_id).first() if req.order_id else None

    effective_status = req.status
    if active_quote and active_quote.status == "sent" and req.status == "quotation_ready":
        effective_status = "awaiting_customer_confirmation"

    return {
        "id": req.id,
        "request_code": req.request_code,
        "product_id": req.product_id,
        "product_name": req.product_name,
        "unit": req.unit,
        "quantity": req.quantity,
        "customization_requirements": req.customization_requirements,
        "delivery_location": req.delivery_location,
        "preferred_delivery_date": req.preferred_delivery_date.isoformat(),
        "customer_name": req.customer_name,
        "customer_organization": req.customer_organization,
        "customer_phone": req.customer_phone,
        "customer_email": req.customer_email,
        "additional_instructions": req.additional_instructions,
        "status": effective_status,
        "status_label": CUSTOMER_STATUS_LABELS.get(effective_status, effective_status.replace("_", " ").title()),
        "order_id": req.order_id,
        "order_code": order.order_code if order else None,
        "active_quotation": _serialize_quotation(active_quote, include_internal_costs=include_internal_costs) if active_quote else None,
        "quotations": [_serialize_quotation(q, include_internal_costs=include_internal_costs) for q in quotations],
        "created_at": req.created_at.isoformat() if req.created_at else None,
    }


def _derive_customer_status(order: Order, db: Session) -> tuple[str, int]:
    """Computes safe customer-facing milestone + aggregate completion percentage without exposing member details."""
    prod_qty = sum(r[0] for r in db.query(ProductionUpdate.units_completed).filter(ProductionUpdate.order_id == order.id).all())
    acc_qty = sum(r[0] for r in db.query(QualityInspection.accepted_quantity).filter(QualityInspection.order_id == order.id).all())
    completion_pct = round(min((max(prod_qty, acc_qty) / max(order.quantity, 1)) * 100.0, 100.0))

    if order.customer_status in ("ready_for_dispatch", "dispatched", "delivered", "completed"):
        return order.customer_status, 100 if order.customer_status in ("dispatched", "delivered", "completed") else max(completion_pct, 95)

    if order.status == "delivered":
        return "delivered", 100
    if order.status == "completed":
        return "ready_for_dispatch", 100
    if order.status == "quality_check":
        return "quality_checking", max(completion_pct, 75)
    if order.status == "in_production":
        if completion_pct >= 25:
            return "production_in_progress", completion_pct
        return "production_started", max(completion_pct, 10)
    if order.status == "cancelled":
        return "cancelled", completion_pct
    return "order_confirmed", 0


def _serialize_customer_order(order: Order, db: Session) -> dict:
    c_status, completion_pct = _derive_customer_status(order, db)
    quotation = db.query(Quotation).filter(Quotation.id == order.quotation_id).first() if order.quotation_id else None
    req = db.query(CustomerOrderRequest).filter(CustomerOrderRequest.id == order.customer_request_id).first() if order.customer_request_id else None

    stage_order = [
        ("order_confirmed", "Order Confirmed"),
        ("production_started", "Production Started"),
        ("production_in_progress", "In Production"),
        ("quality_checking", "Quality Check"),
        ("ready_for_dispatch", "Ready for Dispatch"),
        ("dispatched", "Dispatched"),
        ("delivered", "Delivered"),
        ("completed", "Completed"),
    ]
    stage_keys = [s[0] for s in stage_order]
    current_idx = stage_keys.index(c_status) if c_status in stage_keys else 0
    timeline_steps = [
        {
            "key": key,
            "label": label,
            "completed": idx <= current_idx,
            "current": idx == current_idx,
        }
        for idx, (key, label) in enumerate(stage_order)
    ]

    return {
        "id": order.id,
        "order_code": order.order_code,
        "product_name": order.product_name,
        "product_description": order.product_description,
        "quantity": order.quantity,
        "unit": order.unit,
        "unit_price": order.selling_price,
        "total_amount": round(order.selling_price * order.quantity, 2),
        "delivery_location": order.delivery_location or "Hyderabad, Telangana",
        "delivery_deadline": order.delivery_deadline.isoformat(),
        "customer_status": c_status,
        "customer_status_label": CUSTOMER_STATUS_LABELS.get(c_status, c_status.replace("_", " ").title()),
        "completion_pct": completion_pct,
        "dispatch_carrier": order.dispatch_carrier,
        "dispatch_tracking_ref": order.dispatch_tracking_ref,
        "dispatched_at": order.dispatched_at.isoformat() if order.dispatched_at else None,
        "delivered_at": order.delivered_at.isoformat() if order.delivered_at else None,
        "dispatch_notes": order.dispatch_notes,
        "quotation_code": quotation.quotation_code if quotation else None,
        "request_code": req.request_code if req else None,
        "customization_summary": quotation.customization_summary if quotation else order.quality_requirements,
        "timeline_steps": timeline_steps,
        "created_at": order.created_at.isoformat() if order.created_at else None,
    }


# --- Public Customer-Facing Product Catalog ---
@router.get("/catalog/products")
def list_public_catalog_products(
    category: Optional[str] = None,
    search: Optional[str] = None,
    availability: Optional[str] = None,
    db: Session = Depends(get_db),
):
    grp = _resolve_storefront_group(db)
    if not grp:
        return {"group_name": "Sakhi Women's Self-Help Group", "categories": [], "items": []}

    query = db.query(Product).filter(Product.group_id == grp.id, Product.is_active.is_(True))
    if category and category != "all":
        query = query.filter(Product.category == category)
    if availability and availability != "all":
        query = query.filter(Product.availability_status == availability)
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(or_(Product.name.ilike(term), Product.description.ilike(term), Product.category.ilike(term)))

    products = query.order_by(Product.id.asc()).all()
    all_cats = sorted({
        r[0]
        for r in db.query(Product.category).filter(Product.group_id == grp.id, Product.is_active.is_(True)).all()
    })
    return {
        "group_name": grp.name,
        "group_location": ", ".join(x for x in [grp.village_or_city, grp.state] if x),
        "categories": all_cats,
        "items": [_serialize_product(p, grp) for p in products],
    }


@router.get("/catalog/products/{product_id}")
def get_public_catalog_product(product_id: int, db: Session = Depends(get_db)):
    product = db.query(Product).filter(Product.id == product_id, Product.is_active.is_(True)).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found in catalog.")
    grp = db.query(SHGGroup).filter(SHGGroup.id == product.group_id).first()
    return _serialize_product(product, grp)


# --- Leader Product Catalog Management ---
@router.get("/products")
def list_leader_products(leader: User = Depends(require_leader), db: Session = Depends(get_db)):
    grp = db.query(SHGGroup).filter(SHGGroup.id == leader.group_id).first()
    rows = db.query(Product).filter(Product.group_id == leader.group_id).order_by(Product.id.asc()).all()
    return [_serialize_product(p, grp) for p in rows]


@router.post("/products", status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    next_num = db.query(Product).count() + 101
    code = f"PRD-{next_num:03d}"
    while db.query(Product).filter(Product.product_code == code).first():
        next_num += 1
        code = f"PRD-{next_num:03d}"

    product = Product(
        group_id=leader.group_id,
        product_code=code,
        name=payload.name.strip(),
        category=payload.category.strip(),
        description=payload.description.strip(),
        image_key=payload.image_key.strip(),
        indicative_price=payload.indicative_price,
        unit=payload.unit.strip(),
        minimum_order_quantity=payload.minimum_order_quantity,
        lead_time_days=payload.lead_time_days,
        material_cost_estimate=payload.material_cost_estimate,
        labour_cost_estimate=payload.labour_cost_estimate,
        overhead_cost_estimate=payload.overhead_cost_estimate,
        recommended_payout_rate=payload.recommended_payout_rate,
        customization_options_json=json.dumps([c.strip() for c in payload.customization_options if c.strip()]),
        required_skills_json=json.dumps([s.strip() for s in payload.required_skills if s.strip()]),
        availability_status=payload.availability_status,
        is_active=True,
        is_demo=False,
    )
    db.add(product)
    db.flush()

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="catalog_product_created",
        entity_type="product",
        entity_id=product.id,
        new_state={"product_code": code, "name": product.name, "indicative_price": product.indicative_price},
    )
    db.commit()
    db.refresh(product)
    grp = db.query(SHGGroup).filter(SHGGroup.id == leader.group_id).first()
    return _serialize_product(product, grp)


@router.put("/products/{product_id}")
def update_product(
    product_id: int,
    payload: ProductUpdate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    product = db.query(Product).filter(Product.id == product_id, Product.group_id == leader.group_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found.")

    prev = {"name": product.name, "indicative_price": product.indicative_price, "availability": product.availability_status}
    if payload.name is not None:
        product.name = payload.name.strip()
    if payload.category is not None:
        product.category = payload.category.strip()
    if payload.description is not None:
        product.description = payload.description.strip()
    if payload.image_key is not None:
        product.image_key = payload.image_key.strip()
    if payload.indicative_price is not None:
        product.indicative_price = payload.indicative_price
    if payload.unit is not None:
        product.unit = payload.unit.strip()
    if payload.minimum_order_quantity is not None:
        product.minimum_order_quantity = payload.minimum_order_quantity
    if payload.lead_time_days is not None:
        product.lead_time_days = payload.lead_time_days
    if payload.material_cost_estimate is not None:
        product.material_cost_estimate = payload.material_cost_estimate
    if payload.labour_cost_estimate is not None:
        product.labour_cost_estimate = payload.labour_cost_estimate
    if payload.overhead_cost_estimate is not None:
        product.overhead_cost_estimate = payload.overhead_cost_estimate
    if payload.recommended_payout_rate is not None:
        product.recommended_payout_rate = payload.recommended_payout_rate
    if payload.customization_options is not None:
        product.customization_options_json = json.dumps([c.strip() for c in payload.customization_options if c.strip()])
    if payload.required_skills is not None:
        product.required_skills_json = json.dumps([s.strip() for s in payload.required_skills if s.strip()])
    if payload.availability_status is not None:
        product.availability_status = payload.availability_status
    if payload.is_active is not None:
        product.is_active = payload.is_active

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="catalog_product_updated",
        entity_type="product",
        entity_id=product.id,
        previous_state=prev,
        new_state={"name": product.name, "indicative_price": product.indicative_price, "availability": product.availability_status},
    )
    db.commit()
    db.refresh(product)
    grp = db.query(SHGGroup).filter(SHGGroup.id == leader.group_id).first()
    return _serialize_product(product, grp)


@router.delete("/products/{product_id}")
def archive_product(
    product_id: int,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    product = db.query(Product).filter(Product.id == product_id, Product.group_id == leader.group_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found.")
    product.is_active = False
    product.availability_status = "unavailable"
    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="catalog_product_archived",
        entity_type="product",
        entity_id=product.id,
    )
    db.commit()
    return {"message": f"{product.name} removed from active storefront."}


# --- Customer Order Request & Quotation Workflow ---
@router.post("/customer/requests", status_code=status.HTTP_201_CREATED)
def submit_customer_order_request(
    payload: CustomerOrderRequestCreate,
    customer: User = Depends(require_customer),
    db: Session = Depends(get_db),
):
    product = None
    if payload.product_id is not None:
        product = db.query(Product).filter(Product.id == payload.product_id, Product.is_active.is_(True)).first()
        if not product:
            raise HTTPException(status_code=404, detail="Selected product is no longer active.")
        if product.availability_status == "unavailable":
            raise HTTPException(status_code=400, detail=f"{product.name} is currently unavailable for new bulk orders.")
        if payload.quantity < product.minimum_order_quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Minimum order quantity for {product.name} is {product.minimum_order_quantity} {product.unit}.",
            )
        target_group_id = product.group_id
        resolved_product_name = product.name
        resolved_unit = product.unit
    else:
        if not payload.product_name or not payload.product_name.strip():
            raise HTTPException(status_code=400, detail="Product selection or product name is required.")
        target_group_id = customer.group_id
        resolved_product_name = payload.product_name.strip()
        resolved_unit = "pieces"

    year = date.today().year
    next_num = db.query(CustomerOrderRequest).count() + 101
    req_code = f"REQ-{year}-{next_num:03d}"
    while db.query(CustomerOrderRequest).filter(CustomerOrderRequest.request_code == req_code).first():
        next_num += 1
        req_code = f"REQ-{year}-{next_num:03d}"

    req = CustomerOrderRequest(
        group_id=target_group_id,
        request_code=req_code,
        customer_user_id=customer.id,
        product_id=product.id if product else None,
        product_name=resolved_product_name,
        unit=resolved_unit,
        quantity=payload.quantity,
        customization_requirements=(payload.customization_requirements or "").strip() or None,
        delivery_location=payload.delivery_location.strip(),
        preferred_delivery_date=payload.preferred_delivery_date,
        customer_name=payload.customer_name.strip(),
        customer_organization=(payload.customer_organization or customer.organization_name or "").strip() or None,
        customer_phone=payload.customer_phone.strip(),
        customer_email=str(payload.customer_email).lower().strip(),
        additional_instructions=(payload.additional_instructions or "").strip() or None,
        status="request_submitted",
        is_demo=False,
    )
    db.add(req)
    db.flush()

    leaders = db.query(User).filter(User.group_id == target_group_id, User.role == "leader").all()
    buyer_label = req.customer_organization or req.customer_name
    for ldr in leaders:
        create_notification(
            db,
            group_id=target_group_id,
            user_id=ldr.id,
            title=f"New Bulk Order Request: {req.request_code}",
            message=(
                f"{buyer_label} requested {req.quantity} {req.unit} of {req.product_name} "
                f"for {req.delivery_location} by {req.preferred_delivery_date.isoformat()}."
            ),
            category="order_request",
            entity_type="customer_request",
            entity_id=req.id,
        )

    record_audit_log(
        db,
        group_id=target_group_id,
        user=customer,
        action="customer_order_request_submitted",
        entity_type="customer_order_request",
        entity_id=req.id,
        new_state={"request_code": req.request_code, "product": req.product_name, "quantity": req.quantity},
    )
    db.commit()
    db.refresh(req)
    return _serialize_request(req, db, include_internal_costs=False)


@router.get("/customer/requests")
def list_customer_requests(customer: User = Depends(require_customer), db: Session = Depends(get_db)):
    rows = (
        db.query(CustomerOrderRequest)
        .filter(CustomerOrderRequest.customer_user_id == customer.id)
        .order_by(CustomerOrderRequest.created_at.desc())
        .all()
    )
    return [_serialize_request(r, db, include_internal_costs=False) for r in rows]


@router.get("/customer/requests/{request_id}")
def get_customer_request_detail(
    request_id: int,
    customer: User = Depends(require_customer),
    db: Session = Depends(get_db),
):
    req = db.query(CustomerOrderRequest).filter(CustomerOrderRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Order request not found.")
    if req.customer_user_id != customer.id:
        raise HTTPException(status_code=403, detail="Access denied: you may only view your own requests.")
    return _serialize_request(req, db, include_internal_costs=False)


@router.post("/customer/quotations/{quotation_id}/respond")
def respond_to_quotation(
    quotation_id: int,
    payload: QuotationRespondRequest,
    customer: User = Depends(require_customer),
    db: Session = Depends(get_db),
):
    quotation = db.query(Quotation).filter(Quotation.id == quotation_id).first()
    if not quotation:
        raise HTTPException(status_code=404, detail="Quotation not found.")
    if quotation.customer_user_id != customer.id:
        raise HTTPException(status_code=403, detail="Access denied: you can only respond to your own quotations.")
    if quotation.status != "sent":
        raise HTTPException(status_code=400, detail=f"Quotation is already {quotation.status}.")

    req = db.query(CustomerOrderRequest).filter(CustomerOrderRequest.id == quotation.request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Linked order request not found.")

    now = datetime.now(timezone.utc)
    quotation.responded_at = now
    quotation.customer_response_note = (payload.note or "").strip() or None

    leaders = db.query(User).filter(User.group_id == quotation.group_id, User.role == "leader").all()

    if payload.decision == "decline":
        quotation.status = "declined"
        req.status = "declined"
        for ldr in leaders:
            create_notification(
                db,
                group_id=quotation.group_id,
                user_id=ldr.id,
                title=f"Quotation Declined: {quotation.quotation_code}",
                message=f"{req.customer_organization or req.customer_name} declined quotation {quotation.quotation_code} for {req.product_name}.",
                category="quotation",
                entity_type="customer_request",
                entity_id=req.id,
            )
        record_audit_log(
            db,
            group_id=quotation.group_id,
            user=customer,
            action="quotation_declined",
            entity_type="quotation",
            entity_id=quotation.id,
            new_state={"status": "declined"},
        )
        db.commit()
        return {"message": "Quotation declined.", "quotation": _serialize_quotation(quotation), "order_id": None}

    # Accept quotation -> creates confirmed Order entering SHG workflow
    quotation.status = "accepted"
    req.status = "order_confirmed"

    calc = calculate_pricing_breakdown(
        material_cost=quotation.material_cost_per_unit,
        labour_cost=quotation.labour_cost_per_unit,
        overhead_cost=quotation.overhead_cost_per_unit,
        additional_cost=0.0,
        quantity=quotation.quantity,
        markup_percentage=quotation.markup_percentage,
        custom_selling_price=quotation.unit_price,
    )

    product = db.query(Product).filter(Product.id == req.product_id).first() if req.product_id else None
    req_skills = ["Stitching", "Finishing", "Packing"]
    if product and product.required_skills_json:
        try:
            req_skills = json.loads(product.required_skills_json)
        except Exception:
            pass

    year = date.today().year
    next_num = db.query(Order).count() + 101
    order_code = f"ORD-{year}-{next_num:03d}"
    while db.query(Order).filter(Order.order_code == order_code).first():
        next_num += 1
        order_code = f"ORD-{year}-{next_num:03d}"

    buyer_display = req.customer_organization or req.customer_name
    order = Order(
        group_id=quotation.group_id,
        order_code=order_code,
        buyer_name=buyer_display,
        product_name=quotation.product_name,
        product_description=product.description if product else quotation.customization_summary,
        required_skills_json=json.dumps(req_skills),
        quantity=quotation.quantity,
        unit=quotation.unit,
        material_cost_per_unit=calc["material_cost_per_unit"],
        labour_cost_per_unit=calc["labour_cost_per_unit"],
        overhead_cost_per_unit=calc["overhead_cost_per_unit"],
        additional_cost_per_unit=calc["additional_cost_per_unit"],
        total_cost_per_unit=calc["total_cost_per_unit"],
        markup_percentage=calc["markup_percentage"],
        recommended_selling_price=calc["recommended_price_per_unit"],
        selling_price=calc["selling_price_per_unit"],
        expected_profit=calc["expected_total_profit"],
        payout_rate_per_unit=quotation.payout_rate_per_unit,
        payout_policy="accepted_units_only",
        delivery_deadline=quotation.estimated_delivery_date,
        status="approved",
        source_type="manual",
        source_language="en",
        quality_requirements=quotation.customization_summary or req.customization_requirements,
        notes=req.additional_instructions,
        customer_user_id=customer.id,
        customer_request_id=req.id,
        quotation_id=quotation.id,
        delivery_location=req.delivery_location,
        customer_status="order_confirmed",
        is_demo=False,
        created_by_id=quotation.created_by_id,
    )
    db.add(order)
    db.flush()

    req.order_id = order.id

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
            calculated_by_id=quotation.created_by_id,
        )
    )

    record_approval(
        db,
        group_id=quotation.group_id,
        entity_type="order",
        entity_id=order.id,
        approver=customer,
        status="approved",
        previous_status="quotation_sent",
        new_status="approved",
        comments=f"Customer accepted quotation {quotation.quotation_code}.",
    )

    predict_order_delivery_risk(db, order, persist=True)

    for ldr in leaders:
        create_notification(
            db,
            group_id=quotation.group_id,
            user_id=ldr.id,
            title=f"Quotation Accepted — Order Confirmed ({order.order_code})",
            message=(
                f"{buyer_display} accepted {quotation.quotation_code} for {order.quantity} {order.unit} of "
                f"{order.product_name}. Ready for work allocation."
            ),
            category="order_confirmed",
            entity_type="order",
            entity_id=order.id,
        )

    record_audit_log(
        db,
        group_id=quotation.group_id,
        user=customer,
        action="quotation_accepted_order_created",
        entity_type="order",
        entity_id=order.id,
        new_state={"order_code": order.order_code, "quotation_code": quotation.quotation_code, "total_price": quotation.total_price},
    )
    db.commit()
    return {
        "message": f"Quotation accepted and order {order.order_code} confirmed.",
        "quotation": _serialize_quotation(quotation),
        "order": _serialize_customer_order(order, db),
    }


# --- Customer Order Tracking (Strictly Scoped & Privacy-Isolated) ---
@router.get("/customer/orders")
def list_customer_orders(customer: User = Depends(require_customer), db: Session = Depends(get_db)):
    orders = (
        db.query(Order)
        .filter(Order.customer_user_id == customer.id)
        .order_by(Order.created_at.desc())
        .all()
    )
    return [_serialize_customer_order(o, db) for o in orders]


@router.get("/customer/orders/{order_id}")
def get_customer_order_detail(
    order_id: int,
    customer: User = Depends(require_customer),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    if order.customer_user_id != customer.id:
        raise HTTPException(status_code=403, detail="Access denied: you can only track your own orders.")
    return _serialize_customer_order(order, db)


# --- Leader Review of Customer Requests, Quotations & Dispatch ---
@router.get("/leader/customer-requests")
def list_leader_customer_requests(leader: User = Depends(require_leader), db: Session = Depends(get_db)):
    reqs = (
        db.query(CustomerOrderRequest)
        .filter(CustomerOrderRequest.group_id == leader.group_id)
        .order_by(CustomerOrderRequest.created_at.desc())
        .all()
    )
    members = db.query(Member).filter(Member.group_id == leader.group_id, Member.active_status.is_(True)).all()
    total_capacity = sum(m.available_capacity for m in members)
    assigned_active = sum(get_member_active_workload(db, m.id) for m in members)
    remaining_capacity = max(total_capacity - assigned_active, 0)

    items = []
    for req in reqs:
        serialized = _serialize_request(req, db, include_internal_costs=True)
        product = db.query(Product).filter(Product.id == req.product_id).first() if req.product_id else None
        if product:
            serialized["product_cost_estimates"] = {
                "material_cost": product.material_cost_estimate,
                "labour_cost": product.labour_cost_estimate,
                "overhead_cost": product.overhead_cost_estimate,
                "indicative_price": product.indicative_price,
                "recommended_payout_rate": product.recommended_payout_rate,
                "lead_time_days": product.lead_time_days,
            }
        else:
            serialized["product_cost_estimates"] = None
        items.append(serialized)

    return {
        "capacity_overview": {
            "active_members": len(members),
            "total_capacity": total_capacity,
            "active_assigned": assigned_active,
            "remaining_capacity": remaining_capacity,
        },
        "items": items,
    }


@router.post("/leader/customer-requests/{request_id}/quotation", status_code=status.HTTP_201_CREATED)
def generate_quotation_for_request(
    request_id: int,
    payload: QuotationCreate,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    req = (
        db.query(CustomerOrderRequest)
        .filter(CustomerOrderRequest.id == request_id, CustomerOrderRequest.group_id == leader.group_id)
        .first()
    )
    if not req:
        raise HTTPException(status_code=404, detail="Customer order request not found.")
    if req.status in ("order_confirmed", "cancelled"):
        raise HTTPException(status_code=400, detail=f"Cannot issue a quotation for a request in '{req.status}' state.")

    calc = calculate_pricing_breakdown(
        material_cost=payload.material_cost_per_unit,
        labour_cost=payload.labour_cost_per_unit,
        overhead_cost=payload.overhead_cost_per_unit,
        additional_cost=0.0,
        quantity=req.quantity,
        markup_percentage=payload.markup_percentage,
        custom_selling_price=payload.custom_unit_price,
    )

    # Supersede any prior sent quotations
    prior_quotes = db.query(Quotation).filter(Quotation.request_id == req.id, Quotation.status == "sent").all()
    for pq in prior_quotes:
        pq.status = "superseded"

    year = date.today().year
    next_num = db.query(Quotation).count() + 101
    q_code = f"QTN-{year}-{next_num:03d}"
    while db.query(Quotation).filter(Quotation.quotation_code == q_code).first():
        next_num += 1
        q_code = f"QTN-{year}-{next_num:03d}"

    lead_days = max((payload.estimated_delivery_date - date.today()).days, 1)
    unit_price = calc["selling_price_per_unit"]
    total_price = round(unit_price * req.quantity, 2)

    quotation = Quotation(
        group_id=leader.group_id,
        quotation_code=q_code,
        request_id=req.id,
        customer_user_id=req.customer_user_id,
        product_name=req.product_name,
        quantity=req.quantity,
        unit=req.unit,
        unit_price=unit_price,
        total_price=total_price,
        customization_summary=(payload.customization_summary or req.customization_requirements or "").strip() or None,
        estimated_delivery_date=payload.estimated_delivery_date,
        lead_time_days=lead_days,
        advance_payment_pct=payload.advance_payment_pct,
        terms_and_conditions=payload.terms_and_conditions.strip(),
        leader_notes=(payload.leader_notes or "").strip() or None,
        material_cost_per_unit=calc["material_cost_per_unit"],
        labour_cost_per_unit=calc["labour_cost_per_unit"],
        overhead_cost_per_unit=calc["overhead_cost_per_unit"],
        markup_percentage=calc["markup_percentage"],
        payout_rate_per_unit=payload.payout_rate_per_unit,
        status="sent",
        created_by_id=leader.id,
        is_demo=False,
    )
    db.add(quotation)
    db.flush()

    req.status = "quotation_ready"

    create_notification(
        db,
        group_id=leader.group_id,
        user_id=req.customer_user_id,
        title=f"Quotation Ready: {quotation.quotation_code}",
        message=(
            f"Quote for {req.quantity} {req.unit} of {req.product_name}: ₹{unit_price:,.2f}/{req.unit} "
            f"(Total ₹{total_price:,.2f}). Review and confirm in your Customer Portal."
        ),
        category="quotation",
        entity_type="customer_request",
        entity_id=req.id,
    )

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="quotation_sent",
        entity_type="quotation",
        entity_id=quotation.id,
        new_state={
            "quotation_code": q_code,
            "request_code": req.request_code,
            "unit_price": unit_price,
            "total_price": total_price,
        },
    )
    db.commit()
    db.refresh(quotation)
    return _serialize_quotation(quotation, include_internal_costs=True)


@router.post("/orders/{order_id}/dispatch")
def update_order_dispatch_status(
    order_id: int,
    payload: OrderDispatchUpdateRequest,
    leader: User = Depends(require_leader),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id, Order.group_id == leader.group_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    prev = {"customer_status": order.customer_status, "status": order.status}
    now = datetime.now(timezone.utc)

    order.customer_status = payload.customer_status
    if payload.dispatch_carrier is not None:
        order.dispatch_carrier = payload.dispatch_carrier.strip() or None
    if payload.dispatch_tracking_ref is not None:
        order.dispatch_tracking_ref = payload.dispatch_tracking_ref.strip() or None
    if payload.dispatch_notes is not None:
        order.dispatch_notes = payload.dispatch_notes.strip() or None

    if payload.customer_status == "dispatched" and not order.dispatched_at:
        order.dispatched_at = now
        if order.status in ("approved", "in_production", "quality_check"):
            order.status = "completed"
    elif payload.customer_status in ("delivered", "completed"):
        if not order.dispatched_at:
            order.dispatched_at = now
        if not order.delivered_at:
            order.delivered_at = now
        order.status = "delivered"

    if order.customer_user_id:
        label = CUSTOMER_STATUS_LABELS.get(payload.customer_status, payload.customer_status)
        tracking_suffix = f" (Tracking: {order.dispatch_tracking_ref})" if order.dispatch_tracking_ref else ""
        create_notification(
            db,
            group_id=leader.group_id,
            user_id=order.customer_user_id,
            title=f"Order Update ({order.order_code}): {label}",
            message=f"Your order for {order.product_name} is now {label}{tracking_suffix}.",
            category="dispatch",
            entity_type="order",
            entity_id=order.id,
        )

    record_audit_log(
        db,
        group_id=leader.group_id,
        user=leader,
        action="order_dispatch_updated",
        entity_type="order",
        entity_id=order.id,
        previous_state=prev,
        new_state={
            "customer_status": order.customer_status,
            "carrier": order.dispatch_carrier,
            "tracking_ref": order.dispatch_tracking_ref,
        },
    )
    db.commit()
    return {
        "order_id": order.id,
        "order_code": order.order_code,
        "status": order.status,
        "customer_status": order.customer_status,
        "customer_status_label": CUSTOMER_STATUS_LABELS.get(order.customer_status, order.customer_status),
        "dispatch_carrier": order.dispatch_carrier,
        "dispatch_tracking_ref": order.dispatch_tracking_ref,
        "dispatched_at": order.dispatched_at.isoformat() if order.dispatched_at else None,
        "delivered_at": order.delivered_at.isoformat() if order.delivered_at else None,
        "dispatch_notes": order.dispatch_notes,
    }
