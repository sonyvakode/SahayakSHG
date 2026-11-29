"""
Training and Evaluation Pipeline for SahayakSHG Order Delivery Risk Model.

Trains a RandomForestClassifier inside a scikit-learn Pipeline on the documented
synthetic dataset and persists both the model artifact and evaluation metrics.
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler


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


def train_and_save() -> dict:
    ml_root = Path(__file__).resolve().parents[1]
    dataset_path = ml_root / "datasets" / "shg_synthetic_orders.csv"
    if not dataset_path.exists():
        from ml.scripts.generate_synthetic_dataset import main as gen_main

        gen_main()

    df = pd.read_csv(dataset_path)
    X = df[FEATURE_COLUMNS]
    y = df["is_delayed"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=180,
                    max_depth=10,
                    min_samples_split=6,
                    min_samples_leaf=3,
                    random_state=42,
                    class_weight="balanced",
                ),
            ),
        ]
    )

    pipeline.fit(X_train, y_train)

    y_pred = pipeline.predict(X_test)
    y_prob = pipeline.predict_proba(X_test)[:, 1]

    clf = pipeline.named_steps["classifier"]
    importances = {
        col: round(float(imp), 4)
        for col, imp in zip(FEATURE_COLUMNS, clf.feature_importances_)
    }
    feature_means = {
        col: round(float(X_train[col].mean()), 4) for col in FEATURE_COLUMNS
    }

    metadata = {
        "model_name": "SahayakSHG Delivery Risk Classifier",
        "model_version": "1.0.0-rf-synthetic",
        "algorithm": "RandomForestClassifier (scikit-learn)",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset_path": str(dataset_path.name),
        "dataset_type": "synthetic",
        "dataset_rows": int(len(df)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "positive_rate": round(float(y.mean()), 4),
        "features": FEATURE_COLUMNS,
        "feature_importances": importances,
        "training_feature_means": feature_means,
        "metrics": {
            "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
            "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
            "f1_score": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y_test, y_prob)), 4),
        },
        "disclaimer": (
            "Model trained on a documented synthetic SHG order dataset for academic "
            "demonstration. Predictions are statistical estimates, not guarantees."
        ),
    }

    models_dir = ml_root / "models"
    models_dir.mkdir(parents=True, exist_ok=True)
    model_path = models_dir / "delivery_risk_model.joblib"
    meta_path = models_dir / "model_metadata.json"

    joblib.dump(pipeline, model_path)
    meta_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    print(f"Saved model to {model_path}")
    print(f"Evaluation metrics: {json.dumps(metadata['metrics'], indent=2)}")
    return metadata


if __name__ == "__main__":
    train_and_save()
