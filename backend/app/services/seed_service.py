"""
Active Group Workspace Seeder for SahayakSHG.

Creates an internally consistent SHG group ("Sakhi Women's Self-Help Group")
isolated via `is_demo=True` from user-registered groups:
- Group: Sakhi Women's Self-Help Group (Hyderabad, Telangana, India)
- Leader: Kavitha Rao (kavitha@sakhishg.org)
- 6 SHG Members (Anjali Devi, Lakshmi N., Meena Kumari, Rani Bai, Fatima Begum, Sunita Sharma)
- Primary Order (ORD-2026-101):
  * Buyer: Hyderabad Handcrafts Collective
  * Product: Handmade Cotton Bags
  * Quantity: 600 bags
  * Deadline: 20 days from creation date
  * Assigned: 600 (110 + 100 + 110 + 100 + 90 + 90)
  * Completed: 525 (75 pending)
  * Inspected: 525 -> Accepted: 500 | Rejected / Rework: 25
  * Payout rate: ₹25 per accepted bag
  * Total Group Payout: ₹12,500
"""
import json
from datetime import date, timedelta
from sqlalchemy.orm import Session

from backend.app.core.security import hash_password
from backend.app.ml.risk_predictor import predict_order_delivery_risk
from backend.app.models.entities import (
    Allocation,
    Approval,
    AuditLog,
    CustomerOrderRequest,
    Earning,
    Member,
    MemberSkill,
    Notification,
    Order,
    OrderPricingHistory,
    Payout,
    Product,
    ProductionUpdate,
    QualityInspection,
    Quotation,
    ReconciliationRecord,
    RiskPrediction,
    SHGGroup,
    Skill,
    User,
)
from backend.app.services.audit_service import create_notification, record_approval, record_audit_log
from backend.app.services.earnings_service import recalculate_member_order_earning
from backend.app.services.pricing_service import calculate_pricing_breakdown


DEFAULT_SKILLS = [
    ("Sewing", "Machine and hand sewing operations"),
    ("Stitching", "Heavy-duty bag and garment stitching"),
    ("Finishing", "Handle attachment, trimming, and final garment finishing"),
    ("Packing", "Sorting, folding, labeling, and bulk packing"),
    ("Quality Checking", "Defect checking and unit verification"),
    ("Embroidery", "Decorative hand and machine embroidery"),
    ("Handicrafts", "Artisanal bamboo, jute, and craft fabrication"),
    ("Food Processing", "Hygienic spice, pickle, and papad packaging"),
]

DEMO_GROUP_NAME = "Sakhi Women's Self-Help Group"
DEMO_LEADER_NAME = "Kavitha Rao"
DEMO_LEADER_EMAIL = "kavitha@sakhishg.org"
DEMO_CUSTOMER_NAME = "Priya Nair"
DEMO_CUSTOMER_ORG = "Hyderabad Handcrafts Collective"
DEMO_CUSTOMER_EMAIL = "buyer@handcraftscollective.org"
DEMO_DEFAULT_PASS = "SahayakDemo@2026"
DEMO_LABEL = "Sakhi Women's Self-Help Group"

DEMO_PRODUCT_SPECS = [
    {
        "code": "PRD-101",
        "name": "Handmade Cotton Tote Bags",
        "category": "Bags & Totes",
        "description": "Heavyweight natural cotton tote bags with double-stitched box gusset, reinforced shoulder handles, and clean overlocked seams ideal for retail and corporate gifting.",
        "image_key": "cotton_tote_bags",
        "indicative_price": 190.0,
        "unit": "bags",
        "moq": 50,
        "lead_time_days": 14,
        "material": 95.0,
        "labour": 45.0,
        "overhead": 15.0,
        "payout": 25.0,
        "customizations": ["Screen-printed Organization Logo", "Natural Unbleached Finish", "Reinforced Long Handles", "Inner Utility Pocket"],
        "skills": ["Stitching", "Finishing", "Packing"],
        "availability": "available",
    },
    {
        "code": "PRD-102",
        "name": "Block-Printed Cotton Cushion Covers",
        "category": "Home & Living",
        "description": "Hand-stitched 16x16 inch organic cotton cushion covers featuring traditional botanical block prints, neat piping, and concealed zip closure.",
        "image_key": "embroidered_cushions",
        "indicative_price": 260.0,
        "unit": "pieces",
        "moq": 40,
        "lead_time_days": 16,
        "material": 125.0,
        "labour": 65.0,
        "overhead": 20.0,
        "payout": 35.0,
        "customizations": ["Indigo Botanical Motif", "Terracotta Border Print", "Concealed Brass Zipper", "Gift Set of 4 Packaging"],
        "skills": ["Embroidery", "Stitching", "Finishing"],
        "availability": "available",
    },
    {
        "code": "PRD-103",
        "name": "Jute Drawstring Gift Pouches",
        "category": "Gift & Packaging",
        "description": "Eco-friendly woven jute drawstring pouches finished with braided cotton cords and reinforced top hems for events, spices, and boutique hampers.",
        "image_key": "jute_pouches",
        "indicative_price": 135.0,
        "unit": "pouches",
        "moq": 100,
        "lead_time_days": 10,
        "material": 65.0,
        "labour": 35.0,
        "overhead": 10.0,
        "payout": 20.0,
        "customizations": ["Custom Brand Hang-Tag", "Braided Cotton Drawstring", "Custom Size (Small / Medium / Large)"],
        "skills": ["Embroidery", "Stitching", "Packing"],
        "availability": "available",
    },
    {
        "code": "PRD-104",
        "name": "Handwoven Cotton Craft Aprons",
        "category": "Apparel & Kitchen",
        "description": "Breathable handwoven cotton aprons with deep double-stitched front pockets, adjustable neck strap, and durable waist ties for schools, cafes, and workshops.",
        "image_key": "cotton_aprons",
        "indicative_price": 230.0,
        "unit": "pieces",
        "moq": 40,
        "lead_time_days": 18,
        "material": 115.0,
        "labour": 60.0,
        "overhead": 15.0,
        "payout": 30.0,
        "customizations": ["Double Utility Front Pocket", "Adjustable Neck Buckle", "Custom Institutional Embroidery"],
        "skills": ["Sewing", "Stitching", "Finishing"],
        "availability": "made_to_order",
    },
    {
        "code": "PRD-105",
        "name": "Hand-Loomed Cotton Table Runners",
        "category": "Home & Living",
        "description": "Artisanal cotton table runners woven in warm cream, sage, and deep teal accents with hand-knotted fringe tassels for hospitality and dining spaces.",
        "image_key": "table_runners",
        "indicative_price": 340.0,
        "unit": "pieces",
        "moq": 30,
        "lead_time_days": 20,
        "material": 165.0,
        "labour": 90.0,
        "overhead": 25.0,
        "payout": 45.0,
        "customizations": ["Hand-knotted Tassel Edge", "Sage & Teal Stripe Border", "Custom 72-inch Banquet Length"],
        "skills": ["Sewing", "Embroidery", "Finishing"],
        "availability": "available",
    },
    {
        "code": "PRD-106",
        "name": "Quilted Cotton Laptop Sleeves",
        "category": "Accessories",
        "description": "Padded hand-quilted cotton sleeves with soft inner lining, outer charger pocket, and wooden button loop closure crafted for conferences and corporate kits.",
        "image_key": "laptop_sleeves",
        "indicative_price": 390.0,
        "unit": "pieces",
        "moq": 25,
        "lead_time_days": 18,
        "material": 185.0,
        "labour": 100.0,
        "overhead": 30.0,
        "payout": 50.0,
        "customizations": ["14-inch or 16-inch Fit", "Outer Charger Pocket", "Coconut-Shell Button Closure"],
        "skills": ["Sewing", "Stitching", "Quality Checking"],
        "availability": "limited_capacity",
    },
]

DEMO_MEMBER_SPECS = [
    {
        "code": "MEM-101",
        "email": "anjali@sakhishg.org",
        "name": "Anjali Devi",
        "phone": "+91 90001 10101",
        "capacity": 150,
        "lang": "te",
        "skills": ["Stitching", "Finishing"],
        "hist_rate": 0.96,
        "delay_rate": 0.04,
        "cotton_assign": 110,
        "cotton_prod": 100,
        "cotton_accept": 100,
        "cotton_reject": 0,
        "rejection_reason": None,
        "payout_status": "paid",
    },
    {
        "code": "MEM-102",
        "email": "lakshmi@sakhishg.org",
        "name": "Lakshmi N.",
        "phone": "+91 90001 10102",
        "capacity": 120,
        "lang": "te",
        "skills": ["Stitching", "Packing"],
        "hist_rate": 0.94,
        "delay_rate": 0.05,
        "cotton_assign": 100,
        "cotton_prod": 90,
        "cotton_accept": 90,
        "cotton_reject": 0,
        "rejection_reason": None,
        "payout_status": "paid",
    },
    {
        "code": "MEM-103",
        "email": "meena@sakhishg.org",
        "name": "Meena Kumari",
        "phone": "+91 90001 10103",
        "capacity": 140,
        "lang": "hi",
        "skills": ["Sewing", "Quality Checking"],
        "hist_rate": 0.95,
        "delay_rate": 0.06,
        "cotton_assign": 110,
        "cotton_prod": 95,
        "cotton_accept": 95,
        "cotton_reject": 0,
        "rejection_reason": None,
        "payout_status": "approved",
    },
    {
        "code": "MEM-104",
        "email": "rani@sakhishg.org",
        "name": "Rani Bai",
        "phone": "+91 90001 10104",
        "capacity": 130,
        "lang": "kn",
        "skills": ["Embroidery", "Stitching"],
        "hist_rate": 0.92,
        "delay_rate": 0.07,
        "cotton_assign": 100,
        "cotton_prod": 85,
        "cotton_accept": 85,
        "cotton_reject": 0,
        "rejection_reason": None,
        "payout_status": "approved",
    },
    {
        "code": "MEM-105",
        "email": "fatima@sakhishg.org",
        "name": "Fatima Begum",
        "phone": "+91 90001 10105",
        "capacity": 110,
        "lang": "te",
        "skills": ["Finishing", "Packing"],
        "hist_rate": 0.90,
        "delay_rate": 0.08,
        "cotton_assign": 90,
        "cotton_prod": 80,
        "cotton_accept": 75,
        "cotton_reject": 5,
        "rejection_reason": "Loose handle stitching on 5 bags (marked for rework)",
        "payout_status": "pending",
    },
    {
        "code": "MEM-106",
        "email": "sunita@sakhishg.org",
        "name": "Sunita Sharma",
        "phone": "+91 90001 10106",
        "capacity": 100,
        "lang": "hi",
        "skills": ["Stitching", "Finishing"],
        "hist_rate": 0.85,
        "delay_rate": 0.12,
        "cotton_assign": 90,
        "cotton_prod": 75,
        "cotton_accept": 55,
        "cotton_reject": 20,
        "rejection_reason": "Uneven side seam & finishing trim on 20 bags (marked for rework)",
        "payout_status": "pending",
    },
]


def ensure_default_skills(db: Session, group_id: int) -> dict[str, Skill]:
    existing = {s.name.lower(): s for s in db.query(Skill).filter(Skill.group_id == group_id).all()}
    for name, desc in DEFAULT_SKILLS:
        if name.lower() not in existing:
            sk = Skill(group_id=group_id, name=name, description=desc)
            db.add(sk)
            db.flush()
            existing[name.lower()] = sk
    return existing


def get_demo_group(db: Session) -> SHGGroup | None:
    return db.query(SHGGroup).filter(SHGGroup.is_demo.is_(True)).first()


def get_demo_leader(db: Session) -> User | None:
    return db.query(User).filter(User.is_demo.is_(True), User.role == "leader").first()


def ensure_catalog_and_customer_seed(db: Session, grp: SHGGroup, leader_user: User | None = None) -> dict:
    today = date.today()
    if leader_user is None:
        leader_user = db.query(User).filter(User.group_id == grp.id, User.role == "leader").first()

    # 1. Ensure 6 SHG products exist
    existing_products = db.query(Product).filter(Product.group_id == grp.id).count()
    products_map: dict[str, Product] = {}
    if existing_products == 0:
        for spec in DEMO_PRODUCT_SPECS:
            prod = Product(
                group_id=grp.id,
                product_code=spec["code"],
                name=spec["name"],
                category=spec["category"],
                description=spec["description"],
                image_key=spec["image_key"],
                indicative_price=spec["indicative_price"],
                unit=spec["unit"],
                minimum_order_quantity=spec["moq"],
                lead_time_days=spec["lead_time_days"],
                material_cost_estimate=spec["material"],
                labour_cost_estimate=spec["labour"],
                overhead_cost_estimate=spec["overhead"],
                recommended_payout_rate=spec["payout"],
                customization_options_json=json.dumps(spec["customizations"]),
                required_skills_json=json.dumps(spec["skills"]),
                availability_status=spec["availability"],
                is_active=True,
                is_demo=True,
            )
            db.add(prod)
            db.flush()
            products_map[spec["code"]] = prod
    else:
        for p in db.query(Product).filter(Product.group_id == grp.id).all():
            products_map[p.product_code] = p

    # 2. Ensure seeded Customer / Buyer user exists
    customer_user = db.query(User).filter(User.email == DEMO_CUSTOMER_EMAIL).first()
    if not customer_user:
        customer_user = User(
            group_id=grp.id,
            email=DEMO_CUSTOMER_EMAIL,
            phone="+91 98490 55210",
            full_name=DEMO_CUSTOMER_NAME,
            organization_name=DEMO_CUSTOMER_ORG,
            password_hash=hash_password(DEMO_DEFAULT_PASS),
            role="customer",
            preferred_language="en",
            is_active=True,
            is_demo=True,
        )
        db.add(customer_user)
        db.flush()

    # 3. Link ORD-2026-101 to customer & create historical request + accepted quotation if missing
    order1 = db.query(Order).filter(Order.group_id == grp.id, Order.order_code == "ORD-2026-101").first()
    req1 = db.query(CustomerOrderRequest).filter(CustomerOrderRequest.request_code == "REQ-2026-101").first()
    if order1 and not req1:
        prod_bags = products_map.get("PRD-101")
        req1 = CustomerOrderRequest(
            group_id=grp.id,
            request_code="REQ-2026-101",
            customer_user_id=customer_user.id,
            product_id=prod_bags.id if prod_bags else None,
            product_name=order1.product_name,
            unit=order1.unit,
            quantity=order1.quantity,
            customization_requirements="Natural unbleached cotton with reinforced handles and clean overlocked seams.",
            delivery_location="Banjara Hills, Hyderabad, Telangana",
            preferred_delivery_date=order1.delivery_deadline,
            customer_name=DEMO_CUSTOMER_NAME,
            customer_organization=DEMO_CUSTOMER_ORG,
            customer_phone="+91 98490 55210",
            customer_email=DEMO_CUSTOMER_EMAIL,
            additional_instructions="Bulk institutional order for regional craft fair.",
            status="order_confirmed",
            order_id=order1.id,
            is_demo=True,
        )
        db.add(req1)
        db.flush()

        q1 = Quotation(
            group_id=grp.id,
            quotation_code="QTN-2026-101",
            request_id=req1.id,
            customer_user_id=customer_user.id,
            product_name=order1.product_name,
            quantity=order1.quantity,
            unit=order1.unit,
            unit_price=order1.selling_price,
            total_price=round(order1.selling_price * order1.quantity, 2),
            customization_summary="Reinforced handle stitching, screen-ready cotton canvas, quality checked.",
            estimated_delivery_date=order1.delivery_deadline,
            lead_time_days=20,
            advance_payment_pct=25.0,
            terms_and_conditions="25% advance upon confirmation; balance on quality-checked dispatch.",
            leader_notes="Assigned across experienced stitching and finishing members.",
            material_cost_per_unit=order1.material_cost_per_unit,
            labour_cost_per_unit=order1.labour_cost_per_unit,
            overhead_cost_per_unit=order1.overhead_cost_per_unit,
            markup_percentage=order1.markup_percentage,
            payout_rate_per_unit=order1.payout_rate_per_unit,
            status="accepted",
            created_by_id=leader_user.id if leader_user else None,
            is_demo=True,
        )
        db.add(q1)
        db.flush()

        order1.customer_user_id = customer_user.id
        order1.customer_request_id = req1.id
        order1.quotation_id = q1.id
        order1.delivery_location = req1.delivery_location
        if not order1.customer_status:
            order1.customer_status = "production_in_progress"

    # 4. Ensure an active open bulk request exists for the leader to quote
    req2 = db.query(CustomerOrderRequest).filter(CustomerOrderRequest.request_code == "REQ-2026-102").first()
    if not req2:
        prod_cushion = products_map.get("PRD-102")
        req2 = CustomerOrderRequest(
            group_id=grp.id,
            request_code="REQ-2026-102",
            customer_user_id=customer_user.id,
            product_id=prod_cushion.id if prod_cushion else None,
            product_name=prod_cushion.name if prod_cushion else "Block-Printed Cotton Cushion Covers",
            unit=prod_cushion.unit if prod_cushion else "pieces",
            quantity=80,
            customization_requirements="Indigo Botanical Motif with Concealed Brass Zipper",
            delivery_location="Jubilee Hills, Hyderabad, Telangana",
            preferred_delivery_date=today + timedelta(days=21),
            customer_name=DEMO_CUSTOMER_NAME,
            customer_organization=DEMO_CUSTOMER_ORG,
            customer_phone="+91 98490 55210",
            customer_email=DEMO_CUSTOMER_EMAIL,
            additional_instructions="Please bundle in sets of 4 for boutique display.",
            status="request_submitted",
            is_demo=True,
        )
        db.add(req2)
        db.flush()
        if leader_user:
            create_notification(
                db,
                group_id=grp.id,
                user_id=leader_user.id,
                title="New Bulk Order Request: REQ-2026-102",
                message=f"{DEMO_CUSTOMER_ORG} requested 80 pieces of Block-Printed Cotton Cushion Covers.",
                category="order_request",
                entity_type="customer_request",
                entity_id=req2.id,
            )

    db.commit()
    return {"products_seeded": len(products_map), "customer_email": DEMO_CUSTOMER_EMAIL}


def seed_demo_dataset(db: Session) -> dict:
    existing_demo = get_demo_group(db)
    if existing_demo:
        demo_order = (
            db.query(Order)
            .filter(Order.group_id == existing_demo.id, Order.order_code == "ORD-2026-101")
            .first()
        )
        return {
            "seeded": False,
            "message": "Sakhi Women's Self-Help Group workspace is already active.",
            "group_name": existing_demo.name,
            "leader_email": DEMO_LEADER_EMAIL,
            "demo_order_id": demo_order.id if demo_order else None,
        }

    today = date.today()

    group = SHGGroup(
        name=DEMO_GROUP_NAME,
        registration_no="TS-SHG-2026-041",
        village_or_city="Hyderabad",
        district="Hyderabad",
        state="Telangana",
        default_payout_rate=25.0,
        default_markup_pct=20.0,
        default_currency="INR",
        is_demo=True,
    )
    db.add(group)
    db.flush()

    skills_map = ensure_default_skills(db, group.id)

    leader_user = User(
        group_id=group.id,
        email=DEMO_LEADER_EMAIL,
        phone="+91 90001 10000",
        full_name=DEMO_LEADER_NAME,
        password_hash=hash_password(DEMO_DEFAULT_PASS),
        role="leader",
        preferred_language="en",
        is_active=True,
        is_demo=True,
    )
    db.add(leader_user)
    db.flush()

    members: list[tuple[Member, User, dict]] = []
    for idx, spec in enumerate(DEMO_MEMBER_SPECS, start=1):
        u = User(
            group_id=group.id,
            email=spec["email"],
            phone=spec["phone"],
            full_name=spec["name"],
            password_hash=hash_password(DEMO_DEFAULT_PASS),
            role="member",
            preferred_language=spec["lang"],
            is_active=True,
            is_demo=True,
        )
        db.add(u)
        db.flush()

        m = Member(
            group_id=group.id,
            user_id=u.id,
            member_code=spec["code"],
            full_name=spec["name"],
            phone=spec["phone"],
            available_capacity=spec["capacity"],
            is_available=True,
            active_status=True,
            preferred_language=spec["lang"],
            historical_completion_rate=spec["hist_rate"],
            past_delay_rate=spec["delay_rate"],
            joined_date=today - timedelta(days=200 - idx * 20),
            is_demo=True,
        )
        db.add(m)
        db.flush()

        for sname in spec["skills"]:
            sk = skills_map[sname.lower()]
            db.add(MemberSkill(member_id=m.id, skill_id=sk.id, proficiency_level=4))

        members.append((m, u, spec))

    # --- Order 1: Canonical 600 Handmade Cotton Bags Order (500 accepted @ ₹25 = ₹12,500) ---
    pricing1 = calculate_pricing_breakdown(
        material_cost=95.0,
        labour_cost=45.0,
        overhead_cost=15.0,
        additional_cost=5.0,
        quantity=600,
        markup_percentage=20.0,
    )
    order1 = Order(
        group_id=group.id,
        order_code="ORD-2026-101",
        buyer_name="Hyderabad Handcrafts Collective",
        product_name="Handmade Cotton Bags",
        product_description="Reusable handmade cotton tote bags with reinforced handle attachment and clean edge finishing.",
        required_skills_json=json.dumps(["Sewing", "Stitching", "Finishing", "Packing", "Quality Checking"]),
        quantity=600,
        unit="bags",
        material_cost_per_unit=95.0,
        labour_cost_per_unit=45.0,
        overhead_cost_per_unit=15.0,
        additional_cost_per_unit=5.0,
        total_cost_per_unit=pricing1["total_cost_per_unit"],
        markup_percentage=20.0,
        recommended_selling_price=pricing1["recommended_price_per_unit"],
        selling_price=pricing1["selling_price_per_unit"],
        expected_profit=pricing1["expected_total_profit"],
        payout_rate_per_unit=25.0,
        payout_policy="accepted_units_only",
        delivery_deadline=today + timedelta(days=20),
        status="in_production",
        source_type="voice",
        source_transcript="Hyderabad Handcrafts Collective needs 600 handmade cotton bags within 20 days at 25 rupees payout per accepted bag.",
        source_language="en",
        quality_requirements="Finished stitching, handle attachment, clean finishing and inspection.",
        notes="Bulk institutional order assigned across 6 group members.",
        is_demo=True,
        created_by_id=leader_user.id,
    )
    db.add(order1)
    db.flush()

    db.add(
        OrderPricingHistory(
            order_id=order1.id,
            material_cost=95.0,
            labour_cost=45.0,
            overhead_cost=15.0,
            additional_cost=5.0,
            markup_percentage=20.0,
            total_cost_per_unit=pricing1["total_cost_per_unit"],
            recommended_price_per_unit=pricing1["recommended_price_per_unit"],
            selling_price_per_unit=pricing1["selling_price_per_unit"],
            total_order_cost=pricing1["total_order_cost"],
            expected_total_profit=pricing1["expected_total_profit"],
            profit_margin_pct=pricing1["profit_margin_pct"],
            break_even_price=pricing1["break_even_price_per_unit"],
            calculated_by_id=leader_user.id,
        )
    )
    record_approval(
        db,
        group_id=group.id,
        entity_type="order",
        entity_id=order1.id,
        approver=leader_user,
        status="approved",
        previous_status="awaiting_confirmation",
        new_status="approved",
        comments="Order confirmed and approved for Sakhi Women's Self-Help Group.",
    )

    payout_counter = 1
    for m, u, spec in members:
        alloc = Allocation(
            order_id=order1.id,
            member_id=m.id,
            recommended_quantity=spec["cotton_assign"],
            assigned_quantity=spec["cotton_assign"],
            capacity_override=False,
            score=92.0,
            reasoning=f"{m.full_name} assigned {spec['cotton_assign']} bags matching {', '.join(spec['skills'])} skills within {spec['capacity']}-bag capacity.",
            target_deadline=order1.delivery_deadline,
            required_skills_json=json.dumps(spec["skills"]),
            notes="Complete stitching and clean handle finishing before final quality check.",
            status="approved",
            approved_by_id=leader_user.id,
        )
        db.add(alloc)
        db.flush()

        db.add(
            ProductionUpdate(
                order_id=order1.id,
                allocation_id=alloc.id,
                member_id=m.id,
                units_completed=spec["cotton_prod"],
                report_date=today - timedelta(days=2),
                status="reviewed",
                notes="Completed cotton bag batch and submitted for quality inspection.",
                reviewed_by_id=leader_user.id,
            )
        )
        db.add(
            QualityInspection(
                order_id=order1.id,
                allocation_id=alloc.id,
                member_id=m.id,
                submitted_quantity=spec["cotton_prod"],
                accepted_quantity=spec["cotton_accept"],
                rejected_quantity=spec["cotton_reject"],
                rejection_reason=spec["rejection_reason"],
                inspection_date=today - timedelta(days=1),
                inspector_id=leader_user.id,
                approval_status="approved",
                notes="Checked stitching, handle attachment, and clean finishing.",
            )
        )
        db.flush()
        earning = recalculate_member_order_earning(db, order1, m.id)

        p_status = spec["payout_status"]
        if p_status in ("paid", "approved"):
            p = Payout(
                group_id=group.id,
                payout_code=f"PAY-2026-{payout_counter:03d}",
                order_id=order1.id,
                member_id=m.id,
                earning_id=earning.id,
                accepted_units_snapshot=earning.accepted_units,
                rate_snapshot=earning.rate_per_unit,
                amount=earning.total_earnings,
                status=p_status,
                payout_reference=f"CASH-REG-{payout_counter:03d}" if p_status == "paid" else None,
                payment_method_note="Group Cash Register Entry" if p_status == "paid" else None,
                approved_by_id=leader_user.id,
                notes="Verified accepted-unit member payout.",
            )
            db.add(p)
            earning.payment_status = p_status
        payout_counter += 1

        create_notification(
            db,
            group_id=group.id,
            user_id=u.id,
            title="Work Target Assigned: Handmade Cotton Bags (ORD-2026-101)",
            message=f"You have been assigned {spec['cotton_assign']} bags at ₹25 per accepted bag.",
            category="allocation",
            entity_type="order",
            entity_id=order1.id,
        )

    # --- Order 2: Approved Order Open for Work Allocation ---
    pricing2 = calculate_pricing_breakdown(
        material_cost=65.0,
        labour_cost=35.0,
        overhead_cost=10.0,
        additional_cost=5.0,
        quantity=120,
        markup_percentage=25.0,
    )
    order2 = Order(
        group_id=group.id,
        order_code="ORD-2026-102",
        buyer_name="Deccan Organic Foods",
        product_name="Jute Gift Pouches",
        product_description="Drawstring natural jute gift pouches ready for member target assignment.",
        required_skills_json=json.dumps(["Embroidery", "Stitching", "Packing"]),
        quantity=120,
        unit="pouches",
        material_cost_per_unit=65.0,
        labour_cost_per_unit=35.0,
        overhead_cost_per_unit=10.0,
        additional_cost_per_unit=5.0,
        total_cost_per_unit=pricing2["total_cost_per_unit"],
        markup_percentage=25.0,
        recommended_selling_price=pricing2["recommended_price_per_unit"],
        selling_price=pricing2["selling_price_per_unit"],
        expected_profit=pricing2["expected_total_profit"],
        payout_rate_per_unit=20.0,
        payout_policy="accepted_units_only",
        delivery_deadline=today + timedelta(days=5),
        status="approved",
        source_type="manual",
        source_language="en",
        quality_requirements="Uniform drawstring length and neat embroidery finish.",
        notes="Approved order open for member target assignments.",
        is_demo=True,
        created_by_id=leader_user.id,
    )
    db.add(order2)
    db.flush()

    # --- Order 3: Order Awaiting Leader Confirmation ---
    pricing3 = calculate_pricing_breakdown(
        material_cost=115.0,
        labour_cost=60.0,
        overhead_cost=15.0,
        additional_cost=0.0,
        quantity=240,
        markup_percentage=20.0,
    )
    order3 = Order(
        group_id=group.id,
        order_code="ORD-2026-103",
        buyer_name="Telangana School Cluster",
        product_name="Cotton Craft Aprons",
        product_description="Durable cotton aprons with front utility pockets.",
        required_skills_json=json.dumps(["Sewing", "Stitching", "Finishing"]),
        quantity=240,
        unit="pieces",
        material_cost_per_unit=115.0,
        labour_cost_per_unit=60.0,
        overhead_cost_per_unit=15.0,
        additional_cost_per_unit=0.0,
        total_cost_per_unit=pricing3["total_cost_per_unit"],
        markup_percentage=20.0,
        recommended_selling_price=pricing3["recommended_price_per_unit"],
        selling_price=pricing3["selling_price_per_unit"],
        expected_profit=pricing3["expected_total_profit"],
        payout_rate_per_unit=30.0,
        payout_policy="accepted_units_only",
        delivery_deadline=today + timedelta(days=25),
        status="awaiting_confirmation",
        source_type="manual",
        source_language="en",
        quality_requirements="Double-stitched pocket corners and clean hemming.",
        notes="Awaiting leader confirmation before work allocation.",
        is_demo=True,
        created_by_id=leader_user.id,
    )
    db.add(order3)
    db.flush()

    # Run delivery risk predictions on active orders
    predict_order_delivery_risk(db, order1, persist=True)
    predict_order_delivery_risk(db, order2, persist=True)
    predict_order_delivery_risk(db, order3, persist=True)

    create_notification(
        db,
        group_id=group.id,
        user_id=leader_user.id,
        title="Deadline Alert: Jute Gift Pouches (ORD-2026-102)",
        message="Order ORD-2026-102 (120 pouches) is due in 5 days and needs member target assignments.",
        category="risk_alert",
        entity_type="order",
        entity_id=order2.id,
    )
    create_notification(
        db,
        group_id=group.id,
        user_id=leader_user.id,
        title="Pending Payout Approvals (ORD-2026-101)",
        message="Fatima Begum (₹1,875) and Sunita Sharma (₹1,375) await payout approval on Handmade Cotton Bags.",
        category="payout",
        entity_type="order",
        entity_id=order1.id,
    )

    record_audit_log(
        db,
        group_id=group.id,
        user=leader_user,
        action="group_workspace_initialized",
        entity_type="shg_group",
        entity_id=group.id,
        new_state={
            "group_name": group.name,
            "members": len(members),
            "orders": 3,
        },
    )

    db.commit()
    ensure_catalog_and_customer_seed(db, group, leader_user)
    return {
        "seeded": True,
        "group_name": group.name,
        "leader_name": DEMO_LEADER_NAME,
        "leader_email": DEMO_LEADER_EMAIL,
        "member_emails": [s["email"] for s in DEMO_MEMBER_SPECS],
        "customer_email": DEMO_CUSTOMER_EMAIL,
        "orders_created": 3,
        "demo_order_id": order1.id,
    }


def reset_demo_dataset(db: Session) -> dict:
    """
    Deletes ONLY the isolated fictional demo group (is_demo=True) and all of its
    dependent records, then re-seeds Sakhi Women's Self-Help Group cleanly.
    Real user groups and non-demo records are NEVER touched.
    """
    demo_groups = db.query(SHGGroup).filter(SHGGroup.is_demo.is_(True)).all()
    for grp in demo_groups:
        order_ids = [r[0] for r in db.query(Order.id).filter(Order.group_id == grp.id).all()]
        member_ids = [r[0] for r in db.query(Member.id).filter(Member.group_id == grp.id).all()]

        db.query(Approval).filter(Approval.group_id == grp.id).delete(synchronize_session=False)
        db.query(AuditLog).filter(AuditLog.group_id == grp.id).delete(synchronize_session=False)
        db.query(Notification).filter(Notification.group_id == grp.id).delete(synchronize_session=False)
        db.query(Quotation).filter(Quotation.group_id == grp.id).delete(synchronize_session=False)
        db.query(CustomerOrderRequest).filter(CustomerOrderRequest.group_id == grp.id).delete(synchronize_session=False)
        db.query(Product).filter(Product.group_id == grp.id).delete(synchronize_session=False)
        db.query(ReconciliationRecord).filter(ReconciliationRecord.group_id == grp.id).delete(synchronize_session=False)
        db.query(Payout).filter(Payout.group_id == grp.id).delete(synchronize_session=False)
        db.query(Earning).filter(Earning.group_id == grp.id).delete(synchronize_session=False)

        if order_ids:
            db.query(QualityInspection).filter(QualityInspection.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(ProductionUpdate).filter(ProductionUpdate.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(Allocation).filter(Allocation.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(RiskPrediction).filter(RiskPrediction.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(OrderPricingHistory).filter(OrderPricingHistory.order_id.in_(order_ids)).delete(synchronize_session=False)
            db.query(Order).filter(Order.id.in_(order_ids)).delete(synchronize_session=False)

        if member_ids:
            db.query(MemberSkill).filter(MemberSkill.member_id.in_(member_ids)).delete(synchronize_session=False)
            db.query(Member).filter(Member.id.in_(member_ids)).delete(synchronize_session=False)

        db.query(Skill).filter(Skill.group_id == grp.id).delete(synchronize_session=False)
        db.query(User).filter(User.group_id == grp.id).delete(synchronize_session=False)
        db.delete(grp)

    db.commit()
    db.expire_all()
    result = seed_demo_dataset(db)
    result["reset"] = True
    return result


def get_public_demo_preview(db: Session) -> dict:
    """
    Returns non-sensitive preview data for the Product Introduction Homepage.
    Reads from the isolated demo group in DB if present; otherwise returns
    the canonical fictional demo specification without exposing any credentials.
    """
    demo_group = get_demo_group(db)
    if demo_group:
        order = (
            db.query(Order)
            .filter(Order.group_id == demo_group.id, Order.order_code == "ORD-2026-101")
            .first()
        )
        members = (
            db.query(Member)
            .filter(Member.group_id == demo_group.id)
            .order_by(Member.id.asc())
            .all()
        )
        if order and members:
            member_cards = []
            for m in members:
                skills = [link.skill.name for link in m.skill_links if link.skill]
                alloc = (
                    db.query(Allocation)
                    .filter(Allocation.order_id == order.id, Allocation.member_id == m.id)
                    .first()
                )
                prod = sum(
                    r[0]
                    for r in db.query(ProductionUpdate.units_completed)
                    .filter(ProductionUpdate.order_id == order.id, ProductionUpdate.member_id == m.id)
                    .all()
                )
                qi_rows = (
                    db.query(QualityInspection.accepted_quantity, QualityInspection.rejected_quantity)
                    .filter(QualityInspection.order_id == order.id, QualityInspection.member_id == m.id)
                    .all()
                )
                acc = sum(r[0] for r in qi_rows)
                rej = sum(r[1] for r in qi_rows)
                earning = (
                    db.query(Earning)
                    .filter(Earning.order_id == order.id, Earning.member_id == m.id)
                    .first()
                )
                member_cards.append({
                    "member_code": m.member_code,
                    "full_name": m.full_name,
                    "skills": skills,
                    "capacity": m.available_capacity,
                    "language": m.preferred_language,
                    "assigned_units": alloc.assigned_quantity if alloc else 0,
                    "completed_units": prod,
                    "accepted_units": acc,
                    "rejected_units": rej,
                    "earnings": earning.total_earnings if earning else round(acc * order.payout_rate_per_unit, 2),
                })

            total_assigned = sum(c["assigned_units"] for c in member_cards)
            total_completed = sum(c["completed_units"] for c in member_cards)
            total_accepted = sum(c["accepted_units"] for c in member_cards)
            total_rejected = sum(c["rejected_units"] for c in member_cards)
            total_payout = round(sum(c["earnings"] for c in member_cards), 2)
            return {
                "label": DEMO_LABEL,
                "source": "database",
                "group": {
                    "name": demo_group.name,
                    "leader_name": DEMO_LEADER_NAME,
                    "location": "Hyderabad, Telangana, India",
                },
                "order": {
                    "order_code": order.order_code,
                    "buyer_name": order.buyer_name,
                    "product_name": order.product_name,
                    "quantity": order.quantity,
                    "unit": order.unit,
                    "payout_rate_per_unit": order.payout_rate_per_unit,
                    "quality_requirements": order.quality_requirements,
                    "total_assigned": total_assigned,
                    "total_completed": total_completed,
                    "pending_units": max(order.quantity - total_completed, 0),
                    "total_accepted": total_accepted,
                    "total_rejected": total_rejected,
                    "total_payout": total_payout,
                },
                "members": member_cards,
            }

    canonical_members = []
    for spec in DEMO_MEMBER_SPECS:
        canonical_members.append({
            "member_code": spec["code"],
            "full_name": spec["name"],
            "skills": spec["skills"],
            "capacity": spec["capacity"],
            "language": spec["lang"],
            "assigned_units": spec["cotton_assign"],
            "completed_units": spec["cotton_prod"],
            "accepted_units": spec["cotton_accept"],
            "rejected_units": spec["cotton_reject"],
            "earnings": spec["cotton_accept"] * 25,
        })

    return {
        "label": DEMO_LABEL,
        "source": "database",
        "group": {
            "name": DEMO_GROUP_NAME,
            "leader_name": DEMO_LEADER_NAME,
            "location": "Hyderabad, Telangana, India",
        },
        "order": {
            "order_code": "ORD-2026-101",
            "buyer_name": "Hyderabad Handcrafts Collective",
            "product_name": "Handmade Cotton Bags",
            "quantity": 600,
            "unit": "bags",
            "payout_rate_per_unit": 25,
            "quality_requirements": "Finished stitching, handle attachment, clean finishing and inspection.",
            "total_assigned": 600,
            "total_completed": 525,
            "pending_units": 75,
            "total_accepted": 500,
            "total_rejected": 25,
            "total_payout": 12500,
        },
        "members": canonical_members,
    }
