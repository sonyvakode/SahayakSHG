from datetime import date, timedelta
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.core.database import Base, get_db
from backend.main import app


@pytest.fixture()
def client(tmp_path):
    db_file = tmp_path / "test_sahayakshg.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _bootstrap_leader(client: TestClient) -> str:
    res = client.post(
        "/api/auth/bootstrap-leader",
        json={
            "group_name": "Kaveri Women SHG",
            "village_or_city": "Warangal",
            "leader_name": "Meena Kumari",
            "email": "meena@example.org",
            "phone": "9876543210",
            "password": "StrongPassword@123",
            "preferred_language": "en",
        },
    )
    assert res.status_code == 201
    return res.json()["access_token"]


def test_auth_and_role_protection(client: TestClient):
    status_res = client.get("/api/auth/bootstrap-status")
    assert status_res.status_code == 200
    assert status_res.json()["initialized"] is False

    leader_token = _bootstrap_leader(client)

    # Create a member via leader
    m_res = client.post(
        "/api/members",
        headers={"Authorization": f"Bearer {leader_token}"},
        json={
            "full_name": "Radha Devi",
            "phone": "9000011111",
            "email": "radha@example.org",
            "password": "MemberPassword@123",
            "available_capacity": 120,
            "preferred_language": "hi",
            "skills": ["Stitching", "Packing"],
        },
    )
    assert m_res.status_code == 201

    # Login as member
    login_res = client.post(
        "/api/auth/login",
        json={"email": "radha@example.org", "password": "MemberPassword@123"},
    )
    assert login_res.status_code == 200
    member_token = login_res.json()["access_token"]

    # Member cannot create orders or access audit logs
    forbidden_order = client.post(
        "/api/orders",
        headers={"Authorization": f"Bearer {member_token}"},
        json={
            "buyer_name": "Test Buyer",
            "product_name": "Bags",
            "quantity": 100,
            "unit": "bags",
            "material_cost_per_unit": 50,
            "labour_cost_per_unit": 20,
            "delivery_deadline": (date.today() + timedelta(days=10)).isoformat(),
        },
    )
    assert forbidden_order.status_code == 403

    forbidden_audit = client.get(
        "/api/audit-logs",
        headers={"Authorization": f"Bearer {member_token}"},
    )
    assert forbidden_audit.status_code == 403

    # Self-registration creates a member account (never elevates to leader)
    reg_res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Sita Rani",
            "phone": "9000022222",
            "email": "sita@example.org",
            "password": "StrongPassword@123",
            "preferred_language": "te",
        },
    )
    assert reg_res.status_code == 201
    assert reg_res.json()["user"]["role"] == "member"

    # Duplicate email on registration returns 409
    dup_res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Sita Duplicate",
            "phone": "9000022223",
            "email": "sita@example.org",
            "password": "StrongPassword@123",
            "preferred_language": "en",
        },
    )
    assert dup_res.status_code == 409


def test_pricing_distinguishes_markup_and_margin(client: TestClient):
    token = _bootstrap_leader(client)
    res = client.post(
        "/api/pricing/calculate",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "material_cost": 100,
            "labour_cost": 50,
            "overhead_cost": 10,
            "additional_cost": 0,
            "quantity": 100,
            "markup_percentage": 25,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["total_cost_per_unit"] == 160.0
    assert data["recommended_price_per_unit"] == 200.0
    assert data["expected_profit_per_unit"] == 40.0
    # Margin = 40 / 200 = 20%, Markup = 40 / 160 = 25%
    assert data["profit_margin_pct"] == 20.0
    assert data["realized_markup_pct"] == 25.0
    assert data["below_cost_warning"] is False

    below_res = client.post(
        "/api/pricing/calculate",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "material_cost": 100,
            "labour_cost": 50,
            "overhead_cost": 10,
            "additional_cost": 0,
            "quantity": 50,
            "markup_percentage": 20,
            "custom_selling_price": 140,
        },
    )
    assert below_res.status_code == 200
    assert below_res.json()["below_cost_warning"] is True


def test_ai_pricing_recommendation_returns_cost_verified_price(client: TestClient, monkeypatch):
    from backend.app.core.config import settings
    from backend.app.services import pricing_ai_service

    class FakeResponse:
        text = '{"recommended_markup_percentage": 35, "rationale": "The provided costs and quantity support this planning markup.", "considerations": ["Confirm any buyer budget before quoting."]}'

    class FakeModels:
        @staticmethod
        def generate_content(**_kwargs):
            return FakeResponse()

    class FakeClient:
        def __init__(self, **_kwargs):
            self.models = FakeModels()

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(pricing_ai_service.genai, "Client", FakeClient)
    token = _bootstrap_leader(client)
    response = client.post(
        "/api/pricing/ai-recommend",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "material_cost": 100,
            "labour_cost": 50,
            "overhead_cost": 10,
            "quantity": 100,
            "markup_percentage": 20,
            "product_name": "Cotton bag",
        },
    )

    assert response.status_code == 200
    data = response.json()
    assert data["recommended_markup_percentage"] == 35
    assert data["total_cost_per_unit"] == 160
    assert data["recommended_price_per_unit"] == 216
    assert data["expected_total_profit"] == 5600
    assert data["market_data_used"] is False


def test_ai_pricing_recommendation_requires_configured_key(client: TestClient, monkeypatch):
    from backend.app.core.config import settings

    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    token = _bootstrap_leader(client)
    response = client.post(
        "/api/pricing/ai-recommend",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "material_cost": 100,
            "labour_cost": 50,
            "overhead_cost": 10,
            "quantity": 100,
            "markup_percentage": 20,
        },
    )
    assert response.status_code == 503


def test_end_to_end_order_allocation_production_quality_earnings_payout_reconciliation_risk(client: TestClient):
    leader_token = _bootstrap_leader(client)
    hdr = {"Authorization": f"Bearer {leader_token}"}

    # Create 2 members
    m1 = client.post(
        "/api/members",
        headers=hdr,
        json={
            "full_name": "Member One",
            "phone": "9000011112",
            "email": "m1@example.org",
            "password": "Password@123",
            "available_capacity": 300,
            "skills": ["Stitching", "Packing"],
        },
    ).json()
    m2 = client.post(
        "/api/members",
        headers=hdr,
        json={
            "full_name": "Member Two",
            "phone": "9000011113",
            "email": "m2@example.org",
            "password": "Password@123",
            "available_capacity": 250,
            "skills": ["Stitching"],
        },
    ).json()

    # Create order for 500 Cotton Bags
    order = client.post(
        "/api/orders",
        headers=hdr,
        json={
            "buyer_name": "State Co-op",
            "product_name": "Cotton Bags",
            "required_skills": ["Stitching", "Packing"],
            "quantity": 500,
            "unit": "bags",
            "material_cost_per_unit": 100,
            "labour_cost_per_unit": 50,
            "overhead_cost_per_unit": 10,
            "markup_percentage": 20,
            "payout_rate_per_unit": 25,
            "delivery_deadline": (date.today() + timedelta(days=20)).isoformat(),
            "status": "approved",
        },
    ).json()
    assert order["order_code"].startswith("ORD-")

    # Intelligent allocation recommendation
    rec_res = client.post(
        "/api/allocations/recommend",
        headers=hdr,
        json={"order_id": order["id"]},
    )
    assert rec_res.status_code == 200
    recs = rec_res.json()["recommendations"]
    assert sum(r["recommended_quantity"] for r in recs) == 500

    # Capacity validation check: assigning 350 to Member 1 (cap 300) without override fails
    bad_alloc = client.post(
        "/api/allocations/save-draft",
        headers=hdr,
        json={
            "order_id": order["id"],
            "items": [{"member_id": m1["id"], "assigned_quantity": 350}],
        },
    )
    assert bad_alloc.status_code == 400

    # Valid draft allocation: 280 + 220 = 500
    save_alloc = client.post(
        "/api/allocations/save-draft",
        headers=hdr,
        json={
            "order_id": order["id"],
            "items": [
                {"member_id": m1["id"], "assigned_quantity": 280, "recommended_quantity": 280, "score": 90},
                {"member_id": m2["id"], "assigned_quantity": 220, "recommended_quantity": 220, "score": 85},
            ],
        },
    )
    assert save_alloc.status_code == 200

    approve_alloc = client.post(
        "/api/allocations/approve",
        headers=hdr,
        json={"order_id": order["id"], "comments": "Approved for production"},
    )
    assert approve_alloc.status_code == 200

    # Member 1 logs production (cannot exceed 280)
    m1_token = client.post("/api/auth/login", json={"email": "m1@example.org", "password": "Password@123"}).json()["access_token"]
    too_much_prod = client.post(
        "/api/production",
        headers={"Authorization": f"Bearer {m1_token}"},
        json={"order_id": order["id"], "units_completed": 300},
    )
    assert too_much_prod.status_code == 400

    ok_prod = client.post(
        "/api/production",
        headers={"Authorization": f"Bearer {m1_token}"},
        json={"order_id": order["id"], "units_completed": 200, "notes": "First batch done"},
    )
    assert ok_prod.status_code == 201

    # Quality validation: accepted + rejected > submitted must fail
    bad_qi = client.post(
        "/api/quality",
        headers=hdr,
        json={
            "order_id": order["id"],
            "member_id": m1["id"],
            "submitted_quantity": 200,
            "accepted_quantity": 190,
            "rejected_quantity": 20,
        },
    )
    assert bad_qi.status_code == 422

    # Valid quality inspection: 180 accepted, 20 rejected
    ok_qi = client.post(
        "/api/quality",
        headers=hdr,
        json={
            "order_id": order["id"],
            "member_id": m1["id"],
            "submitted_quantity": 200,
            "accepted_quantity": 180,
            "rejected_quantity": 20,
            "rejection_reason": "Loose stitch",
            "scorecard_ratings": {
                "workmanship": 5,
                "specification_compliance": 4,
                "material_construction": 4,
                "function_durability": 3,
                "cleanliness_packaging": 5,
            },
        },
    )
    assert ok_qi.status_code == 201
    assert ok_qi.json()["scorecard"]["score"] == 85
    assert ok_qi.json()["scorecard"]["recommendation"] == "meets_standard"
    scorecard_response = client.get("/api/quality/scorecard", headers=hdr)
    assert scorecard_response.status_code == 200
    assert [criterion["weight"] for criterion in scorecard_response.json()["criteria"]] == [30, 25, 20, 15, 10]
    history = client.get("/api/quality", headers=hdr)
    assert history.status_code == 200
    assert history.json()[0]["scorecard"]["ratings"]["workmanship"] == 5
    # 180 * ₹25 = ₹4,500
    assert ok_qi.json()["updated_member_earnings"] == 4500.0

    # Member 1 views own earnings summary in English and Kannada, cannot view Member 2
    my_sum = client.get("/api/earnings/my-summary?lang=en", headers={"Authorization": f"Bearer {m1_token}"})
    assert my_sum.status_code == 200
    assert my_sum.json()["totals"]["total_earnings"] == 4500.0
    assert "4,500" in my_sum.json()["speech_summary"]["text"]

    my_sum_kn = client.get("/api/earnings/my-summary?lang=kn", headers={"Authorization": f"Bearer {m1_token}"})
    assert my_sum_kn.status_code == 200
    assert my_sum_kn.json()["speech_summary"]["language"] == "kn"
    assert "4,500" in my_sum_kn.json()["speech_summary"]["text"]

    forbidden_m2 = client.get(f"/api/members/{m2['id']}", headers={"Authorization": f"Bearer {m1_token}"})
    assert forbidden_m2.status_code == 403

    # Group payout summary & approval for order
    ord_summary = client.get(f"/api/payouts/order-summary?order_id={order['id']}&lang=en", headers=hdr)
    assert ord_summary.status_code == 200
    assert ord_summary.json()["summary"]["total_accepted_pieces"] == 180
    assert ord_summary.json()["summary"]["total_group_payout"] == 4500.0

    grp_approve = client.post("/api/payouts/approve-order", headers=hdr, json={"order_id": order["id"], "comments": "Verified group"})
    assert grp_approve.status_code == 200
    assert grp_approve.json()["approved_count"] == 1

    # Record payment on the created payout
    payouts_list = client.get("/api/payouts", headers=hdr).json()
    payout = next(p for p in payouts_list if p["member_id"] == m1["id"])
    assert payout["status"] == "approved"
    assert payout["amount"] == 4500.0

    paid_pay = client.post(
        f"/api/payouts/{payout['id']}/mark-paid",
        headers=hdr,
        json={"payout_reference": "CASH-REG-01"},
    )
    assert paid_pay.status_code == 200
    assert paid_pay.json()["status"] == "paid"

    # Run reconciliation
    rec = client.post("/api/reconciliation/run", headers=hdr, json={"order_id": order["id"]})
    assert rec.status_code == 200
    assert rec.json()["status"] == "matched"
    assert rec.json()["discrepancy_amount"] == 0.0

    # Run ML Risk inference
    risk = client.post("/api/risk/predict", headers=hdr, json={"order_id": order["id"]})
    assert risk.status_code == 200
    r_data = risk.json()
    assert r_data["risk_category"] in ("Low", "Moderate", "High")
    assert 0.0 <= r_data["delay_probability"] <= 1.0
    assert r_data["is_estimate"] is True
    assert "Synthetic" in r_data["data_source_label"]


def test_demo_seed_canonical_cotton_bags_totals(client: TestClient):
    seed_res = client.post("/api/system/seed-demo")
    assert seed_res.status_code == 200
    assert seed_res.json()["seeded"] is True

    login = client.post("/api/auth/login", json={"email": "kavitha@sakhishg.org", "password": "SahayakDemo@2026"})
    assert login.status_code == 200
    hdr = {"Authorization": f"Bearer {login.json()['access_token']}"}

    orders = client.get("/api/orders", headers=hdr).json()["items"]
    cotton = next(o for o in orders if o["product_name"] == "Handmade Cotton Bags")
    assert cotton["quantity"] == 600
    assert cotton["total_assigned_quantity"] == 600
    assert cotton["completed_quantity"] == 525
    assert cotton["pending_production_quantity"] == 75
    assert cotton["accepted_quantity"] == 500
    assert cotton["rejected_quantity"] == 25

    summary = client.get(f"/api/payouts/order-summary?order_id={cotton['id']}", headers=hdr).json()
    assert summary["summary"]["total_accepted_pieces"] == 500
    assert summary["summary"]["total_group_payout"] == 12500.0
    assert len(summary["members"]) == 6
    sunita = next(m for m in summary["members"] if m["member_name"] == "Sunita Sharma")
    assert sunita["accepted_units"] == 55
    assert sunita["rejected_units"] == 20
    assert sunita["total_earnings"] == 1375.0


def test_member_onboarding_target_assignment_and_isolated_demo_reset(client: TestClient):
    # 1. Bootstrap a real SHG group first
    real_leader_token = _bootstrap_leader(client)
    real_hdr = {"Authorization": f"Bearer {real_leader_token}"}

    # 2. Onboard a member without login credentials & verify availability toggle
    m_res = client.post(
        "/api/members",
        headers=real_hdr,
        json={
            "full_name": "Kalyani Devi",
            "phone": "9888877777",
            "create_login": False,
            "available_capacity": 100,
            "preferred_language": "te",
            "skills": ["Stitching", "Finishing"],
            "is_available": True,
            "joined_date": "2026-10-15",
            "active_status": True,
        },
    )
    assert m_res.status_code == 201
    kalyani = m_res.json()
    assert kalyani["user_id"] is None
    assert kalyani["is_available"] is True
    assert kalyani["joined_date"] == "2026-10-15"

    order = client.post(
        "/api/orders",
        headers=real_hdr,
        json={
            "buyer_name": "Real Buyer Co",
            "product_name": "Real Canvas Totes",
            "required_skills": ["Stitching"],
            "quantity": 100,
            "unit": "bags",
            "material_cost_per_unit": 80,
            "labour_cost_per_unit": 40,
            "delivery_deadline": (date.today() + timedelta(days=14)).isoformat(),
            "status": "approved",
        },
    ).json()

    # 3. Single-member target recommendation & assignment
    rec = client.get(f"/api/targets/recommendation?order_id={order['id']}&member_id={kalyani['id']}", headers=real_hdr)
    assert rec.status_code == 200
    assert rec.json()["recommended_target"] == 100

    assign_res = client.post(
        "/api/targets/assign",
        headers=real_hdr,
        json={"order_id": order["id"], "member_id": kalyani["id"], "target_quantity": 80},
    )
    assert assign_res.status_code == 200
    assert assign_res.json()["target_quantity"] == 80

    # 4. Launch isolated demo & reset demo, then confirm real SHG group & Kalyani remain untouched
    launch = client.post("/api/system/launch-demo")
    assert launch.status_code == 200
    demo_hdr = {"Authorization": f"Bearer {launch.json()['access_token']}"}
    assert launch.json()["user"]["is_demo"] is True

    reset_res = client.post("/api/system/reset-demo", headers=demo_hdr)
    assert reset_res.status_code == 200
    assert reset_res.json()["reset"] is True

    real_members = client.get("/api/members", headers=real_hdr).json()
    assert len(real_members) == 1
    assert real_members[0]["full_name"] == "Kalyani Devi"
    real_orders = client.get("/api/orders", headers=real_hdr).json()["items"]
    assert len(real_orders) == 1
    assert real_orders[0]["product_name"] == "Real Canvas Totes"


def test_workspace_accounts_switch_skills_and_extended_target_assignment(client: TestClient):
    # Create an isolated non-workspace group user first to verify switch-account boundary
    real_leader_token = _bootstrap_leader(client)
    real_me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {real_leader_token}"}).json()

    # List public workspace accounts (seeds Sakhi Women's Self-Help Group + buyer account)
    ws = client.get("/api/public/workspace-accounts")
    assert ws.status_code == 200
    accounts = ws.json()["accounts"]
    assert len(accounts) == 8

    leader_acc = next(a for a in accounts if a["role"] == "leader")
    assert leader_acc["full_name"] == "Kavitha Rao"
    buyer_acc = next(a for a in accounts if a["role"] == "customer")
    assert buyer_acc["full_name"] == "Priya Nair"

    skills_by_name = {a["full_name"]: a["skills"] for a in accounts if a["role"] == "member"}
    assert skills_by_name == {
        "Anjali Devi": ["Stitching", "Finishing"],
        "Lakshmi N.": ["Stitching", "Packing"],
        "Meena Kumari": ["Sewing", "Quality Checking"],
        "Rani Bai": ["Embroidery", "Stitching"],
        "Fatima Begum": ["Finishing", "Packing"],
        "Sunita Sharma": ["Stitching", "Finishing"],
    }

    # Switching to a non-workspace real account must be refused
    blocked = client.post("/api/auth/switch-account", json={"user_id": real_me["id"]})
    assert blocked.status_code == 404

    # Switch to Sunita Sharma and check her enriched allocations (rework + earnings)
    sunita_acc = next(a for a in accounts if a["full_name"] == "Sunita Sharma")
    sw_sunita = client.post("/api/auth/switch-account", json={"user_id": sunita_acc["user_id"]})
    assert sw_sunita.status_code == 200
    sunita_hdr = {"Authorization": f"Bearer {sw_sunita.json()['access_token']}"}
    sunita_allocs = client.get("/api/allocations", headers=sunita_hdr).json()
    assert len(sunita_allocs) >= 1
    cotton_alloc = next(a for a in sunita_allocs if a["order_code"] == "ORD-2026-101")
    assert cotton_alloc["rejected_quantity"] == 20
    assert cotton_alloc["quality_status"] == "rework_needed"
    assert cotton_alloc["rework_notes"]
    assert cotton_alloc["earning_amount"] == 1375.0
    assert cotton_alloc["buyer_name"] == "Hyderabad Handcrafts Collective"

    # Switch to Kavitha Rao and assign target with deadline, required_skills, and notes
    sw_leader = client.post("/api/auth/switch-account", json={"user_id": leader_acc["user_id"]})
    assert sw_leader.status_code == 200
    leader_hdr = {"Authorization": f"Bearer {sw_leader.json()['access_token']}"}
    orders = client.get("/api/orders", headers=leader_hdr).json()["items"]
    open_order = next(o for o in orders if o["order_code"] == "ORD-2026-102")
    anjali_acc = next(a for a in accounts if a["full_name"] == "Anjali Devi")
    custom_deadline = (date.today() + timedelta(days=9)).isoformat()

    assign_res = client.post(
        "/api/targets/assign",
        headers=leader_hdr,
        json={
            "order_id": open_order["id"],
            "member_id": anjali_acc["member_id"],
            "target_quantity": 25,
            "deadline": custom_deadline,
            "required_skills": ["Stitching", "Finishing"],
            "notes": "Double-stitch side seams and bundle in sets of 5.",
            "approve_immediately": True,
        },
    )
    assert assign_res.status_code == 200
    assert assign_res.json()["target_quantity"] == 25

    # Switch to Anjali Devi and verify the assignment details show immediately
    sw_anjali = client.post("/api/auth/switch-account", json={"user_id": anjali_acc["user_id"]})
    assert sw_anjali.status_code == 200
    anjali_hdr = {"Authorization": f"Bearer {sw_anjali.json()['access_token']}"}
    anjali_allocs = client.get("/api/allocations", headers=anjali_hdr).json()
    assigned_102 = next(a for a in anjali_allocs if a["order_code"] == "ORD-2026-102")
    assert assigned_102["assigned_quantity"] == 25
    assert assigned_102["delivery_deadline"] == custom_deadline
    assert assigned_102["required_skills"] == ["Stitching", "Finishing"]
    assert assigned_102["assignment_notes"] == "Double-stitch side seams and bundle in sets of 5."


def test_resilient_order_intake_agent_offline_sync_idempotency_and_multi_agent_brief(client: TestClient, monkeypatch):
    from backend.app.core.config import settings

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

    ws = client.get("/api/public/workspace-accounts")
    assert ws.status_code == 200
    accounts = ws.json()["accounts"]
    leader = next(a for a in accounts if a["role"] == "leader")
    anjali = next(a for a in accounts if a["full_name"] == "Anjali Devi")

    sw_leader = client.post("/api/auth/switch-account", json={"user_id": leader["user_id"]})
    assert sw_leader.status_code == 200
    leader_hdr = {"Authorization": f"Bearer {sw_leader.json()['access_token']}"}

    # 1. Order Intake Agent fallback without GEMINI_API_KEY + missing_fields
    ext_res = client.post(
        "/api/ai/extract-order",
        headers=leader_hdr,
        json={
            "transcript": "We need 500 cotton bags. Delivery required in 20 days.",
            "language": "te",
        },
    )
    assert ext_res.status_code == 200
    ext = ext_res.json()
    assert ext["product_name"] == "Cotton Bags"
    assert ext["quantity"] == 500
    assert ext["delivery_days"] == 20
    assert ext["extraction_mode"] == "rule_based"
    assert "buyer_name" in ext["missing_fields"]
    assert len(ext["follow_up_prompts"]) >= 1

    # 2. Multi-agent status + order brief
    agents_status = client.get("/api/agents/status", headers=leader_hdr)
    assert agents_status.status_code == 200
    agent_ids = [a["id"] for a in agents_status.json()["agents"]]
    assert agent_ids == [
        "order_intake",
        "pricing",
        "work_allocation",
        "production_quality",
        "deadline_risk",
        "earnings_payout",
    ]

    orders = client.get("/api/orders", headers=leader_hdr).json()["items"]
    cotton = next(o for o in orders if o["order_code"] == "ORD-2026-101")
    brief_res = client.get(f"/api/agents/order-brief/{cotton['id']}?lang=te", headers=leader_hdr)
    assert brief_res.status_code == 200
    brief = brief_res.json()
    assert brief["pricing"]["agent"] == "Pricing Agent"
    assert brief["work_allocation"]["agent"] == "Work Allocation Agent"
    assert brief["production_quality"]["agent"] == "Production and Quality Agent"
    assert brief["deadline_risk"]["agent"] == "Deadline-Risk Agent"
    assert brief["earnings_payout"]["agent"] == "Earnings and Payout Agent"

    # 3. Offline sync duplicate prevention on POST /api/production
    sw_anjali = client.post("/api/auth/switch-account", json={"user_id": anjali["user_id"]})
    assert sw_anjali.status_code == 200
    anjali_hdr = {"Authorization": f"Bearer {sw_anjali.json()['access_token']}"}

    sub_id = "offline-sync-test-001"
    first_sub = client.post(
        "/api/production",
        headers=anjali_hdr,
        json={"order_id": cotton["id"], "units_completed": 5, "client_submission_id": sub_id},
    )
    assert first_sub.status_code == 201
    assert first_sub.json()["duplicate_prevented"] is False

    second_sub = client.post(
        "/api/production",
        headers=anjali_hdr,
        json={"order_id": cotton["id"], "units_completed": 5, "client_submission_id": sub_id},
    )
    assert second_sub.status_code == 201
    assert second_sub.json()["duplicate_prevented"] is True
    assert second_sub.json()["id"] == first_sub.json()["id"]


def test_customer_catalog_rbac_quotation_accept_dispatch_and_privacy(client: TestClient):
    # 1. Public catalog seeds storefront products automatically
    cat = client.get("/api/catalog/products")
    assert cat.status_code == 200
    cat_data = cat.json()
    assert len(cat_data["items"]) >= 6
    first_prod = cat_data["items"][0]
    prod_detail = client.get(f"/api/catalog/products/{first_prod['id']}")
    assert prod_detail.status_code == 200
    assert prod_detail.json()["name"] == first_prod["name"]

    # 2. Switch to leader and create + update a catalog product
    ws = client.get("/api/public/workspace-accounts").json()["accounts"]
    leader = next(a for a in ws if a["role"] == "leader")
    leader_tok = client.post("/api/auth/switch-account", json={"user_id": leader["user_id"]}).json()["access_token"]
    leader_hdr = {"Authorization": f"Bearer {leader_tok}"}

    created_prod = client.post(
        "/api/products",
        headers=leader_hdr,
        json={
            "name": "Block-Print Cotton Napkins",
            "category": "Home Decor",
            "description": "Set of washable block-print cotton dining napkins stitched by SHG artisans.",
            "image_key": "table_runners",
            "indicative_price": 120,
            "unit": "packs",
            "minimum_order_quantity": 50,
            "lead_time_days": 12,
            "material_cost_estimate": 55,
            "labour_cost_estimate": 25,
            "overhead_cost_estimate": 8,
            "recommended_payout_rate": 18,
            "customization_options": ["Indigo Print", "Custom Gift Band"],
            "required_skills": ["Stitching", "Finishing"],
            "availability_status": "available",
        },
    )
    assert created_prod.status_code == 201
    new_prod = created_prod.json()
    assert new_prod["product_code"].startswith("PRD-")

    upd_prod = client.put(
        f"/api/products/{new_prod['id']}",
        headers=leader_hdr,
        json={"indicative_price": 125},
    )
    assert upd_prod.status_code == 200
    assert upd_prod.json()["indicative_price"] == 125.0

    # 3. Register two customer accounts & verify strict RBAC isolation on internal SHG endpoints
    c1_reg = client.post(
        "/api/auth/register-customer",
        json={
            "full_name": "Meera Iyer",
            "organization_name": "Southloom Retail Pvt Ltd",
            "phone": "9811122233",
            "email": "meera@southloom.org",
            "password": "BuyerPassword@123",
            "preferred_language": "en",
        },
    )
    assert c1_reg.status_code == 201
    assert c1_reg.json()["user"]["role"] == "customer"
    c1_hdr = {"Authorization": f"Bearer {c1_reg.json()['access_token']}"}

    c2_reg = client.post(
        "/api/auth/register-customer",
        json={
            "full_name": "Arjun Verma",
            "organization_name": "Urban Craft Co",
            "phone": "9811199999",
            "email": "arjun@urbancraft.org",
            "password": "BuyerPassword@123",
            "preferred_language": "en",
        },
    )
    assert c2_reg.status_code == 201
    c2_hdr = {"Authorization": f"Bearer {c2_reg.json()['access_token']}"}

    for internal_path in [
        "/api/orders",
        "/api/members",
        "/api/earnings",
        "/api/payouts",
        "/api/dashboard/summary",
        "/api/group",
    ]:
        r = client.get(internal_path, headers=c1_hdr)
        assert r.status_code == 403, f"Expected 403 for customer on {internal_path}, got {r.status_code}"

    assert (
        client.post(
            "/api/products",
            headers=c1_hdr,
            json={
                "name": "Unauthorized Product",
                "category": "Bags",
                "description": "Should fail RBAC",
                "indicative_price": 100,
                "minimum_order_quantity": 10,
                "lead_time_days": 5,
            },
        ).status_code
        == 403
    )

    # 4. MOQ validation + bulk order request submission (does NOT auto-create Order)
    bad_req = client.post(
        "/api/customer/requests",
        headers=c1_hdr,
        json={
            "product_id": new_prod["id"],
            "quantity": 10,  # Below MOQ of 50
            "delivery_location": "Bengaluru, Karnataka",
            "preferred_delivery_date": (date.today() + timedelta(days=18)).isoformat(),
            "customer_name": "Meera Iyer",
            "customer_phone": "9811122233",
            "customer_email": "meera@southloom.org",
        },
    )
    assert bad_req.status_code == 400

    ok_req = client.post(
        "/api/customer/requests",
        headers=c1_hdr,
        json={
            "product_id": new_prod["id"],
            "quantity": 100,
            "customization_requirements": "Indigo Print with retail belly band",
            "delivery_location": "Bengaluru, Karnataka",
            "preferred_delivery_date": (date.today() + timedelta(days=18)).isoformat(),
            "customer_name": "Meera Iyer",
            "customer_organization": "Southloom Retail Pvt Ltd",
            "customer_phone": "9811122233",
            "customer_email": "meera@southloom.org",
            "additional_instructions": "Pack 20 sets per carton",
        },
    )
    assert ok_req.status_code == 201
    req_data = ok_req.json()
    assert req_data["request_code"].startswith("REQ-")
    assert req_data["order_id"] is None
    assert req_data["status"] == "request_submitted"

    # 5. Leader reviews requests + group capacity and generates formal Quotation
    leader_reqs = client.get("/api/leader/customer-requests", headers=leader_hdr)
    assert leader_reqs.status_code == 200
    assert leader_reqs.json()["capacity_overview"]["active_members"] >= 6
    assert any(r["id"] == req_data["id"] for r in leader_reqs.json()["items"])

    q_res = client.post(
        f"/api/leader/customer-requests/{req_data['id']}/quotation",
        headers=leader_hdr,
        json={
            "material_cost_per_unit": 55,
            "labour_cost_per_unit": 25,
            "overhead_cost_per_unit": 8,
            "markup_percentage": 25,
            "payout_rate_per_unit": 18,
            "estimated_delivery_date": (date.today() + timedelta(days=16)).isoformat(),
            "advance_payment_pct": 30,
            "terms_and_conditions": "30% advance on acceptance, balance on delivery.",
            "leader_notes": "Capacity reserved for Indigo Print run.",
        },
    )
    assert q_res.status_code == 201
    quote = q_res.json()
    assert quote["quotation_code"].startswith("QTN-")
    assert quote["unit_price"] == 110.0  # (55+25+8)*1.25 = 110.0
    assert quote["total_price"] == 11000.0

    # Other customer cannot respond to Meera's quotation
    cross_resp = client.post(
        f"/api/customer/quotations/{quote['id']}/respond",
        headers=c2_hdr,
        json={"decision": "accept"},
    )
    assert cross_resp.status_code == 403

    # 6. Meera accepts quotation -> confirmed Order is created in DB
    acc_resp = client.post(
        f"/api/customer/quotations/{quote['id']}/respond",
        headers=c1_hdr,
        json={"decision": "accept", "note": "Approved for production."},
    )
    assert acc_resp.status_code == 200
    acc_data = acc_resp.json()
    assert acc_data["quotation"]["status"] == "accepted"
    assert acc_data["order"]["order_code"].startswith("ORD-")
    order_id = acc_data["order"]["id"]

    # 7. Leader updates dispatch status -> customer tracks progress safely without internal leakage
    disp = client.post(
        f"/api/orders/{order_id}/dispatch",
        headers=leader_hdr,
        json={
            "customer_status": "dispatched",
            "dispatch_carrier": "SafeExpress Logistics",
            "dispatch_tracking_ref": "SE-88441",
            "dispatch_notes": "5 cartons sealed with packing slip.",
        },
    )
    assert disp.status_code == 200
    assert disp.json()["customer_status"] == "dispatched"

    cust_orders = client.get("/api/customer/orders", headers=c1_hdr)
    assert cust_orders.status_code == 200
    assert len(cust_orders.json()) == 1
    tracked = cust_orders.json()[0]
    assert tracked["customer_status"] == "dispatched"
    assert tracked["dispatch_carrier"] == "SafeExpress Logistics"
    assert tracked["dispatch_tracking_ref"] == "SE-88441"

    # Verify zero internal SHG member/payout leakage
    forbidden_keys = {"allocations", "payout_rate_per_unit", "material_cost_per_unit", "labour_cost_per_unit", "member_name", "members"}
    assert forbidden_keys.isdisjoint(tracked.keys())

    # Second customer sees 0 orders
    c2_orders = client.get("/api/customer/orders", headers=c2_hdr)
    assert c2_orders.status_code == 200
    assert c2_orders.json() == []


def test_firebase_google_auth_verification_and_rbac(client: TestClient, monkeypatch):
    from fastapi import HTTPException
    from backend.app.api import auth as auth_api

    # 1. Invalid / malformed Firebase ID token must fail cleanly with 401
    bad_res = client.post("/api/auth/firebase", json={"id_token": "invalid.token.value_1234567890"})
    assert bad_res.status_code == 401

    # 2. Unverified Google email must be rejected with 403
    monkeypatch.setattr(
        auth_api,
        "verify_firebase_id_token",
        lambda _tok: {"sub": "uid-unverified", "email": "unverified@example.org", "email_verified": False},
    )
    unverified_res = client.post(
        "/api/auth/firebase",
        json={"id_token": "mock-valid-firebase-token-1234567890", "account_type": "member"},
    )
    assert unverified_res.status_code == 403

    # 3. Project admin email on fresh workspace gets leader role safely
    monkeypatch.setattr(
        auth_api,
        "verify_firebase_id_token",
        lambda _tok: {
            "sub": "uid-admin-1",
            "email": "sonyvakode648@gmail.com",
            "email_verified": True,
            "name": "Sony Vakode",
        },
    )
    admin_res = client.post(
        "/api/auth/firebase",
        json={"id_token": "mock-valid-firebase-token-1234567890", "account_type": "auto"},
    )
    assert admin_res.status_code == 200
    assert admin_res.json()["created"] is True
    assert admin_res.json()["user"]["role"] == "leader"

    # Re-authenticating returns same leader account with created=False
    admin_relogin = client.post(
        "/api/auth/firebase",
        json={"id_token": "mock-valid-firebase-token-1234567890", "account_type": "auto"},
    )
    assert admin_relogin.status_code == 200
    assert admin_relogin.json()["created"] is False
    assert admin_relogin.json()["user"]["role"] == "leader"

    # 4. Subsequent user cannot escalate to leader when a leader/real user exists
    monkeypatch.setattr(
        auth_api,
        "verify_firebase_id_token",
        lambda _tok: {
            "sub": "uid-other-user",
            "email": "artisan.maya@example.org",
            "email_verified": True,
            "name": "Maya Devi",
        },
    )
    blocked_leader = client.post(
        "/api/auth/firebase",
        json={"id_token": "mock-valid-firebase-token-1234567890", "account_type": "leader"},
    )
    assert blocked_leader.status_code == 403

    # 5. Verified user registers cleanly as member and accesses /api/auth/me
    member_res = client.post(
        "/api/auth/firebase",
        json={"id_token": "mock-valid-firebase-token-1234567890", "account_type": "member"},
    )
    assert member_res.status_code == 200
    assert member_res.json()["created"] is True
    assert member_res.json()["user"]["role"] == "member"
    assert member_res.json()["user"]["member_code"].startswith("MEM-")

    me_res = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {member_res.json()['access_token']}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "artisan.maya@example.org"

    # 6. Verified buyer registers cleanly as customer
    monkeypatch.setattr(
        auth_api,
        "verify_firebase_id_token",
        lambda _tok: {
            "sub": "uid-buyer-1",
            "email": "buyer.rohan@example.org",
            "email_verified": True,
            "name": "Rohan Kapoor",
        },
    )
    cust_res = client.post(
        "/api/auth/firebase",
        json={
            "id_token": "mock-valid-firebase-token-1234567890",
            "account_type": "customer",
            "organization_name": "Organic Looms Co",
        },
    )
    assert cust_res.status_code == 200
    assert cust_res.json()["user"]["role"] == "customer"
    assert cust_res.json()["user"]["organization_name"] == "Organic Looms Co"
    assert cust_res.json()["user"]["member_id"] is None

    # Restore real exception test sanity
    def _raise_401(_tok):
        raise HTTPException(status_code=401, detail="Expired token")

    monkeypatch.setattr(auth_api, "verify_firebase_id_token", _raise_401)
    assert (
        client.post("/api/auth/firebase", json={"id_token": "expired-token-1234567890"}).status_code
        == 401
    )


def test_vercel_jwt_secret_and_ephemeral_user_rehydration(client: TestClient, monkeypatch):
    from backend.app.core.config import _resolve_jwt_secret
    from backend.app.core.security import create_access_token

    # 1. Deployment-scoped fallback secret is consistent across invocations when VERCEL=1
    monkeypatch.delenv("JWT_SECRET", raising=False)
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("VERCEL_URL", "sahayakshg-platform-demo.vercel.app")
    monkeypatch.setenv("VERCEL_DEPLOYMENT_ID", "dpl_12345")
    s1 = _resolve_jwt_secret()
    s2 = _resolve_jwt_secret()
    assert s1 == s2 and len(s1) == 64

    # 2. Seed group in current container DB, then authenticate with a signed JWT whose user_id
    # was created on another ephemeral container (missing in this DB -> auto re-hydrated)
    client.post("/api/system/seed-demo")
    token = create_access_token(
        user_id=9999,
        role="member",
        group_id=1,
        email="container2.member@example.org",
        full_name="Container Two Member",
    )
    me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "container2.member@example.org"
    assert me_res.json()["role"] == "member"


def test_multi_group_leader_registration_and_add_registered_member(client: TestClient, monkeypatch):
    from backend.app.api import auth as auth_api

    # 1. Bootstrap first SHG group + leader
    leader1_token = _bootstrap_leader(client)
    leader1_me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {leader1_token}"}).json()

    # 2. Register a second SHG Leader & Group via email/password (must succeed even after system initialized)
    leader2_res = client.post(
        "/api/auth/register-leader",
        json={
            "group_name": "Nari Shakti Mahila SHG",
            "village_or_city": "Warangal",
            "state": "Telangana",
            "leader_name": "Sunita Devi",
            "email": "sunita.leader@example.org",
            "phone": "9876500011",
            "password": "Leader2Password@123",
            "preferred_language": "te",
        },
    )
    assert leader2_res.status_code == 201
    leader2_data = leader2_res.json()
    assert leader2_data["user"]["role"] == "leader"
    assert leader2_data["user"]["group_name"] == "Nari Shakti Mahila SHG"
    assert leader2_data["user"]["group_id"] != leader1_me["group_id"]
    leader2_hdr = {"Authorization": f"Bearer {leader2_data['access_token']}"}

    # 3. Register a third SHG Leader & Group via Google Sign-In (Firebase) with group_name
    monkeypatch.setattr(
        auth_api,
        "verify_firebase_id_token",
        lambda _tok: {
            "sub": "uid-google-leader-3",
            "email": "kiran.leader@example.org",
            "email_verified": True,
            "name": "Kiran Kumari",
        },
    )
    leader3_res = client.post(
        "/api/auth/firebase",
        json={
            "id_token": "mock-valid-firebase-token-leader3-12345",
            "account_type": "leader",
            "group_name": "Ujjwala Weavers SHG",
            "village_or_city": "Karimnagar",
            "state": "Telangana",
        },
    )
    assert leader3_res.status_code == 200
    assert leader3_res.json()["user"]["role"] == "leader"
    assert leader3_res.json()["user"]["group_name"] == "Ujjwala Weavers SHG"
    assert leader3_res.json()["user"]["group_id"] not in (leader1_me["group_id"], leader2_data["user"]["group_id"])

    # Public groups endpoint lists created groups
    groups_res = client.get("/api/public/shg-groups")
    assert groups_res.status_code == 200
    group_names = {g["name"] for g in groups_res.json()}
    assert "Nari Shakti Mahila SHG" in group_names
    assert "Ujjwala Weavers SHG" in group_names

    # 4. Member registers independently (initially placed in default group 1)
    mem_reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Padma Rani",
            "phone": "9888811223",
            "email": "padma.member@example.org",
            "password": "MemberPassword@123",
            "preferred_language": "te",
        },
    )
    assert mem_reg.status_code == 201
    mem_tok = mem_reg.json()["access_token"]
    mem_hdr = {"Authorization": f"Bearer {mem_tok}"}
    assert mem_reg.json()["user"]["group_id"] == leader1_me["group_id"]

    # Also register a customer to verify non-members cannot be added into a group
    cust_reg = client.post(
        "/api/auth/register-customer",
        json={
            "full_name": "Buyer One",
            "phone": "9998887776",
            "email": "buyer.only@example.org",
            "password": "BuyerPassword@123",
            "preferred_language": "en",
        },
    )
    assert cust_reg.status_code == 201

    # 5. Leader 2 searches registered member candidates and adds Padma to her SHG group
    cand_res = client.get("/api/members/registered-candidates?search=padma", headers=leader2_hdr)
    assert cand_res.status_code == 200
    cands = cand_res.json()
    assert len(cands) == 1
    assert cands[0]["email"] == "padma.member@example.org"

    add_res = client.post(
        "/api/members/add-registered",
        headers=leader2_hdr,
        json={"user_id": cands[0]["user_id"], "skills": ["Stitching", "Embroidery"], "available_capacity": 140},
    )
    assert add_res.status_code == 200
    added = add_res.json()
    assert added["full_name"] == "Padma Rani"
    assert added["skills"] == ["Stitching", "Embroidery"]
    assert added["available_capacity"] == 140

    # Leader 2 sees Padma in her /api/members directory; Leader 1 does NOT
    l2_members = client.get("/api/members", headers=leader2_hdr).json()
    assert any(m["email"] == "padma.member@example.org" for m in l2_members)
    l1_members = client.get("/api/members", headers={"Authorization": f"Bearer {leader1_token}"}).json()
    assert not any(m["email"] == "padma.member@example.org" for m in l1_members)

    # Padma's own /api/auth/me & notifications reflect her new SHG group
    padma_me = client.get("/api/auth/me", headers=mem_hdr).json()
    assert padma_me["group_id"] == leader2_data["user"]["group_id"]
    assert padma_me["group_name"] == "Nari Shakti Mahila SHG"

    # Re-adding same member returns 409, and trying to add a customer returns 400
    dup_res = client.post(
        "/api/members/add-registered",
        headers=leader2_hdr,
        json={"email": "padma.member@example.org"},
    )
    assert dup_res.status_code == 409

    bad_role_res = client.post(
        "/api/members/add-registered",
        headers=leader2_hdr,
        json={"email": "buyer.only@example.org"},
    )
    assert bad_role_res.status_code == 400

