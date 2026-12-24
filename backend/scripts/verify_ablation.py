"""
Scientific Verification & Dataset Ablation Study on 100% REAL EpiClim/IDSP
outbreak data (Train: 2009-2018 -> Unseen Holdout Test: 2019-2022).

1. Ablation Study: measures incremental ROC-AUC, MAE, and Log-Corr as each
   dataset is fused (Climate -> + LAI & Census Demographics -> + Historical Lags).
2. Biological Sanity Checks: verifies model responds realistically to Cool Winter,
   Dry Heatwave, and Peak Monsoon scenarios.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.metrics import mean_absolute_error, roc_auc_score

from train import engineer_features

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
MODELS_DIR = ROOT / "models"


def run_ablation() -> list[dict[str, object]]:
    raw = pd.read_csv(DATA_DIR / "india_dengue_weekly.csv")
    df = engineer_features(raw)

    subsets = [
        (
            "1. Climate Only (NASA POWER)",
            ["rainfall_mm", "temp_mean_c", "temp_max_c", "humidity_pct",
             "rain_lag1", "rain_lag2", "rain_lag3", "rain_lag4", "rain_roll4",
             "hum_lag1", "hum_lag2", "temp_lag1", "temp_lag2", "week_sin", "week_cos"],
        ),
        (
            "2. + Vegetation (LAI) & Demographics (Census/SEDAC)",
            ["rainfall_mm", "temp_mean_c", "temp_max_c", "humidity_pct", "lai",
             "rain_lag1", "rain_lag2", "rain_lag3", "rain_lag4", "rain_roll4",
             "hum_lag1", "hum_lag2", "temp_lag1", "temp_lag2",
             "pop_density", "urban_pct", "lat", "lon", "week_sin", "week_cos"],
        ),
        (
            "3. Full Fused System (+ Real EpiClim Case Lags)",
            ["rainfall_mm", "temp_mean_c", "temp_max_c", "humidity_pct", "lai",
             "rain_lag1", "rain_lag2", "rain_lag3", "rain_lag4", "rain_roll4",
             "hum_lag1", "hum_lag2", "temp_lag1", "temp_lag2",
             "cases_lag1", "cases_lag2", "cases_roll4",
             "pop_density", "urban_pct", "lat", "lon", "week_sin", "week_cos"],
        ),
    ]

    full_cols = subsets[-1][1]
    labeled = df.dropna(subset=full_cols + ["cases"]).copy()
    train_df = labeled[labeled["year"] <= 2018]
    test_df = labeled[labeled["year"] >= 2019]

    y_train = np.log1p(train_df["cases"].to_numpy(dtype=float))
    w_train = np.where(train_df["cases"].to_numpy(dtype=float) > 0, 3.0, 1.0)
    y_test = test_df["cases"].to_numpy(dtype=float)
    y_bin = (y_test > 0).astype(int)

    results = []
    for label, cols in subsets:
        m = LGBMRegressor(
            n_estimators=260,
            max_depth=5,
            num_leaves=24,
            learning_rate=0.04,
            subsample=0.85,
            colsample_bytree=0.85,
            reg_lambda=2.0,
            random_state=42,
            verbose=-1,
            n_jobs=-1,
        )
        m.fit(train_df[cols], y_train, sample_weight=w_train)
        pred = np.maximum(0.0, np.expm1(np.clip(m.predict(test_df[cols]), 0.0, 9.5)))
        auc = float(roc_auc_score(y_bin, pred))
        mae = float(mean_absolute_error(y_test, pred))
        corr = float(np.corrcoef(np.log1p(y_test), np.log1p(pred))[0, 1])
        results.append({
            "configuration": label,
            "features": len(cols),
            "roc_auc": round(auc, 4),
            "mae": round(mae, 2),
            "log_corr": round(corr, 4),
        })
        print(f"  {label:52s} | Feat={len(cols):2d} | ROC-AUC={auc:.4f} | MAE={mae:5.2f} | Log-Corr={corr:.4f}")
    return results


def run_biological_sanity() -> list[dict[str, object]]:
    bundle = joblib.load(MODELS_DIR / "dengue_model_bundle.joblib")
    model = bundle["best_model"]
    cols = bundle["feature_columns"]

    # Test on Maharashtra (highest real EpiClim outbreak volume)
    scenarios = [
        ("Cool Winter (Jan, 16°C, 2mm rain)", 3, 2.0, 2.0, 16.0, 52.0, 0.0),
        ("Dry Heatwave (May, 39°C, 3mm rain)", 20, 3.0, 2.0, 39.0, 30.0, 1.0),
        ("Peak Monsoon (Sep, 28°C, 190mm 2w-lag rain, 85% RH)", 38, 140.0, 190.0, 28.0, 85.0, 45.0),
    ]
    checks = []
    for name, woy, rain, rain_l2, temp, hum, prev_c in scenarios:
        ang = 2.0 * math.pi * woy / 52.0
        row = pd.DataFrame([{
            "rainfall_mm": rain, "temp_mean_c": temp, "temp_max_c": temp + 4.5,
            "humidity_pct": hum, "lai": 22.0,
            "rain_lag1": (rain + rain_l2) / 2.0, "rain_lag2": rain_l2,
            "rain_lag3": rain_l2 * 0.9, "rain_lag4": rain_l2 * 0.8,
            "rain_roll4": rain + rain_l2 * 2.7,
            "hum_lag1": hum, "hum_lag2": max(15.0, hum - 2.0),
            "temp_lag1": temp, "temp_lag2": temp,
            "cases_lag1": prev_c, "cases_lag2": prev_c * 0.9, "cases_roll4": prev_c * 0.85,
            "pop_density": 365.0, "urban_pct": 45.2, "lat": 19.0760, "lon": 72.8777,
            "week_sin": math.sin(ang), "week_cos": math.cos(ang),
        }])[cols]
        pred = float(np.expm1(max(0.0, model.predict(row)[0])))
        checks.append({"scenario": name, "predicted_cases": round(pred, 1)})
        print(f"  [Sanity] {name:55s} -> {pred:6.1f} predicted cases")
    return checks


def main() -> None:
    print("=== DATASET ABLATION STUDY (100% REAL 2019-2022 HOLDOUT) ===")
    ablation = run_ablation()
    print("\n=== BIOLOGICAL SANITY CHECKS (MAHARASHTRA) ===")
    sanity = run_biological_sanity()
    out = {"ablation_study": ablation, "biological_sanity": sanity}
    (MODELS_DIR / "ablation_report.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"\nSaved verification report to {MODELS_DIR / 'ablation_report.json'}")


if __name__ == "__main__":
    main()
