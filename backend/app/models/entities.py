from datetime import date, datetime, timezone
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from backend.app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class SHGGroup(Base):
    __tablename__ = "shg_groups"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(160), nullable=False)
    registration_no = Column(String(80), nullable=True)
    village_or_city = Column(String(120), nullable=True)
    district = Column(String(120), nullable=True)
    state = Column(String(120), nullable=True)
    default_payout_rate = Column(Float, nullable=False, default=25.0)
    default_markup_pct = Column(Float, nullable=False, default=20.0)
    default_currency = Column(String(10), nullable=False, default="INR")
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    users = relationship("User", back_populates="group")
    members = relationship("Member", back_populates="group")
    orders = relationship("Order", back_populates="group")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    email = Column(String(180), unique=True, nullable=False, index=True)
    phone = Column(String(30), nullable=True)
    full_name = Column(String(140), nullable=False)
    organization_name = Column(String(160), nullable=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(30), nullable=False, default="member")  # "leader" | "member" | "customer"
    preferred_language = Column(String(10), nullable=False, default="en")  # "en" | "hi" | "te" | "kn"
    is_active = Column(Boolean, nullable=False, default=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    group = relationship("SHGGroup", back_populates="users")
    member_profile = relationship("Member", back_populates="user", uselist=False)


class Skill(Base):
    __tablename__ = "skills"
    __table_args__ = (UniqueConstraint("group_id", "name", name="uq_group_skill_name"),)

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(80), nullable=False)
    description = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class MemberSkill(Base):
    __tablename__ = "member_skills"
    __table_args__ = (UniqueConstraint("member_id", "skill_id", name="uq_member_skill"),)

    id = Column(Integer, primary_key=True)
    member_id = Column(Integer, ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    skill_id = Column(Integer, ForeignKey("skills.id", ondelete="CASCADE"), nullable=False, index=True)
    proficiency_level = Column(Integer, nullable=False, default=3)  # 1..5

    member = relationship("Member", back_populates="skill_links")
    skill = relationship("Skill")


class Member(Base):
    __tablename__ = "members"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, unique=True)
    member_code = Column(String(40), unique=True, nullable=False, index=True)
    full_name = Column(String(140), nullable=False)
    phone = Column(String(30), nullable=False)
    available_capacity = Column(Integer, nullable=False, default=150)
    is_available = Column(Boolean, nullable=False, default=True)
    active_status = Column(Boolean, nullable=False, default=True)
    preferred_language = Column(String(10), nullable=False, default="en")
    historical_completion_rate = Column(Float, nullable=False, default=0.88)
    past_delay_rate = Column(Float, nullable=False, default=0.10)
    joined_date = Column(Date, nullable=False, default=date.today)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    __table_args__ = (CheckConstraint("available_capacity >= 0", name="ck_member_capacity_nonneg"),)

    group = relationship("SHGGroup", back_populates="members")
    user = relationship("User", back_populates="member_profile")
    skill_links = relationship("MemberSkill", back_populates="member", cascade="all, delete-orphan")
    allocations = relationship("Allocation", back_populates="member")


class Order(Base):
    __tablename__ = "orders"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    order_code = Column(String(40), unique=True, nullable=False, index=True)
    buyer_name = Column(String(160), nullable=False)
    product_name = Column(String(160), nullable=False)
    product_description = Column(Text, nullable=True)
    required_skills_json = Column(Text, nullable=False, default="[]")
    quantity = Column(Integer, nullable=False)
    unit = Column(String(40), nullable=False, default="units")

    material_cost_per_unit = Column(Float, nullable=False, default=0.0)
    labour_cost_per_unit = Column(Float, nullable=False, default=0.0)
    overhead_cost_per_unit = Column(Float, nullable=False, default=0.0)
    additional_cost_per_unit = Column(Float, nullable=False, default=0.0)
    total_cost_per_unit = Column(Float, nullable=False, default=0.0)
    markup_percentage = Column(Float, nullable=False, default=20.0)
    recommended_selling_price = Column(Float, nullable=False, default=0.0)
    selling_price = Column(Float, nullable=False, default=0.0)
    expected_profit = Column(Float, nullable=False, default=0.0)

    payout_rate_per_unit = Column(Float, nullable=False, default=25.0)
    payout_policy = Column(String(60), nullable=False, default="accepted_units_only")

    delivery_deadline = Column(Date, nullable=False, index=True)
    status = Column(String(40), nullable=False, default="draft", index=True)
    source_type = Column(String(20), nullable=False, default="manual")
    source_transcript = Column(Text, nullable=True)
    source_language = Column(String(10), nullable=False, default="en")
    quality_requirements = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    customer_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    customer_request_id = Column(Integer, nullable=True, index=True)
    quotation_id = Column(Integer, nullable=True, index=True)
    delivery_location = Column(String(255), nullable=True)
    customer_status = Column(String(50), nullable=True)
    dispatch_carrier = Column(String(120), nullable=True)
    dispatch_tracking_ref = Column(String(120), nullable=True)
    dispatched_at = Column(DateTime(timezone=True), nullable=True)
    delivered_at = Column(DateTime(timezone=True), nullable=True)
    dispatch_notes = Column(Text, nullable=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    __table_args__ = (CheckConstraint("quantity > 0", name="ck_order_qty_pos"),)

    group = relationship("SHGGroup", back_populates="orders")
    allocations = relationship("Allocation", back_populates="order", cascade="all, delete-orphan")
    pricing_history = relationship("OrderPricingHistory", back_populates="order", cascade="all, delete-orphan")
    risk_predictions = relationship("RiskPrediction", back_populates="order", cascade="all, delete-orphan")


class OrderPricingHistory(Base):
    __tablename__ = "order_pricing_history"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    material_cost = Column(Float, nullable=False)
    labour_cost = Column(Float, nullable=False)
    overhead_cost = Column(Float, nullable=False)
    additional_cost = Column(Float, nullable=False, default=0.0)
    markup_percentage = Column(Float, nullable=False)
    total_cost_per_unit = Column(Float, nullable=False)
    recommended_price_per_unit = Column(Float, nullable=False)
    selling_price_per_unit = Column(Float, nullable=False)
    total_order_cost = Column(Float, nullable=False)
    expected_total_profit = Column(Float, nullable=False)
    profit_margin_pct = Column(Float, nullable=False)
    break_even_price = Column(Float, nullable=False)
    calculated_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    order = relationship("Order", back_populates="pricing_history")


class Allocation(Base):
    __tablename__ = "allocations"
    __table_args__ = (
        UniqueConstraint("order_id", "member_id", name="uq_order_member_allocation"),
        CheckConstraint("assigned_quantity >= 0", name="ck_alloc_qty_nonneg"),
    )

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(Integer, ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    recommended_quantity = Column(Integer, nullable=False, default=0)
    assigned_quantity = Column(Integer, nullable=False, default=0)
    capacity_override = Column(Boolean, nullable=False, default=False)
    override_reason = Column(String(255), nullable=True)
    score = Column(Float, nullable=False, default=0.0)
    reasoning = Column(Text, nullable=True)
    target_deadline = Column(Date, nullable=True)
    required_skills_json = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    status = Column(String(30), nullable=False, default="draft", index=True)  # "draft" | "approved"
    approved_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    order = relationship("Order", back_populates="allocations")
    member = relationship("Member", back_populates="allocations")


class ProductionUpdate(Base):
    __tablename__ = "production_updates"
    __table_args__ = (CheckConstraint("units_completed > 0", name="ck_prod_units_pos"),)

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    allocation_id = Column(Integer, ForeignKey("allocations.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(Integer, ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    units_completed = Column(Integer, nullable=False)
    report_date = Column(Date, nullable=False, default=date.today)
    status = Column(String(30), nullable=False, default="submitted")  # "in_progress" | "submitted" | "reviewed"
    notes = Column(Text, nullable=True)
    photo_filename = Column(String(255), nullable=True)
    photo_mime = Column(String(80), nullable=True)
    photo_size = Column(Integer, nullable=True)
    client_submission_id = Column(String(100), nullable=True, index=True)
    reviewed_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class QualityInspection(Base):
    __tablename__ = "quality_inspections"
    __table_args__ = (
        CheckConstraint("accepted_quantity >= 0", name="ck_qi_acc_nonneg"),
        CheckConstraint("rejected_quantity >= 0", name="ck_qi_rej_nonneg"),
        CheckConstraint("accepted_quantity + rejected_quantity <= submitted_quantity", name="ck_qi_sum"),
    )

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    allocation_id = Column(Integer, ForeignKey("allocations.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(Integer, ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    submitted_quantity = Column(Integer, nullable=False)
    accepted_quantity = Column(Integer, nullable=False)
    rejected_quantity = Column(Integer, nullable=False, default=0)
    rejection_reason = Column(Text, nullable=True)
    inspection_date = Column(Date, nullable=False, default=date.today)
    inspector_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approval_status = Column(String(30), nullable=False, default="approved")
    notes = Column(Text, nullable=True)
    scorecard_json = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class Earning(Base):
    __tablename__ = "earnings"
    __table_args__ = (UniqueConstraint("order_id", "member_id", name="uq_earning_order_member"),)

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(Integer, ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_units = Column(Integer, nullable=False, default=0)
    completed_units = Column(Integer, nullable=False, default=0)
    accepted_units = Column(Integer, nullable=False, default=0)
    rejected_units = Column(Integer, nullable=False, default=0)
    rate_per_unit = Column(Float, nullable=False, default=0.0)
    total_earnings = Column(Float, nullable=False, default=0.0)
    payment_status = Column(String(30), nullable=False, default="pending", index=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Payout(Base):
    __tablename__ = "payouts"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    payout_code = Column(String(40), unique=True, nullable=False, index=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(Integer, ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    earning_id = Column(Integer, ForeignKey("earnings.id", ondelete="CASCADE"), nullable=False, index=True)
    accepted_units_snapshot = Column(Integer, nullable=False, default=0)
    rate_snapshot = Column(Float, nullable=False, default=0.0)
    amount = Column(Float, nullable=False)
    status = Column(String(30), nullable=False, default="pending", index=True)  # pending|approved|paid|reconciled
    payout_reference = Column(String(120), nullable=True)
    payment_method_note = Column(String(160), nullable=True)
    approved_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    paid_at = Column(DateTime(timezone=True), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Approval(Base):
    __tablename__ = "approvals"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    entity_type = Column(String(40), nullable=False, index=True)
    entity_id = Column(Integer, nullable=False, index=True)
    approver_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approver_name = Column(String(140), nullable=False)
    status = Column(String(30), nullable=False)
    previous_status = Column(String(40), nullable=True)
    new_status = Column(String(40), nullable=False)
    comments = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(180), nullable=False)
    message = Column(Text, nullable=False)
    category = Column(String(40), nullable=False, index=True)
    entity_type = Column(String(40), nullable=True)
    entity_id = Column(Integer, nullable=True)
    is_read = Column(Boolean, nullable=False, default=False, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    user_name = Column(String(140), nullable=False)
    action = Column(String(80), nullable=False, index=True)
    entity_type = Column(String(50), nullable=False, index=True)
    entity_id = Column(String(60), nullable=False)
    previous_state_json = Column(Text, nullable=True)
    new_state_json = Column(Text, nullable=True)
    metadata_json = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, index=True)


class RiskPrediction(Base):
    __tablename__ = "risk_predictions"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    risk_category = Column(String(20), nullable=False)  # Low | Moderate | High
    delay_probability = Column(Float, nullable=False)
    model_version = Column(String(80), nullable=False)
    data_source_label = Column(String(255), nullable=False)
    features_json = Column(Text, nullable=False)
    reasons_json = Column(Text, nullable=False)
    recommended_actions_json = Column(Text, nullable=False)
    predicted_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    order = relationship("Order", back_populates="risk_predictions")


class ReconciliationRecord(Base):
    __tablename__ = "reconciliation_records"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    reconciliation_code = Column(String(40), unique=True, nullable=False)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    total_accepted_units = Column(Integer, nullable=False)
    total_payout_units = Column(Integer, nullable=False)
    agreed_rate = Column(Float, nullable=False)
    expected_total_amount = Column(Float, nullable=False)
    approved_payout_amount = Column(Float, nullable=False)
    paid_payout_amount = Column(Float, nullable=False)
    discrepancy_amount = Column(Float, nullable=False)
    status = Column(String(30), nullable=False)  # matched | mismatch
    details_json = Column(Text, nullable=False)
    reconciled_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class Product(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    product_code = Column(String(40), unique=True, nullable=False, index=True)
    name = Column(String(160), nullable=False)
    category = Column(String(80), nullable=False, default="Handcrafted Goods")
    description = Column(Text, nullable=False)
    image_key = Column(String(120), nullable=False, default="cotton_tote_bags")
    indicative_price = Column(Float, nullable=False)
    unit = Column(String(40), nullable=False, default="pieces")
    minimum_order_quantity = Column(Integer, nullable=False, default=50)
    lead_time_days = Column(Integer, nullable=False, default=14)
    material_cost_estimate = Column(Float, nullable=False, default=0.0)
    labour_cost_estimate = Column(Float, nullable=False, default=0.0)
    overhead_cost_estimate = Column(Float, nullable=False, default=0.0)
    recommended_payout_rate = Column(Float, nullable=False, default=25.0)
    customization_options_json = Column(Text, nullable=False, default="[]")
    required_skills_json = Column(Text, nullable=False, default="[]")
    availability_status = Column(String(40), nullable=False, default="available")
    is_active = Column(Boolean, nullable=False, default=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    __table_args__ = (
        CheckConstraint("indicative_price >= 0", name="ck_product_price_nonneg"),
        CheckConstraint("minimum_order_quantity >= 1", name="ck_product_moq_pos"),
    )


class CustomerOrderRequest(Base):
    __tablename__ = "customer_order_requests"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    request_code = Column(String(40), unique=True, nullable=False, index=True)
    customer_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(Integer, ForeignKey("products.id", ondelete="SET NULL"), nullable=True, index=True)
    product_name = Column(String(160), nullable=False)
    unit = Column(String(40), nullable=False, default="pieces")
    quantity = Column(Integer, nullable=False)
    customization_requirements = Column(Text, nullable=True)
    delivery_location = Column(String(255), nullable=False)
    preferred_delivery_date = Column(Date, nullable=False)
    customer_name = Column(String(140), nullable=False)
    customer_organization = Column(String(160), nullable=True)
    customer_phone = Column(String(30), nullable=False)
    customer_email = Column(String(180), nullable=False)
    additional_instructions = Column(Text, nullable=True)
    status = Column(String(50), nullable=False, default="request_submitted", index=True)
    order_id = Column(Integer, nullable=True, index=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    __table_args__ = (CheckConstraint("quantity > 0", name="ck_req_qty_pos"),)


class Quotation(Base):
    __tablename__ = "quotations"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("shg_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    quotation_code = Column(String(40), unique=True, nullable=False, index=True)
    request_id = Column(Integer, ForeignKey("customer_order_requests.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    product_name = Column(String(160), nullable=False)
    quantity = Column(Integer, nullable=False)
    unit = Column(String(40), nullable=False, default="pieces")
    unit_price = Column(Float, nullable=False)
    total_price = Column(Float, nullable=False)
    customization_summary = Column(Text, nullable=True)
    estimated_delivery_date = Column(Date, nullable=False)
    lead_time_days = Column(Integer, nullable=False, default=14)
    advance_payment_pct = Column(Float, nullable=False, default=0.0)
    terms_and_conditions = Column(Text, nullable=False)
    leader_notes = Column(Text, nullable=True)
    material_cost_per_unit = Column(Float, nullable=False, default=0.0)
    labour_cost_per_unit = Column(Float, nullable=False, default=0.0)
    overhead_cost_per_unit = Column(Float, nullable=False, default=0.0)
    markup_percentage = Column(Float, nullable=False, default=20.0)
    payout_rate_per_unit = Column(Float, nullable=False, default=25.0)
    status = Column(String(40), nullable=False, default="sent", index=True)  # sent | accepted | declined | superseded
    responded_at = Column(DateTime(timezone=True), nullable=True)
    customer_response_note = Column(Text, nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


Index("ix_orders_group_status", Order.group_id, Order.status)
Index("ix_notifications_user_unread", Notification.user_id, Notification.is_read)
Index("ix_customer_requests_user", CustomerOrderRequest.customer_user_id, CustomerOrderRequest.status)
