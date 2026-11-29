"""
Synthetic Dataset Generator for SahayakSHG Delivery Risk Model.

IMPORTANT TRANSPARENCY NOTE:
This script generates a synthetic dataset for academic demonstration and initial
development because no genuine longitudinal SHG order-delay dataset is attached.
Model predictions produced from this dataset must always be labeled as estimates
trained on synthetic data.
"""
from pathlib import Path
import numpy as np
import pandas as pd


FEATURE_COLUMNS = [
    "order_quantity",
    "days_remaining",
    "total_workload",
    "assigned_member_count",
    "avg_member_workload",
    "completion_pct",
    "historical_completion_rate",
    "capacity_utilization",
    "skill_match_score",
    "past_delay_rate",
]


def generate_dataset(n_samples: int = 1500, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)

    order_quantity = rng.integers(50, 1200, size=n_samples)
    days_remaining = rng.integers(1, 45, size=n_samples)
    assigned_member_count = rng.integers(1, 12, size=n_samples)
    completion_pct = np.clip(rng.uniform(0.0, 98.0, size=n_samples), 0.0, 100.0)
    historical_completion_rate = np.clip(rng.normal(0.84, 0.11, size=n_samples), 0.40, 0.99)
    skill_match_score = np.clip(rng.normal(0.80, 0.16, size=n_samples), 0.25, 1.0)
    past_delay_rate = np.clip(rng.beta(2.0, 7.5, size=n_samples), 0.0, 0.75)

    # Total workload across assigned members (including concurrent orders)
    concurrent_factor = rng.uniform(1.0, 2.2, size=n_samples)
    total_workload = np.round(order_quantity * concurrent_factor).astype(int)
    avg_member_workload = np.round(total_workload / assigned_member_count, 2)

    # Capacity per member averages ~140-220 units/cycle
    group_capacity = assigned_member_count * rng.uniform(130.0, 220.0, size=n_samples)
    capacity_utilization = np.clip(total_workload / np.maximum(group_capacity, 1.0), 0.15, 1.65)

    remaining_units = order_quantity * (1.0 - completion_pct / 100.0)
    daily_throughput_needed = remaining_units / np.maximum(days_remaining, 1)
    estimated_daily_capacity = assigned_member_count * 12.0 * historical_completion_rate * skill_match_score
    schedule_pressure = daily_throughput_needed / np.maximum(estimated_daily_capacity, 1.0)

    # Underlying domain risk logit (with stochastic noise)
    risk_logit = (
        1.85 * (schedule_pressure - 1.0)
        + 1.60 * (capacity_utilization - 0.85)
        - 2.10 * (historical_completion_rate - 0.80)
        - 1.35 * (skill_match_score - 0.75)
        + 2.40 * (past_delay_rate - 0.20)
        - 0.03 * (completion_pct - 40.0)
        - 0.06 * (days_remaining - 10.0)
        + rng.normal(0.0, 0.45, size=n_samples)
    )
    prob = 1.0 / (1.0 + np.exp(-risk_logit))
    is_delayed = (prob >= 0.50).astype(int)

    df = pd.DataFrame(
        {
            "order_quantity": order_quantity,
            "days_remaining": days_remaining,
            "total_workload": total_workload,
            "assigned_member_count": assigned_member_count,
            "avg_member_workload": avg_member_workload,
            "completion_pct": np.round(completion_pct, 2),
            "historical_completion_rate": np.round(historical_completion_rate, 3),
            "capacity_utilization": np.round(capacity_utilization, 3),
            "skill_match_score": np.round(skill_match_score, 3),
            "past_delay_rate": np.round(past_delay_rate, 3),
            "is_delayed": is_delayed,
        }
    )
    return df


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    datasets_dir = root / "datasets"
    datasets_dir.mkdir(parents=True, exist_ok=True)
    output_path = datasets_dir / "shg_synthetic_orders.csv"
    df = generate_dataset()
    df.to_csv(output_path, index=False)
    delay_rate = df["is_delayed"].mean() * 100.0
    print(f"Generated {len(df)} synthetic records at {output_path} (delayed rate: {delay_rate:.1f}%)")


if __name__ == "__main__":
    main()
