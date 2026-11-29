import json
from sqlalchemy.orm import Session

from backend.app.models.entities import (
    Allocation,
    Earning,
    Order,
    Payout,
    ProductionUpdate,
    QualityInspection,
    ReconciliationRecord,
    User,
)
from backend.app.services.audit_service import record_audit_log


def recalculate_member_order_earning(db: Session, order: Order, member_id: int) -> Earning:
    """
    Deterministic financial earnings calculation.
    Default policy: Member earnings = Accepted units * Agreed payout rate per unit.
    """
    allocation = (
        db.query(Allocation)
        .filter(Allocation.order_id == order.id, Allocation.member_id == member_id)
        .first()
    )
    assigned_units = allocation.assigned_quantity if allocation else 0

    completed_rows = (
        db.query(ProductionUpdate.units_completed)
        .filter(ProductionUpdate.order_id == order.id, ProductionUpdate.member_id == member_id)
        .all()
    )
    completed_units = sum(r[0] for r in completed_rows)

    qi_rows = (
        db.query(QualityInspection.accepted_quantity, QualityInspection.rejected_quantity)
        .filter(QualityInspection.order_id == order.id, QualityInspection.member_id == member_id)
        .all()
    )
    accepted_units = sum(r[0] for r in qi_rows)
    rejected_units = sum(r[1] for r in qi_rows)

    rate = round(float(order.payout_rate_per_unit), 2)
    total_earnings = round(accepted_units * rate, 2)

    earning = (
        db.query(Earning)
        .filter(Earning.order_id == order.id, Earning.member_id == member_id)
        .first()
    )
    if not earning:
        earning = Earning(
            group_id=order.group_id,
            order_id=order.id,
            member_id=member_id,
            assigned_units=assigned_units,
            completed_units=completed_units,
            accepted_units=accepted_units,
            rejected_units=rejected_units,
            rate_per_unit=rate,
            total_earnings=total_earnings,
            payment_status="pending",
        )
        db.add(earning)
        db.flush()
    else:
        earning.assigned_units = assigned_units
        earning.completed_units = completed_units
        earning.accepted_units = accepted_units
        earning.rejected_units = rejected_units
        earning.rate_per_unit = rate
        earning.total_earnings = total_earnings
        # Sync status if payouts exist
        payouts = db.query(Payout).filter(Payout.earning_id == earning.id).all()
        if payouts:
            statuses = {p.status for p in payouts}
            if statuses == {"reconciled"}:
                earning.payment_status = "reconciled"
            elif "paid" in statuses or "reconciled" in statuses:
                earning.payment_status = "paid"
            elif "approved" in statuses:
                earning.payment_status = "approved"
            else:
                earning.payment_status = "pending"

    return earning


def run_order_reconciliation(db: Session, order: Order, actor: User) -> ReconciliationRecord:
    """
    Reconciles accepted quality quantities, calculated earnings, approved payouts,
    and paid payouts for an order. Flags discrepancies and records an immutable snapshot.
    """
    earnings = db.query(Earning).filter(Earning.order_id == order.id).all()
    payouts = db.query(Payout).filter(Payout.order_id == order.id).all()

    total_accepted_units = sum(e.accepted_units for e in earnings)
    expected_total_amount = round(sum(e.accepted_units * e.rate_per_unit for e in earnings), 2)

    total_payout_units = sum(p.accepted_units_snapshot for p in payouts)
    approved_payout_amount = round(
        sum(p.amount for p in payouts if p.status in ("approved", "paid", "reconciled")), 2
    )
    paid_payout_amount = round(
        sum(p.amount for p in payouts if p.status in ("paid", "reconciled")), 2
    )
    total_payout_amount = round(sum(p.amount for p in payouts), 2)

    discrepancy_amount = round(expected_total_amount - total_payout_amount, 2)

    mismatches = []
    for e in earnings:
        member_payouts = [p for p in payouts if p.earning_id == e.id]
        member_payout_sum = round(sum(p.amount for p in member_payouts), 2)
        expected_member = round(e.accepted_units * e.rate_per_unit, 2)
        if abs(expected_member - member_payout_sum) > 0.01:
            mismatches.append(
                {
                    "member_id": e.member_id,
                    "accepted_units": e.accepted_units,
                    "rate": e.rate_per_unit,
                    "expected_amount": expected_member,
                    "payout_records_amount": member_payout_sum,
                    "difference": round(expected_member - member_payout_sum, 2),
                }
            )
        for p in member_payouts:
            if abs(p.amount - round(p.accepted_units_snapshot * p.rate_snapshot, 2)) > 0.01:
                mismatches.append(
                    {
                        "payout_code": p.payout_code,
                        "issue": "Payout amount does not equal accepted_units_snapshot * rate_snapshot",
                    }
                )

    status_label = "matched" if not mismatches and abs(discrepancy_amount) <= 0.01 else "mismatch"

    count = db.query(ReconciliationRecord).count() + 1
    code = f"REC-{order.order_code}-{count:03d}"

    record = ReconciliationRecord(
        group_id=order.group_id,
        reconciliation_code=code,
        order_id=order.id,
        total_accepted_units=total_accepted_units,
        total_payout_units=total_payout_units,
        agreed_rate=round(order.payout_rate_per_unit, 2),
        expected_total_amount=expected_total_amount,
        approved_payout_amount=approved_payout_amount,
        paid_payout_amount=paid_payout_amount,
        discrepancy_amount=discrepancy_amount,
        status=status_label,
        details_json=json.dumps(
            {
                "mismatches": mismatches,
                "earnings_count": len(earnings),
                "payouts_count": len(payouts),
            }
        ),
        reconciled_by_id=actor.id,
    )
    db.add(record)
    db.flush()

    if status_label == "matched":
        for p in payouts:
            if p.status == "paid":
                p.status = "reconciled"
        for e in earnings:
            if e.payment_status == "paid":
                e.payment_status = "reconciled"

    record_audit_log(
        db,
        group_id=order.group_id,
        user=actor,
        action="reconciliation_run",
        entity_type="reconciliation",
        entity_id=record.id,
        new_state={
            "reconciliation_code": code,
            "status": status_label,
            "expected_total_amount": expected_total_amount,
            "discrepancy_amount": discrepancy_amount,
        },
    )
    return record
