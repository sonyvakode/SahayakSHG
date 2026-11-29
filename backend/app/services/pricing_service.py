from typing import Optional


def calculate_pricing_breakdown(
    *,
    material_cost: float,
    labour_cost: float,
    overhead_cost: float,
    additional_cost: float,
    quantity: int,
    markup_percentage: float,
    custom_selling_price: Optional[float] = None,
) -> dict:
    """
    Deterministic pricing calculator (never uses an LLM).
    Distinguishes Markup % ((price - cost) / cost * 100)
    from Profit Margin % ((price - cost) / price * 100).
    """
    total_cost_per_unit = round(material_cost + labour_cost + overhead_cost + additional_cost, 2)
    recommended_price_per_unit = round(total_cost_per_unit * (1.0 + markup_percentage / 100.0), 2)

    effective_selling_price = (
        round(custom_selling_price, 2)
        if custom_selling_price is not None
        else recommended_price_per_unit
    )

    total_order_cost = round(total_cost_per_unit * quantity, 2)
    recommended_order_price = round(recommended_price_per_unit * quantity, 2)
    effective_order_revenue = round(effective_selling_price * quantity, 2)

    expected_profit_per_unit = round(effective_selling_price - total_cost_per_unit, 2)
    expected_total_profit = round(expected_profit_per_unit * quantity, 2)

    # Profit margin = (Selling Price - Cost) / Selling Price * 100
    if effective_selling_price > 0:
        profit_margin_pct = round((expected_profit_per_unit / effective_selling_price) * 100.0, 2)
    else:
        profit_margin_pct = 0.0

    # Actual markup realized from effective selling price
    if total_cost_per_unit > 0:
        realized_markup_pct = round((expected_profit_per_unit / total_cost_per_unit) * 100.0, 2)
    else:
        realized_markup_pct = 0.0

    below_cost_warning = effective_selling_price < total_cost_per_unit
    low_margin_warning = (not below_cost_warning) and profit_margin_pct < 10.0

    return {
        "quantity": quantity,
        "material_cost_per_unit": round(material_cost, 2),
        "labour_cost_per_unit": round(labour_cost, 2),
        "overhead_cost_per_unit": round(overhead_cost, 2),
        "additional_cost_per_unit": round(additional_cost, 2),
        "total_cost_per_unit": total_cost_per_unit,
        "break_even_price_per_unit": total_cost_per_unit,
        "markup_percentage": round(markup_percentage, 2),
        "recommended_price_per_unit": recommended_price_per_unit,
        "selling_price_per_unit": effective_selling_price,
        "total_order_cost": total_order_cost,
        "recommended_order_price": recommended_order_price,
        "effective_order_revenue": effective_order_revenue,
        "expected_profit_per_unit": expected_profit_per_unit,
        "expected_total_profit": expected_total_profit,
        "profit_margin_pct": profit_margin_pct,
        "realized_markup_pct": realized_markup_pct,
        "below_cost_warning": below_cost_warning,
        "low_margin_warning": low_margin_warning,
        "cost_breakdown": {
            "material_total": round(material_cost * quantity, 2),
            "labour_total": round(labour_cost * quantity, 2),
            "overhead_total": round(overhead_cost * quantity, 2),
            "additional_total": round(additional_cost * quantity, 2),
        },
    }
