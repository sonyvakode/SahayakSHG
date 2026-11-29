from backend.app.models.entities import Order
from backend.app.services.pricing_service import calculate_pricing_breakdown


def run_pricing_agent(order: Order) -> dict:
    """
    Pricing Agent:
    Validates cost inputs and produces transparent selling price & margin guidance
    using deterministic financial formulas.
    """
    breakdown = calculate_pricing_breakdown(
        material_cost=order.material_cost_per_unit,
        labour_cost=order.labour_cost_per_unit,
        overhead_cost=order.overhead_cost_per_unit,
        additional_cost=order.additional_cost_per_unit,
        quantity=order.quantity,
        markup_percentage=order.markup_percentage,
        custom_selling_price=order.selling_price,
    )

    guidance = []
    if breakdown["below_cost_warning"]:
        guidance.append(
            f"Selling price ₹{breakdown['selling_price_per_unit']:g} is below break-even cost "
            f"(₹{breakdown['total_cost_per_unit']:g}). Raise buyer quote or review costs."
        )
    elif breakdown["low_margin_warning"]:
        guidance.append(
            f"Profit margin is low at {breakdown['profit_margin_pct']}%. Recommended price is "
            f"₹{breakdown['recommended_price_per_unit']:g} per {order.unit}."
        )
    else:
        guidance.append(
            f"Pricing covers ₹{breakdown['total_cost_per_unit']:g} unit cost with a healthy "
            f"{breakdown['profit_margin_pct']}% margin (expected group profit ₹{breakdown['expected_total_profit']:,.0f})."
        )

    if order.payout_rate_per_unit > order.labour_cost_per_unit and order.labour_cost_per_unit > 0:
        guidance.append(
            f"Member piece rate (₹{order.payout_rate_per_unit:g}) exceeds budgeted labour cost "
            f"(₹{order.labour_cost_per_unit:g}); verify net margin before confirming."
        )

    return {
        "agent": "Pricing Agent",
        "order_id": order.id,
        "order_code": order.order_code,
        "pricing": breakdown,
        "payout_rate_per_unit": order.payout_rate_per_unit,
        "guidance": guidance,
    }
