export type LanguageCode = 'en' | 'hi' | 'te' | 'kn';
export type UserRole = 'leader' | 'member' | 'customer';

export type OrderStatus =
  | 'draft'
  | 'awaiting_confirmation'
  | 'approved'
  | 'in_production'
  | 'quality_check'
  | 'completed'
  | 'delivered'
  | 'cancelled';

export interface UserProfile {
  id: number;
  group_id: number;
  group_name: string | null;
  email: string;
  phone: string | null;
  full_name: string;
  organization_name?: string | null;
  role: UserRole;
  preferred_language: LanguageCode;
  is_active: boolean;
  is_demo?: boolean;
  member_id: number | null;
  member_code: string | null;
}

export interface BootstrapStatus {
  initialized: boolean;
  user_count: number;
  total_user_count?: number;
  has_demo_data: boolean;
  demo_group_name?: string;
}

export interface SHGGroup {
  id: number;
  name: string;
  registration_no: string | null;
  village_or_city: string | null;
  district: string | null;
  state: string | null;
  default_payout_rate: number;
  default_markup_pct: number;
  default_currency: string;
}

export interface PublicSHGGroup {
  id: number;
  name: string;
  village_or_city: string | null;
  state: string | null;
  is_demo: boolean;
}

export interface RegisteredMemberCandidate {
  user_id: number;
  full_name: string;
  email: string;
  phone: string;
  preferred_language: LanguageCode;
  member_code: string | null;
  available_capacity: number;
  skills: string[];
  current_group_name: string | null;
  is_current_group_demo: boolean;
  has_active_work: boolean;
}

export interface OrderItem {
  id: number;
  order_code: string;
  buyer_name: string;
  product_name: string;
  product_description: string | null;
  required_skills: string[];
  quantity: number;
  unit: string;
  material_cost_per_unit: number;
  labour_cost_per_unit: number;
  overhead_cost_per_unit: number;
  additional_cost_per_unit: number;
  total_cost_per_unit: number;
  markup_percentage: number;
  recommended_selling_price: number;
  selling_price: number;
  expected_profit: number;
  payout_rate_per_unit: number;
  payout_policy: string;
  delivery_deadline: string;
  days_remaining: number;
  status: OrderStatus;
  source_type: string;
  source_transcript: string | null;
  source_language: string;
  quality_requirements: string | null;
  notes: string | null;
  customer_user_id?: number | null;
  customer_request_id?: number | null;
  quotation_id?: number | null;
  delivery_location?: string | null;
  customer_status?: string | null;
  dispatch_carrier?: string | null;
  dispatch_tracking_ref?: string | null;
  dispatched_at?: string | null;
  delivered_at?: string | null;
  dispatch_notes?: string | null;
  is_demo: boolean;
  created_at: string | null;
  assigned_members_count: number;
  total_assigned_quantity: number;
  completed_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  pending_quantity: number;
  pending_production_quantity?: number;
  progress_pct: number;
  production_pct: number;
  latest_risk: {
    risk_category: 'Low' | 'Moderate' | 'High';
    delay_probability: number;
    predicted_at: string;
  } | null;
}

export interface MemberItem {
  id: number;
  member_code: string;
  user_id: number | null;
  email: string | null;
  full_name: string;
  phone: string;
  skills: string[];
  available_capacity: number;
  assigned_workload: number;
  remaining_capacity: number;
  total_assigned_historical: number;
  completed_workload: number;
  accepted_units: number;
  total_earnings: number;
  is_available: boolean;
  active_status: boolean;
  preferred_language: LanguageCode;
  historical_completion_rate: number;
  past_delay_rate: number;
  joined_date: string | null;
  is_demo: boolean;
}

export interface WorkspaceAccount {
  user_id: number;
  full_name: string;
  organization_name?: string | null;
  role: UserRole;
  preferred_language: LanguageCode;
  member_id: number | null;
  member_code: string | null;
  skills: string[];
}

export interface TargetRecommendation {
  order_id: number;
  order_code: string;
  order_name: string;
  order_quantity: number;
  unit: string;
  deadline: string;
  order_deadline?: string;
  order_required_skills?: string[];
  order_remaining_to_allocate: number;
  member_id: number;
  member_code: string;
  member_name: string;
  member_skills: string[];
  member_capacity: number;
  current_workload: number;
  available_capacity: number;
  current_target: number;
  current_required_skills?: string[];
  current_notes?: string;
  current_allocation_status: string;
  recommended_target: number;
  score: number;
  reasoning: string;
  active_status: boolean;
  is_available: boolean;
}

export interface PublicDemoPreview {
  label: string;
  source: string;
  group: {
    name: string;
    leader_name: string;
    location: string;
  };
  order: {
    order_code: string;
    buyer_name: string;
    product_name: string;
    quantity: number;
    unit: string;
    payout_rate_per_unit: number;
    quality_requirements: string;
    total_assigned: number;
    total_completed: number;
    pending_units: number;
    total_accepted: number;
    total_rejected: number;
    total_payout: number;
  };
  members: Array<{
    member_code: string;
    full_name: string;
    skills: string[];
    capacity: number;
    language: LanguageCode;
    assigned_units: number;
    completed_units: number;
    accepted_units: number;
    rejected_units: number;
    earnings: number;
  }>;
}

export interface AllocationRecommendation {
  member_id: number;
  member_code: string;
  member_name: string;
  skills: string[];
  available_capacity: number;
  existing_workload: number;
  remaining_capacity: number;
  recommended_quantity: number;
  score: number;
  score_breakdown: {
    skill_match: number;
    capacity_headroom: number;
    workload_fairness: number;
    reliability: number;
  };
  reasoning: string;
}

export interface AllocationItem {
  id: number;
  order_id: number;
  order_code: string;
  buyer_name?: string;
  product_name: string;
  product_description?: string | null;
  quality_requirements?: string | null;
  order_quantity: number;
  unit: string;
  delivery_deadline: string | null;
  payout_rate_per_unit: number;
  member_id: number;
  member_code: string;
  member_name: string;
  recommended_quantity: number;
  assigned_quantity: number;
  completed_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  quality_status?: 'approved' | 'rework_needed' | 'pending_inspection' | 'not_submitted';
  rework_notes?: string | null;
  earning_amount?: number;
  payment_status?: string;
  required_skills?: string[];
  assignment_notes?: string | null;
  remaining_to_complete: number;
  progress_pct: number;
  capacity_override: boolean;
  override_reason: string | null;
  score: number;
  reasoning: string | null;
  status: string;
  approved_at: string | null;
}

export interface PricingBreakdown {
  quantity: number;
  material_cost_per_unit: number;
  labour_cost_per_unit: number;
  overhead_cost_per_unit: number;
  additional_cost_per_unit: number;
  total_cost_per_unit: number;
  break_even_price_per_unit: number;
  markup_percentage: number;
  recommended_price_per_unit: number;
  selling_price_per_unit: number;
  total_order_cost: number;
  recommended_order_price: number;
  effective_order_revenue: number;
  expected_profit_per_unit: number;
  expected_total_profit: number;
  profit_margin_pct: number;
  realized_markup_pct: number;
  below_cost_warning: boolean;
  low_margin_warning: boolean;
  cost_breakdown: {
    material_total: number;
    labour_total: number;
    overhead_total: number;
    additional_total: number;
  };
}

export interface PricingAIRecommendation {
  recommended_markup_percentage: number;
  recommended_price_per_unit: number;
  total_cost_per_unit: number;
  expected_profit_per_unit: number;
  expected_total_profit: number;
  profit_margin_pct: number;
  rationale: string;
  considerations: string[];
  model_used: string;
  market_data_used: boolean;
}

export type QualityCriterionKey =
  | 'workmanship'
  | 'specification_compliance'
  | 'material_construction'
  | 'function_durability'
  | 'cleanliness_packaging';

export interface QualityScorecardRatings {
  workmanship: number;
  specification_compliance: number;
  material_construction: number;
  function_durability: number;
  cleanliness_packaging: number;
}

export interface QualityScorecardDefinition {
  version: string;
  pass_score: number;
  minimum_criterion_rating: number;
  criteria: Array<{
    key: QualityCriterionKey;
    name: string;
    weight: number;
    guidance: string;
  }>;
}

export interface QualityScorecardResult {
  version: string;
  ratings: QualityScorecardRatings;
  score: number;
  recommendation: 'meets_standard' | 'review_or_rework';
}

export interface RiskPredictionResult {
  order_id: number;
  order_code: string;
  product_name: string;
  delivery_deadline: string;
  risk_category: 'Low' | 'Moderate' | 'High';
  delay_probability: number;
  delay_probability_pct: number;
  is_estimate: boolean;
  model_version: string;
  data_source_label: string;
  features: Record<string, number>;
  reasons: Array<{
    feature: string;
    label: string;
    impact: string;
    detail: string;
  }>;
  top_model_factors: Array<{
    feature: string;
    label: string;
    importance: number;
    order_value: number;
    training_baseline: number | null;
  }>;
  recommended_actions: string[];
  predicted_at: string;
  monitoring?: {
    days_remaining: number;
    planned_progress_pct: number;
    actual_progress_pct: number;
    accepted_units: number;
    pending_units: number;
    alerts: Array<{ severity: string; type: string; message: string }>;
  };
}

export interface EarningItem {
  id: number;
  order_id: number;
  order_code: string;
  product_name: string;
  unit: string;
  member_id: number;
  member_code: string;
  member_name: string;
  assigned_units: number;
  completed_units: number;
  accepted_units: number;
  rejected_units: number;
  rate_per_unit: number;
  total_earnings: number;
  payment_status: string;
  payout_id: number | null;
  payout_code: string | null;
  updated_at: string | null;
}

export interface PayoutItem {
  id: number;
  payout_code: string;
  order_id: number;
  order_code: string;
  product_name: string;
  member_id: number;
  member_name: string;
  earning_id: number;
  accepted_units_snapshot: number;
  rate_snapshot: number;
  amount: number;
  status: 'pending' | 'approved' | 'paid' | 'reconciled';
  payout_reference: string | null;
  payment_method_note: string | null;
  approved_at: string | null;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
}

export type ProductAvailabilityStatus = 'available' | 'made_to_order' | 'limited_capacity' | 'unavailable';

export interface ProductItem {
  id: number;
  product_code: string;
  name: string;
  category: string;
  description: string;
  image_key: string;
  indicative_price: number;
  unit: string;
  minimum_order_quantity: number;
  lead_time_days: number;
  material_cost_estimate: number;
  labour_cost_estimate: number;
  overhead_cost_estimate: number;
  recommended_payout_rate: number;
  customization_options: string[];
  required_skills: string[];
  availability_status: ProductAvailabilityStatus;
  is_active: boolean;
  group_name: string;
  group_location: string;
  created_at: string | null;
}

export interface QuotationItem {
  id: number;
  quotation_code: string;
  request_id: number;
  product_name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total_price: number;
  customization_summary: string | null;
  estimated_delivery_date: string;
  lead_time_days: number;
  advance_payment_pct: number;
  advance_amount: number;
  terms_and_conditions: string;
  leader_notes: string | null;
  status: 'sent' | 'accepted' | 'declined' | 'superseded';
  responded_at: string | null;
  customer_response_note: string | null;
  created_at: string | null;
  material_cost_per_unit?: number;
  labour_cost_per_unit?: number;
  overhead_cost_per_unit?: number;
  markup_percentage?: number;
  payout_rate_per_unit?: number;
}

export interface CustomerOrderRequestItem {
  id: number;
  request_code: string;
  product_id: number | null;
  product_name: string;
  unit: string;
  quantity: number;
  customization_requirements: string | null;
  delivery_location: string;
  preferred_delivery_date: string;
  customer_name: string;
  customer_organization: string | null;
  customer_phone: string;
  customer_email: string;
  additional_instructions: string | null;
  status: string;
  status_label: string;
  order_id: number | null;
  order_code: string | null;
  active_quotation: QuotationItem | null;
  quotations: QuotationItem[];
  created_at: string | null;
  product_cost_estimates?: {
    material_cost: number;
    labour_cost: number;
    overhead_cost: number;
    indicative_price: number;
    recommended_payout_rate: number;
    lead_time_days: number;
  } | null;
}

export interface CustomerOrderTrackingItem {
  id: number;
  order_code: string;
  product_name: string;
  product_description: string | null;
  quantity: number;
  unit: string;
  unit_price: number;
  total_amount: number;
  delivery_location: string;
  delivery_deadline: string;
  customer_status: string;
  customer_status_label: string;
  completion_pct: number;
  dispatch_carrier: string | null;
  dispatch_tracking_ref: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  dispatch_notes: string | null;
  quotation_code: string | null;
  request_code: string | null;
  customization_summary: string | null;
  timeline_steps: Array<{
    key: string;
    label: string;
    completed: boolean;
    current: boolean;
  }>;
  created_at: string | null;
}

export interface LeaderCustomerRequestsResponse {
  capacity_overview: {
    active_members: number;
    total_capacity: number;
    active_assigned: number;
    remaining_capacity: number;
  };
  items: CustomerOrderRequestItem[];
}

