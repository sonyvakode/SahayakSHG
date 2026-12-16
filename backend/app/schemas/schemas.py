from datetime import date, datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator


LanguageCode = Literal["en", "hi", "te", "kn"]
RoleType = Literal["leader", "member", "customer"]
OrderStatus = Literal[
    "draft",
    "awaiting_confirmation",
    "approved",
    "in_production",
    "quality_check",
    "completed",
    "delivered",
    "cancelled",
]


# --- Auth & Setup ---
class BootstrapLeaderRequest(BaseModel):
    group_name: str = Field(min_length=2, max_length=160)
    village_or_city: Optional[str] = Field(default="", max_length=120)
    district: Optional[str] = Field(default="", max_length=120)
    state: Optional[str] = Field(default="", max_length=120)
    leader_name: str = Field(min_length=2, max_length=140)
    email: EmailStr
    phone: Optional[str] = Field(default="", max_length=30)
    password: str = Field(min_length=8, max_length=128)
    preferred_language: LanguageCode = "en"


class RegisterLeaderRequest(BootstrapLeaderRequest):
    pass


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class SwitchAccountRequest(BaseModel):
    user_id: int


class RegisterMemberRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=140)
    email: EmailStr
    phone: str = Field(min_length=7, max_length=30)
    password: str = Field(min_length=8, max_length=128)
    preferred_language: LanguageCode = "en"
    available_capacity: int = Field(default=120, ge=0, le=100000)
    group_id: Optional[int] = None


class RegisterCustomerRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=140)
    organization_name: Optional[str] = Field(default=None, max_length=160)
    email: EmailStr
    phone: str = Field(min_length=7, max_length=30)
    password: str = Field(min_length=8, max_length=128)
    preferred_language: LanguageCode = "en"


class FirebaseAuthRequest(BaseModel):
    id_token: str = Field(min_length=20, max_length=16384)
    account_type: Literal["auto", "member", "customer", "leader"] = "auto"
    organization_name: Optional[str] = Field(default=None, max_length=160)
    phone: Optional[str] = Field(default=None, max_length=30)
    preferred_language: LanguageCode = "en"
    group_name: Optional[str] = Field(default=None, max_length=160)
    village_or_city: Optional[str] = Field(default=None, max_length=120)
    district: Optional[str] = Field(default=None, max_length=120)
    state: Optional[str] = Field(default=None, max_length=120)
    group_id: Optional[int] = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class UpdateProfileRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=140)
    phone: Optional[str] = Field(default=None, max_length=30)
    preferred_language: LanguageCode = "en"


class GroupSettingsUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    registration_no: Optional[str] = Field(default=None, max_length=80)
    village_or_city: Optional[str] = Field(default=None, max_length=120)
    district: Optional[str] = Field(default=None, max_length=120)
    state: Optional[str] = Field(default=None, max_length=120)
    default_payout_rate: float = Field(ge=0)
    default_markup_pct: float = Field(ge=0, le=500)


# --- Skills & Members ---
class SkillCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: Optional[str] = Field(default=None, max_length=255)


class MemberCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=140)
    phone: str = Field(min_length=7, max_length=30)
    create_login: bool = True
    email: Optional[EmailStr] = None
    password: Optional[str] = Field(default=None, min_length=8, max_length=128)
    available_capacity: int = Field(ge=0, le=100000)
    preferred_language: LanguageCode = "en"
    skills: list[str] = Field(default_factory=list)
    is_available: bool = True
    joined_date: Optional[date] = None
    active_status: bool = True

    @field_validator("email", "password", mode="before")
    @classmethod
    def _empty_to_none(cls, v):
        if isinstance(v, str) and not v.strip():
            return None
        return v

    @field_validator("password")
    @classmethod
    def _validate_login_fields(cls, v, info):
        if info.data.get("create_login", True) and not v:
            raise ValueError("Password is required when creating a member login account.")
        return v


class MemberUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=140)
    phone: Optional[str] = Field(default=None, min_length=7, max_length=30)
    available_capacity: Optional[int] = Field(default=None, ge=0, le=100000)
    preferred_language: Optional[LanguageCode] = None
    skills: Optional[list[str]] = None
    is_available: Optional[bool] = None
    joined_date: Optional[date] = None
    active_status: Optional[bool] = None


class AddRegisteredMemberRequest(BaseModel):
    user_id: Optional[int] = Field(default=None, ge=1)
    email: Optional[EmailStr] = None
    available_capacity: Optional[int] = Field(default=None, ge=0, le=100000)
    skills: Optional[list[str]] = None
    preferred_language: Optional[LanguageCode] = None

    @field_validator("email", mode="before")
    @classmethod
    def _empty_email_to_none(cls, v):
        if isinstance(v, str) and not v.strip():
            return None
        return v


# --- Pricing ---
class PricingCalculateRequest(BaseModel):
    material_cost: float = Field(ge=0)
    labour_cost: float = Field(ge=0)
    overhead_cost: float = Field(ge=0)
    additional_cost: float = Field(default=0.0, ge=0)
    quantity: int = Field(gt=0)
    markup_percentage: float = Field(ge=0, le=500)
    custom_selling_price: Optional[float] = Field(default=None, ge=0)


class PricingSaveRequest(PricingCalculateRequest):
    order_id: int


class PricingAIRecommendRequest(PricingCalculateRequest):
    product_name: Optional[str] = Field(default=None, max_length=160)
    product_description: Optional[str] = Field(default=None, max_length=2000)
    buyer_target_price: Optional[float] = Field(default=None, ge=0)


class QualityScorecardRatings(BaseModel):
    workmanship: int = Field(ge=1, le=5)
    specification_compliance: int = Field(ge=1, le=5)
    material_construction: int = Field(ge=1, le=5)
    function_durability: int = Field(ge=1, le=5)
    cleanliness_packaging: int = Field(ge=1, le=5)


# --- Orders ---
class OrderCreate(BaseModel):
    buyer_name: str = Field(min_length=2, max_length=160)
    product_name: str = Field(min_length=2, max_length=160)
    product_description: Optional[str] = None
    required_skills: list[str] = Field(default_factory=list)
    quantity: int = Field(gt=0, le=1000000)
    unit: str = Field(default="units", min_length=1, max_length=40)
    material_cost_per_unit: float = Field(ge=0)
    labour_cost_per_unit: float = Field(ge=0)
    overhead_cost_per_unit: float = Field(default=0.0, ge=0)
    additional_cost_per_unit: float = Field(default=0.0, ge=0)
    markup_percentage: float = Field(default=20.0, ge=0, le=500)
    selling_price: Optional[float] = Field(default=None, ge=0)
    payout_rate_per_unit: float = Field(default=25.0, ge=0)
    payout_policy: Literal["accepted_units_only"] = "accepted_units_only"
    delivery_deadline: date
    status: Literal["draft", "awaiting_confirmation", "approved"] = "awaiting_confirmation"
    source_type: Literal["manual", "voice"] = "manual"
    source_transcript: Optional[str] = None
    source_language: LanguageCode = "en"
    quality_requirements: Optional[str] = None
    notes: Optional[str] = None


class OrderUpdate(BaseModel):
    buyer_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    product_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    product_description: Optional[str] = None
    required_skills: Optional[list[str]] = None
    quantity: Optional[int] = Field(default=None, gt=0, le=1000000)
    unit: Optional[str] = Field(default=None, min_length=1, max_length=40)
    material_cost_per_unit: Optional[float] = Field(default=None, ge=0)
    labour_cost_per_unit: Optional[float] = Field(default=None, ge=0)
    overhead_cost_per_unit: Optional[float] = Field(default=None, ge=0)
    additional_cost_per_unit: Optional[float] = Field(default=None, ge=0)
    markup_percentage: Optional[float] = Field(default=None, ge=0, le=500)
    selling_price: Optional[float] = Field(default=None, ge=0)
    payout_rate_per_unit: Optional[float] = Field(default=None, ge=0)
    delivery_deadline: Optional[date] = None
    status: Optional[OrderStatus] = None
    quality_requirements: Optional[str] = None
    notes: Optional[str] = None


class OrderApprovalRequest(BaseModel):
    comments: Optional[str] = Field(default=None, max_length=500)


# --- AI Voice Extraction ---
class VoiceExtractRequest(BaseModel):
    transcript: str = Field(min_length=5, max_length=4000)
    language: LanguageCode = "en"


class GeminiExtractedOrderSchema(BaseModel):
    product_name: str
    quantity: int = Field(gt=0)
    unit: str = "units"
    buyer_name: Optional[str] = None
    delivery_days: Optional[int] = Field(default=None, ge=1, le=365)
    delivery_date: Optional[str] = None
    material_cost_per_unit: Optional[float] = Field(default=None, ge=0)
    labour_cost_per_unit: Optional[float] = Field(default=None, ge=0)
    overhead_cost_per_unit: Optional[float] = Field(default=None, ge=0)
    quality_requirements: Optional[str] = None
    required_skills: list[str] = Field(default_factory=list)
    notes: Optional[str] = None
    detected_language: str = "en"
    confidence_notes: Optional[str] = None


# --- Allocations ---
class AllocationWeights(BaseModel):
    skill_weight: float = Field(default=0.35, ge=0, le=1)
    capacity_weight: float = Field(default=0.30, ge=0, le=1)
    workload_fairness_weight: float = Field(default=0.25, ge=0, le=1)
    reliability_weight: float = Field(default=0.10, ge=0, le=1)


class AllocationRecommendRequest(BaseModel):
    order_id: int
    weights: Optional[AllocationWeights] = None


class AllocationItemInput(BaseModel):
    member_id: int
    assigned_quantity: int = Field(ge=0)
    recommended_quantity: int = Field(default=0, ge=0)
    capacity_override: bool = False
    override_reason: Optional[str] = Field(default=None, max_length=255)
    score: float = Field(default=0.0, ge=0)
    reasoning: Optional[str] = None


class AllocationSaveRequest(BaseModel):
    order_id: int
    items: list[AllocationItemInput] = Field(min_length=1)


class AllocationApproveRequest(BaseModel):
    order_id: int
    comments: Optional[str] = Field(default=None, max_length=500)


class AssignTargetRequest(BaseModel):
    order_id: int
    member_id: int
    target_quantity: int = Field(ge=0, le=1000000)
    deadline: Optional[date] = None
    required_skills: list[str] = Field(default_factory=list)
    notes: Optional[str] = Field(default=None, max_length=1000)
    capacity_override: bool = False
    override_reason: Optional[str] = Field(default=None, max_length=255)
    approve_immediately: bool = True


# --- Production ---
class ProductionCreateRequest(BaseModel):
    order_id: int
    member_id: Optional[int] = None  # optional for leader; derived from user for member
    units_completed: int = Field(gt=0, le=1000000)
    report_date: Optional[date] = None
    status: Literal["in_progress", "submitted"] = "submitted"
    notes: Optional[str] = Field(default=None, max_length=1000)
    photo_filename: Optional[str] = Field(default=None, max_length=255)
    photo_mime: Optional[str] = Field(default=None, max_length=80)
    photo_size: Optional[int] = Field(default=None, ge=0)
    client_submission_id: Optional[str] = Field(default=None, max_length=100)
    leader_override: bool = False


# --- Quality ---
class QualityInspectionCreate(BaseModel):
    order_id: int
    member_id: int
    submitted_quantity: int = Field(gt=0)
    accepted_quantity: int = Field(ge=0)
    rejected_quantity: int = Field(ge=0)
    rejection_reason: Optional[str] = Field(default=None, max_length=500)
    inspection_date: Optional[date] = None
    notes: Optional[str] = Field(default=None, max_length=1000)
    scorecard_ratings: Optional[QualityScorecardRatings] = None

    @field_validator("rejected_quantity")
    @classmethod
    def check_quantities(cls, v: int, info):
        accepted = info.data.get("accepted_quantity", 0)
        submitted = info.data.get("submitted_quantity", 0)
        if accepted + v > submitted:
            raise ValueError("Accepted + rejected quantity cannot exceed submitted quantity.")
        return v


# --- Payouts & Reconciliation ---
class PayoutCreateRequest(BaseModel):
    earning_id: int
    notes: Optional[str] = Field(default=None, max_length=500)


class PayoutApproveRequest(BaseModel):
    comments: Optional[str] = Field(default=None, max_length=500)


class GroupPayoutApproveRequest(BaseModel):
    order_id: int
    comments: Optional[str] = Field(default=None, max_length=500)


class PayoutMarkPaidRequest(BaseModel):
    payout_reference: str = Field(min_length=2, max_length=120)
    payment_method_note: str = Field(default="Cash / Manual Bank Entry (Recorded)", max_length=160)
    notes: Optional[str] = Field(default=None, max_length=500)


class ReconciliationRunRequest(BaseModel):
    order_id: int


class RiskPredictRequest(BaseModel):
    order_id: int


# --- Product Catalog, Customer Order Requests, Quotations & Dispatch ---
AvailabilityStatus = Literal["available", "made_to_order", "limited_capacity", "unavailable"]


class ProductCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    category: str = Field(min_length=2, max_length=80)
    description: str = Field(min_length=10, max_length=2000)
    image_key: str = Field(default="cotton_tote_bags", min_length=2, max_length=120)
    indicative_price: float = Field(gt=0, le=1000000)
    unit: str = Field(default="pieces", min_length=1, max_length=40)
    minimum_order_quantity: int = Field(default=50, ge=1, le=100000)
    lead_time_days: int = Field(default=14, ge=1, le=365)
    material_cost_estimate: float = Field(default=0.0, ge=0)
    labour_cost_estimate: float = Field(default=0.0, ge=0)
    overhead_cost_estimate: float = Field(default=0.0, ge=0)
    recommended_payout_rate: float = Field(default=25.0, ge=0)
    customization_options: list[str] = Field(default_factory=list)
    required_skills: list[str] = Field(default_factory=list)
    availability_status: AvailabilityStatus = "available"


class ProductUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    category: Optional[str] = Field(default=None, min_length=2, max_length=80)
    description: Optional[str] = Field(default=None, min_length=10, max_length=2000)
    image_key: Optional[str] = Field(default=None, min_length=2, max_length=120)
    indicative_price: Optional[float] = Field(default=None, gt=0, le=1000000)
    unit: Optional[str] = Field(default=None, min_length=1, max_length=40)
    minimum_order_quantity: Optional[int] = Field(default=None, ge=1, le=100000)
    lead_time_days: Optional[int] = Field(default=None, ge=1, le=365)
    material_cost_estimate: Optional[float] = Field(default=None, ge=0)
    labour_cost_estimate: Optional[float] = Field(default=None, ge=0)
    overhead_cost_estimate: Optional[float] = Field(default=None, ge=0)
    recommended_payout_rate: Optional[float] = Field(default=None, ge=0)
    customization_options: Optional[list[str]] = None
    required_skills: Optional[list[str]] = None
    availability_status: Optional[AvailabilityStatus] = None
    is_active: Optional[bool] = None


class CustomerOrderRequestCreate(BaseModel):
    product_id: Optional[int] = None
    product_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    quantity: int = Field(gt=0, le=1000000)
    customization_requirements: Optional[str] = Field(default=None, max_length=1500)
    delivery_location: str = Field(min_length=3, max_length=255)
    preferred_delivery_date: date
    customer_name: str = Field(min_length=2, max_length=140)
    customer_organization: Optional[str] = Field(default=None, max_length=160)
    customer_phone: str = Field(min_length=7, max_length=30)
    customer_email: EmailStr
    additional_instructions: Optional[str] = Field(default=None, max_length=2000)


class QuotationCreate(BaseModel):
    material_cost_per_unit: float = Field(ge=0)
    labour_cost_per_unit: float = Field(ge=0)
    overhead_cost_per_unit: float = Field(default=0.0, ge=0)
    markup_percentage: float = Field(default=20.0, ge=0, le=500)
    custom_unit_price: Optional[float] = Field(default=None, gt=0)
    payout_rate_per_unit: float = Field(default=25.0, ge=0)
    customization_summary: Optional[str] = Field(default=None, max_length=1500)
    estimated_delivery_date: date
    advance_payment_pct: float = Field(default=0.0, ge=0, le=100)
    terms_and_conditions: str = Field(
        default="Quality inspection completed prior to dispatch. Standard bulk packaging included.",
        min_length=5,
        max_length=2000,
    )
    leader_notes: Optional[str] = Field(default=None, max_length=1500)


class QuotationRespondRequest(BaseModel):
    decision: Literal["accept", "decline"]
    note: Optional[str] = Field(default=None, max_length=1000)


DispatchStatusInput = Literal["ready_for_dispatch", "dispatched", "delivered", "completed"]


class OrderDispatchUpdateRequest(BaseModel):
    customer_status: DispatchStatusInput
    dispatch_carrier: Optional[str] = Field(default=None, max_length=120)
    dispatch_tracking_ref: Optional[str] = Field(default=None, max_length=120)
    dispatch_notes: Optional[str] = Field(default=None, max_length=1000)

