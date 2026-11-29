from sqlalchemy.orm import Session

from backend.app.models.entities import Earning, Order, Payout


def run_earnings_payout_agent(db: Session, order: Order, lang: str = "en") -> dict:
    """
    Earnings and Payout Agent:
    Computes deterministic accepted-unit payouts (accepted_units * payout_rate_per_unit),
    tracks approval and disbursement state, and builds multilingual audio briefs.
    """
    earnings = db.query(Earning).filter(Earning.order_id == order.id).all()
    payouts = db.query(Payout).filter(Payout.order_id == order.id).all()

    total_accepted = sum(e.accepted_units for e in earnings)
    total_amount = round(sum(e.accepted_units * e.rate_per_unit for e in earnings), 2)
    pending_amount = round(sum(e.total_earnings for e in earnings if e.payment_status == "pending"), 2)
    approved_amount = round(sum(p.amount for p in payouts if p.status == "approved"), 2)
    paid_amount = round(sum(p.amount for p in payouts if p.status in ("paid", "reconciled")), 2)

    payout_total = round(sum(p.amount for p in payouts), 2)
    reconciliation_needed = total_amount > 0 and abs(total_amount - payout_total) > 0.01

    if lang == "hi":
        brief = (
            f"ऑर्डर {order.order_code} ({order.product_name}) के लिए {total_accepted} स्वीकृत {order.unit} की "
            f"कुल समूह कमाई {total_amount:,.0f} रुपये है।"
        )
    elif lang == "te":
        brief = (
            f"ఆర్డర్ {order.order_code} ({order.product_name}) కోసం {total_accepted} ఆమోదించబడిన {order.unit} కు "
            f"మొత్తం సమూహ చెల్లింపు {total_amount:,.0f} రూపాయలు."
        )
    elif lang == "kn":
        brief = (
            f"ಆರ್ಡರ್ {order.order_code} ({order.product_name}) ಗಾಗಿ {total_accepted} ಅಂಗೀಕೃತ {order.unit} ಗೆ "
            f"ಒಟ್ಟು ಗುಂಪು ಪಾವತಿ {total_amount:,.0f} ರೂಪಾಯಿಗಳು."
        )
    else:
        brief = (
            f"Order {order.order_code} ({order.product_name}) has {total_accepted} accepted {order.unit} "
            f"totaling ₹{total_amount:,.0f} in calculated member earnings."
        )

    return {
        "agent": "Earnings and Payout Agent",
        "order_id": order.id,
        "total_accepted_pieces": total_accepted,
        "rate_per_unit": order.payout_rate_per_unit,
        "total_group_payout": total_amount,
        "pending_amount": pending_amount,
        "approved_amount": approved_amount,
        "paid_amount": paid_amount,
        "reconciliation_needed": reconciliation_needed,
        "audio_brief": {"language": lang, "text": brief},
    }
