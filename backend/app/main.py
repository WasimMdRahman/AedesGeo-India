"""
FastAPI Backend for AedesGeo India — Geospatial Dengue Outbreak Surveillance & Forecast System.
Integrates trained ML models (XGBoost, LightGBM, Random Forest), SHAP explainability,
NASA POWER historical climate data, and live Open-Meteo forecasts.
"""

from __future__ import annotations

import io
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import requests
import shap
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
MODELS_DIR = ROOT / "models"

app = FastAPI(
    title="AedesGeo India — Dengue Outbreak Prediction API",
    version="1.0.0",
    description="Geospatial AI surveillance API combining NASA POWER climate history, Open-Meteo live forecasts, Census population density, and NCVBDC-calibrated dengue models.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AppState:
    df: pd.DataFrame | None = None
    feat_df: pd.DataFrame | None = None
    states_meta: dict[str, dict[str, Any]] = {}
    dataset_summary: dict[str, Any] = {}
    eval_report: dict[str, Any] = {}
    bundle: dict[str, Any] = {}
    explainer: Any = None
    forecast_explainer: Any = None
    live_weather_cache: dict[str, Any] = {}
    live_weather_ts: float = 0.0
    forecast_2027_cache: dict[str, pd.DataFrame] = {}
    epiclim_districts: dict[str, Any] = {}
    city_cache: dict[str, tuple[float, dict[str, Any]]] = {}
    overview_cache: dict[tuple[Any, ...], dict[str, Any]] = {}
    state_dfs: dict[str, pd.DataFrame] = {}
    available_real_years: list[int] = []
    pred_thresholds: dict[str, float] = {"p50": 0.4, "p75": 1.2, "p90": 3.0, "max": 12.0}


STATE = AppState()
LIVE_CACHE_TTL = 1800.0  # 30 minutes


def engineer_features_df(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    out["week_start"] = pd.to_datetime(out["week_start"])
    out = out.sort_values(["state_code", "week_start"]).reset_index(drop=True)
    g = out.groupby("state_code", group_keys=False)
    for lag in (1, 2, 3, 4):
        out[f"rain_lag{lag}"] = g["rainfall_mm"].shift(lag)
    out["rain_roll4"] = g["rainfall_mm"].transform(lambda s: s.shift(1).rolling(4, min_periods=1).sum())
    for lag in (1, 2):
        out[f"hum_lag{lag}"] = g["humidity_pct"].shift(lag)
        out[f"temp_lag{lag}"] = g["temp_mean_c"].shift(lag)
        out[f"cases_lag{lag}"] = g["cases"].shift(lag)
    out["cases_roll4"] = g["cases"].transform(lambda s: s.shift(1).rolling(4, min_periods=1).mean())
    if "lai" not in out.columns:
        out["lai"] = 18.0
    else:
        out["lai"] = out["lai"].fillna(18.0)

    # For out-of-sample climate years (2000-2008, 2023-2026) where EpiClim has no observed cases,
    # fill lagged-case features using each state's real 2009-2022 seasonal week mean (zero fabricated targets!)
    real_only = out.dropna(subset=["cases"])
    seasonal_ref = real_only.groupby(["state_code", "week_of_year"])["cases"].mean().to_dict()
    fallback_lag = [
        float(seasonal_ref.get((sc, int(w)), 2.0))
        for sc, w in zip(out["state_code"], out["week_of_year"])
    ]
    fb_series = pd.Series(fallback_lag, index=out.index)
    for col in ("cases_lag1", "cases_lag2", "cases_roll4"):
        out[col] = out[col].fillna(fb_series)

    angle = 2.0 * math.pi * out["week_of_year"] / 52.0
    out["week_sin"] = np.sin(angle)
    out["week_cos"] = np.cos(angle)
    return out


def classify_risk(cases: float, meta: dict[str, Any], use_model_scale: bool = False) -> tuple[str, int]:
    if use_model_scale:
        # Calibrated against upper empirical prediction percentiles on real 2009-2022 data
        p50 = max(0.75, float(STATE.pred_thresholds.get("p50", 0.75)))
        p75 = max(1.80, float(STATE.pred_thresholds.get("p75", 1.80)))
        p90 = max(4.00, float(STATE.pred_thresholds.get("p90", 4.00)))
        max_c = max(p90 * 4.0, float(STATE.pred_thresholds.get("max", 35.0)))
    else:
        p50 = max(4.0, float(meta.get("p50_cases", 12.0)))
        p75 = max(12.0, float(meta.get("p75_cases", 35.0)))
        p90 = max(25.0, float(meta.get("p90_cases", 85.0)))
        max_c = max(p90 * 1.35, float(meta.get("max_weekly_cases", 150.0)))

    if cases >= p90:
        tier = "Critical"
        score = min(99, int(80 + 19 * min(1.0, (cases - p90) / max(0.5, max_c - p90))))
    elif cases >= p75:
        tier = "High"
        score = int(60 + 19 * (cases - p75) / max(0.2, p90 - p75))
    elif cases >= p50:
        tier = "Moderate"
        score = int(35 + 24 * (cases - p50) / max(0.1, p75 - p50))
    else:
        tier = "Low"
        score = max(5, int(34 * cases / max(0.1, p50)))
    return tier, score


def load_artifacts() -> None:
    csv_path = DATA_DIR / "india_dengue_weekly.csv"
    meta_path = DATA_DIR / "india_states_meta.json"
    summary_path = DATA_DIR / "dataset_summary.json"
    bundle_path = MODELS_DIR / "dengue_model_bundle.joblib"
    report_path = MODELS_DIR / "evaluation_report.json"

    if not (csv_path.exists() and bundle_path.exists()):
        raise RuntimeError("Data or trained model bundle missing. Run fetch_and_build_dataset.py and train.py first.")

    STATE.df = pd.read_csv(csv_path)
    STATE.feat_df = engineer_features_df(STATE.df)
    meta_list = json.loads(meta_path.read_text(encoding="utf-8"))
    STATE.states_meta = {m["code"]: m for m in meta_list}
    STATE.dataset_summary = json.loads(summary_path.read_text(encoding="utf-8")) if summary_path.exists() else {}
    STATE.eval_report = json.loads(report_path.read_text(encoding="utf-8")) if report_path.exists() else {}
    STATE.bundle = joblib.load(bundle_path)
    STATE.explainer = shap.TreeExplainer(STATE.bundle["best_model"])
    f_model = STATE.bundle.get("forecast_model", STATE.bundle["best_model"])
    STATE.forecast_explainer = shap.TreeExplainer(f_model)
    STATE.forecast_2027_cache = {}
    STATE.overview_cache = {}
    epiclim_path = DATA_DIR / "epiclim_dengue_districts.json"
    STATE.epiclim_districts = json.loads(epiclim_path.read_text(encoding="utf-8")) if epiclim_path.exists() else {}

    # Pre-index per-state DataFrames once at startup (avoids copying 40k rows per request)
    valid_df = STATE.feat_df.dropna(subset=STATE.bundle["feature_columns"])
    STATE.state_dfs = {
        str(code): grp.sort_values("week_start").reset_index(drop=True)
        for code, grp in valid_df.groupby("state_code")
    }
    STATE.available_real_years = sorted(int(y) for y in valid_df[valid_df["cases"].notna()]["year"].unique().tolist())

    # Calibrate empirical risk percentiles from the model's real 2009-2022 predictions
    real_rows = valid_df[valid_df["cases"].notna()]
    if not real_rows.empty:
        real_preds = np.maximum(0.0, np.expm1(f_model.predict(real_rows[STATE.bundle["feature_columns"]].astype(float))))
        STATE.pred_thresholds = {
            "p50": float(np.percentile(real_preds, 55)),
            "p75": float(np.percentile(real_preds, 78)),
            "p90": float(np.percentile(real_preds, 91)),
            "max": float(np.percentile(real_preds, 99)),
        }


def build_gov_response(risk_level: str, predicted_cases: int) -> dict[str, Any]:
    """Official Government of India (NCVBDC / IDSP / NHM) tiered response protocol & resource estimate."""
    beds = max(2, int(round(predicted_cases * 0.12)))
    ns1_kits = max(25, int(round(predicted_cases * 3.5)))
    platelets = max(2, int(round(predicted_cases * 0.05)))
    fogging_teams = max(1, int(round(predicted_cases / 65.0)))

    protocols: dict[str, dict[str, Any]] = {
        "Low": {
            "program": "NCVBDC Routine Surveillance",
            "alert_code": "LEVEL-1 · WATCH",
            "actions": [
                "Weekly 'Dry Day' community source-reduction campaign (NCVBDC)",
                "Routine sentinel hospital fever & NS1 reporting via IDSP-IHIP portal",
                "Maintain baseline municipal larval index monitoring (House Index < 5%)",
            ],
        },
        "Moderate": {
            "program": "NCVBDC Vector Control & Larviciding",
            "alert_code": "LEVEL-2 · ADVISORY",
            "actions": [
                "Deploy Temephos / Bti larviciding in stagnant urban water bodies",
                "Conduct house-to-house larval surveys in high-density wards",
                "Pre-position NS1 & IgM ELISA diagnostic kits at district CHCs/PHCs",
            ],
        },
        "High": {
            "program": "IDSP Rapid Response & Targeted Fogging",
            "alert_code": "LEVEL-3 · OUTBREAK ALERT",
            "actions": [
                "Activate IDSP District Rapid Response Teams (RRT) in hotspot wards",
                "Initiate targeted thermal / ULV pyrethrum fogging around case clusters",
                "Issue NHM hospital readiness directive for fever triage & platelet reserves",
            ],
        },
        "Critical": {
            "program": "NHM Emergency Outbreak Response",
            "alert_code": "LEVEL-4 · EMERGENCY",
            "actions": [
                "Activate State NHM Emergency Operations Center & dedicated dengue wards",
                "Daily municipal ULV fogging + inter-departmental water/sanitation task force",
                "Mandatory blood-bank platelet reserve audit & daily IDSP public health bulletins",
            ],
        },
    }
    proto = protocols.get(risk_level, protocols["Low"])
    return {
        "program": proto["program"],
        "alert_code": proto["alert_code"],
        "actions": proto["actions"],
        "resources": {
            "hospital_beds": beds,
            "ns1_test_kits": ns1_kits,
            "platelet_units": platelets,
            "fogging_teams": fogging_teams,
        },
    }


SCENARIO_FACTORS: dict[str, dict[str, Any]] = {
    "normal": {
        "label": "Normal 2027 Monsoon (10-Yr Climatology)",
        "rain_mult": 1.0,
        "temp_delta": 0.15,
        "hum_delta": 0.0,
    },
    "lanina": {
        "label": "La Niña · Heavy Monsoon 2027 (+25% Rain)",
        "rain_mult": 1.25,
        "temp_delta": -0.35,
        "hum_delta": 4.5,
    },
    "elnino": {
        "label": "El Niño · Weak Monsoon 2027 (-22% Rain)",
        "rain_mult": 0.78,
        "temp_delta": 1.2,
        "hum_delta": -5.0,
    },
}


def get_2027_forecast_df(scenario: str) -> pd.DataFrame:
    """Autoregressively roll forward all 52 weeks of 2027 in 52 vectorized batches (29 states/week)."""
    sc_key = scenario if scenario in SCENARIO_FACTORS else "normal"
    if sc_key in STATE.forecast_2027_cache:
        return STATE.forecast_2027_cache[sc_key]

    if STATE.feat_df is None:
        raise RuntimeError("Dataset not loaded")

    cfg = SCENARIO_FACTORS[sc_key]
    f_model = STATE.bundle.get("forecast_model", STATE.bundle["best_model"])
    cols = STATE.bundle["feature_columns"]
    recent_10y = STATE.feat_df[STATE.feat_df["year"] >= 2017]

    clim = (
        recent_10y.groupby(["state_code", "week_of_year"], as_index=False)
        .agg(
            rainfall_mm=("rainfall_mm", "mean"),
            temp_mean_c=("temp_mean_c", "mean"),
            temp_max_c=("temp_max_c", "mean"),
            humidity_pct=("humidity_pct", "mean"),
        )
    )
    clim_lookup: dict[tuple[str, int], tuple[float, float, float, float]] = {
        (str(r["state_code"]), int(r["week_of_year"])): (
            float(r["rainfall_mm"]),
            float(r["temp_mean_c"]),
            float(r["temp_max_c"]),
            float(r["humidity_pct"]),
        )
        for _, r in clim.iterrows()
    }

    codes = list(STATE.states_meta.keys())
    buffers: dict[str, dict[str, Any]] = {}
    for code in codes:
        meta = STATE.states_meta[code]
        st_hist = STATE.state_dfs.get(code)
        if st_hist is None or st_hist.empty:
            continue
        real_st = st_hist[st_hist["cases"].notna()]
        woy_mean = real_st.groupby("week_of_year")["cases"].mean().to_dict() if not real_st.empty else {}
        buffers[code] = {
            "meta": meta,
            "rain": list(st_hist["rainfall_mm"].tail(4).astype(float).values),
            "hum": list(st_hist["humidity_pct"].tail(2).astype(float).values),
            "temp": list(st_hist["temp_mean_c"].tail(2).astype(float).values),
            "cases": [float(woy_mean.get(w, 0.5)) for w in (49, 50, 51, 52)],
            "woy_mean": woy_mean,
            "lai": float(meta.get("mean_lai", 18.0)),
        }

    weeks_2027 = pd.date_range("2027-01-04", "2027-12-27", freq="W-MON")
    all_rows: list[dict[str, Any]] = []
    active_codes = list(buffers.keys())

    for dt in weeks_2027:
        woy = int(dt.isocalendar().week)
        clim_woy = min(52, max(1, woy))
        angle = 2.0 * math.pi * woy / 52.0
        w_sin, w_cos = math.sin(angle), math.cos(angle)
        w_str = dt.strftime("%Y-%m-%d")

        week_feats: list[dict[str, Any]] = []
        for code in active_codes:
            b = buffers[code]
            meta = b["meta"]
            c_rain, c_temp, c_tmax, c_hum = clim_lookup.get((code, clim_woy), (25.0, 27.0, 32.0, 68.0))
            rain = max(0.0, c_rain * cfg["rain_mult"])
            temp = c_temp + cfg["temp_delta"]
            temp_max = c_tmax + cfg["temp_delta"]
            hum = min(98.0, max(15.0, c_hum + cfg["hum_delta"]))

            seasonal_prior = float(b["woy_mean"].get(clim_woy, 0.5)) * (0.7 + 0.3 * cfg["rain_mult"])
            eff_lag1 = 0.55 * b["cases"][-1] + 0.45 * seasonal_prior
            eff_lag2 = 0.55 * b["cases"][-2] + 0.45 * float(b["woy_mean"].get(max(1, clim_woy - 1), seasonal_prior))
            eff_roll4 = 0.55 * float(np.mean(b["cases"][-4:])) + 0.45 * seasonal_prior

            week_feats.append(
                {
                    "rainfall_mm": rain,
                    "temp_mean_c": temp,
                    "temp_max_c": temp_max,
                    "humidity_pct": hum,
                    "lai": b["lai"],
                    "rain_lag1": b["rain"][-1],
                    "rain_lag2": b["rain"][-2],
                    "rain_lag3": b["rain"][-3],
                    "rain_lag4": b["rain"][-4],
                    "rain_roll4": sum(b["rain"][-4:]),
                    "hum_lag1": b["hum"][-1],
                    "hum_lag2": b["hum"][-2],
                    "temp_lag1": b["temp"][-1],
                    "temp_lag2": b["temp"][-2],
                    "cases_lag1": eff_lag1,
                    "cases_lag2": eff_lag2,
                    "cases_roll4": eff_roll4,
                    "pop_density": float(meta["pop_density"]),
                    "urban_pct": float(meta["urban_pct"]),
                    "lat": float(meta["lat"]),
                    "lon": float(meta["lon"]),
                    "week_sin": w_sin,
                    "week_cos": w_cos,
                }
            )

        # Single vectorized batch prediction for all 29 states this week!
        X_batch = pd.DataFrame(week_feats)[cols].astype(float)
        preds_batch = np.maximum(0.0, np.expm1(f_model.predict(X_batch)))

        for code, feat, pred_c in zip(active_codes, week_feats, preds_batch):
            pred_val = float(pred_c)
            all_rows.append(
                {
                    "state_code": code,
                    "week_start": dt,
                    "week_str": w_str,
                    "predicted_cases": pred_val,
                    **feat,
                }
            )
            b = buffers[code]
            b["rain"].append(feat["rainfall_mm"])
            b["hum"].append(feat["humidity_pct"])
            b["temp"].append(feat["temp_mean_c"])
            b["cases"].append(pred_val)

    out_df = pd.DataFrame(all_rows)
    out_df["month"] = out_df["week_start"].dt.month
    STATE.forecast_2027_cache[sc_key] = out_df
    return out_df


@app.on_event("startup")
def on_startup() -> None:
    load_artifacts()


def predict_with_shap(feature_row: pd.DataFrame, model_name: str | None = None) -> tuple[float, list[dict[str, Any]]]:
    cols = STATE.bundle["feature_columns"]
    labels = STATE.bundle["feature_labels"]
    X = feature_row[cols].astype(float)

    if model_name and model_name in STATE.bundle["models"]:
        model = STATE.bundle["models"][model_name]
        if model_name == STATE.bundle["best_model_name"]:
            explainer = STATE.explainer
        else:
            try:
                explainer = shap.TreeExplainer(model)
            except Exception:
                # Non-tree models (MLP Neural Network, Ridge) use production TreeSHAP attribution
                explainer = STATE.explainer
    else:
        model = STATE.bundle["best_model"]
        explainer = STATE.explainer

    pred_log = float(model.predict(X)[0])
    pred_cases = max(0.0, float(np.expm1(pred_log)))

    sv = explainer.shap_values(X)
    vals = sv[0] if getattr(sv, "ndim", 1) == 2 else sv
    drivers = sorted(
        [
            {
                "feature": col,
                "label": labels.get(col, col),
                "value": round(float(X.iloc[0][col]), 2),
                "shap_impact": round(float(v), 4),
                "direction": "increases" if float(v) >= 0 else "decreases",
            }
            for col, v in zip(cols, vals)
        ],
        key=lambda d: abs(d["shap_impact"]),
        reverse=True,
    )
    return pred_cases, drivers


def fetch_open_meteo_for_state(meta: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """Fetch 7-day live weather forecast from Open-Meteo (free, no API key)."""
    url = "https://api.open-meteo.com/v1/forecast"
    params = {
        "latitude": meta["lat"],
        "longitude": meta["lon"],
        "daily": "temperature_2m_mean,temperature_2m_max,precipitation_sum,relative_humidity_2m_mean",
        "forecast_days": 7,
        "timezone": "Asia/Kolkata",
    }
    try:
        r = requests.get(url, params=params, timeout=10)
        r.raise_for_status()
        daily = r.json().get("daily", {})
        rain = float(np.nansum(daily.get("precipitation_sum", [0.0])))
        t_mean = float(np.nanmean(daily.get("temperature_2m_mean", [27.0])))
        t_max = float(np.nanmax(daily.get("temperature_2m_max", [32.0])))
        hum = float(np.nanmean(daily.get("relative_humidity_2m_mean", [65.0])))
        return meta["code"], {
            "rainfall_mm": round(rain, 1),
            "temp_mean_c": round(t_mean, 1),
            "temp_max_c": round(t_max, 1),
            "humidity_pct": round(hum, 1),
            "source": "Open-Meteo Live 7-Day Forecast",
        }
    except Exception:
        return meta["code"], {"source": "Cached Climatology Fallback"}


def get_live_weather_all() -> dict[str, dict[str, Any]]:
    """Fetch 7-day live weather for all 29 states in ONE batched Open-Meteo request (avoids cloud IP rate limits)."""
    now = time.time()
    if STATE.live_weather_cache and (now - STATE.live_weather_ts) < LIVE_CACHE_TTL:
        return STATE.live_weather_cache

    metas = list(STATE.states_meta.values())
    lats = ",".join(str(m["lat"]) for m in metas)
    lons = ",".join(str(m["lon"]) for m in metas)
    results: dict[str, dict[str, Any]] = {}

    try:
        r = requests.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": lats,
                "longitude": lons,
                "daily": "temperature_2m_mean,temperature_2m_max,precipitation_sum,relative_humidity_2m_mean",
                "forecast_days": 7,
                "timezone": "Asia/Kolkata",
            },
            timeout=18,
        )
        r.raise_for_status()
        payload = r.json()
        items = payload if isinstance(payload, list) else [payload]
        for meta, item in zip(metas, items):
            daily = item.get("daily", {})
            results[meta["code"]] = {
                "rainfall_mm": round(float(np.nansum(daily.get("precipitation_sum", [0.0]))), 1),
                "temp_mean_c": round(float(np.nanmean(daily.get("temperature_2m_mean", [27.0]))), 1),
                "temp_max_c": round(float(np.nanmax(daily.get("temperature_2m_max", [32.0]))), 1),
                "humidity_pct": round(float(np.nanmean(daily.get("relative_humidity_2m_mean", [65.0]))), 1),
                "source": "Open-Meteo Live 7-Day Forecast",
            }
    except Exception:
        for meta in metas:
            results[meta["code"]] = {"source": "NASA POWER Regional Baseline"}

    STATE.live_weather_cache = results
    STATE.live_weather_ts = now
    return results


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "best_model": STATE.bundle.get("best_model_name"),
        "available_models": list(STATE.bundle.get("models", {}).keys()),
        "states_covered": len(STATE.states_meta),
        "dataset_summary": STATE.dataset_summary,
    }


MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


@app.get("/api/overview")
def overview(
    mode: str = Query("forecast2027", pattern="^(historical|live|forecast2027)$"),
    granularity: str = Query("monthly", pattern="^(monthly|weekly)$"),
    year: int | None = Query(None, description="Calendar year (2009-2022 for historical)"),
    month: int | None = Query(None, ge=1, le=12, description="Month 1-12 when granularity=monthly"),
    week: str | None = Query(None, description="ISO date YYYY-MM-DD when granularity=weekly"),
    scenario: str = Query("normal", pattern="^(normal|lanina|elnino)$"),
) -> dict[str, Any]:
    if STATE.feat_df is None:
        raise HTTPException(status_code=503, detail="Dataset not loaded")

    eff_gran = "weekly" if mode == "live" else granularity
    selected_month = month if month is not None else 9  # September monsoon peak default
    cache_key = (mode, eff_gran, year, selected_month, week, scenario)
    if mode != "live" and cache_key in STATE.overview_cache:
        return STATE.overview_cache[cache_key]

    available_years = STATE.available_real_years
    cols = STATE.bundle["feature_columns"]

    if mode == "forecast2027":
        f_df = get_2027_forecast_df(scenario)
        available_weeks = sorted(f_df["week_str"].unique().tolist())
        sep_weeks = [w for w in available_weeks if "-09-" in w]
        default_week = sep_weeks[len(sep_weeks) // 2] if sep_weeks else available_weeks[-1]
        selected_week = week if (week and week in available_weeks) else default_week
        selected_year = 2027
        live_weather = {}
    else:
        if week and week[:4].isdigit() and int(week[:4]) in available_years:
            selected_year = int(week[:4])
        else:
            selected_year = year if (year in available_years) else (2019 if 2019 in available_years else available_years[-1])

        sample_st = next(iter(STATE.state_dfs.values()))
        yr_rows = sample_st[(sample_st["year"] == selected_year) & sample_st["cases"].notna()]
        available_weeks = sorted(yr_rows["week_start"].dt.strftime("%Y-%m-%d").unique().tolist())
        sep_weeks = [w for w in available_weeks if "-09-" in w]
        default_week = sep_weeks[len(sep_weeks) // 2] if sep_weeks else (available_weeks[-1] if available_weeks else f"{selected_year}-09-16")
        selected_week = week if (week and week in available_weeks) else default_week
        live_weather = get_live_weather_all() if mode == "live" else {}

    rows_out: list[dict[str, Any]] = []
    labels = STATE.bundle["feature_labels"]

    for code, meta in STATE.states_meta.items():
        st_df = STATE.state_dfs.get(code)
        if st_df is None or st_df.empty:
            continue

        if mode == "forecast2027":
            if eff_gran == "monthly":
                m_rows = f_df[(f_df["state_code"] == code) & (f_df["month"] == selected_month)]
                if m_rows.empty:
                    m_rows = f_df[f_df["state_code"] == code].iloc[-4:]
                pred_cases_total = float(m_rows["predicted_cases"].sum())
                peak_weekly_pred = float(m_rows["predicted_cases"].max())
                rep_row = m_rows.loc[[m_rows["predicted_cases"].idxmax()]]
                rain_val = float(m_rows["rainfall_mm"].sum())
                rain_lag2_val = float(m_rows["rain_lag2"].mean())
                temp_val = float(m_rows["temp_mean_c"].mean())
                temp_max_val = float(m_rows["temp_max_c"].max())
                hum_val = float(m_rows["humidity_pct"].mean())
            else:
                f_row = f_df[(f_df["state_code"] == code) & (f_df["week_str"] == selected_week)]
                rep_row = f_row.iloc[-1:].copy() if not f_row.empty else f_df[f_df["state_code"] == code].iloc[-1:].copy()
                pred_cases_total = float(rep_row["predicted_cases"].iloc[0])
                peak_weekly_pred = pred_cases_total
                rain_val = float(rep_row["rainfall_mm"].iloc[0])
                rain_lag2_val = float(rep_row["rain_lag2"].iloc[0])
                temp_val = float(rep_row["temp_mean_c"].iloc[0])
                temp_max_val = float(rep_row["temp_max_c"].iloc[0])
                hum_val = float(rep_row["humidity_pct"].iloc[0])

            weather_source = SCENARIO_FACTORS[scenario]["label"]
            actual_cases = None
            X_one = rep_row[cols].astype(float)
            sv = STATE.forecast_explainer.shap_values(X_one)
            vals = sv[0] if getattr(sv, "ndim", 1) == 2 else sv
            drivers = sorted(
                [
                    {
                        "feature": col,
                        "label": labels.get(col, col),
                        "value": round(float(X_one.iloc[0][col]), 2),
                        "shap_impact": round(float(v), 4),
                        "direction": "increases" if float(v) >= 0 else "decreases",
                    }
                    for col, v in zip(cols, vals)
                ],
                key=lambda d: abs(d["shap_impact"]),
                reverse=True,
            )
            risk_level, risk_score = classify_risk(peak_weekly_pred, meta, use_model_scale=True)
            pred_int = int(round(pred_cases_total))
            gov_response = build_gov_response(risk_level, pred_int)

        elif mode == "live":
            base_row = st_df.iloc[-1:].copy()
            lw = live_weather.get(code, {})
            if "rainfall_mm" in lw:
                base_row["rainfall_mm"] = lw["rainfall_mm"]
                base_row["temp_mean_c"] = lw["temp_mean_c"]
                base_row["temp_max_c"] = lw["temp_max_c"]
                base_row["humidity_pct"] = lw["humidity_pct"]
                base_row["rain_lag1"] = st_df.iloc[-1]["rainfall_mm"]
                base_row["rain_lag2"] = st_df.iloc[-2]["rainfall_mm"] if len(st_df) > 1 else lw["rainfall_mm"]
                base_row["rain_lag3"] = st_df.iloc[-3]["rainfall_mm"] if len(st_df) > 2 else lw["rainfall_mm"]
                base_row["rain_lag4"] = st_df.iloc[-4]["rainfall_mm"] if len(st_df) > 3 else lw["rainfall_mm"]
                base_row["cases_lag1"] = st_df.iloc[-1]["cases_roll4"]
                base_row["cases_lag2"] = st_df.iloc[-2]["cases_roll4"] if len(st_df) > 1 else st_df.iloc[-1]["cases_roll4"]
                now_week = pd.Timestamp.now().isocalendar().week
                base_row["week_sin"] = math.sin(2.0 * math.pi * now_week / 52.0)
                base_row["week_cos"] = math.cos(2.0 * math.pi * now_week / 52.0)
            weather_source = lw.get("source", "NASA POWER Regional Baseline")
            actual_cases = None
            pred_cases, drivers = predict_with_shap(base_row[cols])
            risk_level, risk_score = classify_risk(pred_cases, meta, use_model_scale=True)
            pred_int = int(round(pred_cases))
            gov_response = build_gov_response(risk_level, pred_int)
            r0 = base_row.iloc[0]
            rain_val, rain_lag2_val = float(r0["rainfall_mm"]), float(r0["rain_lag2"])
            temp_val, temp_max_val, hum_val = float(r0["temp_mean_c"]), float(r0["temp_max_c"]), float(r0["humidity_pct"])

        else:
            st_yr = st_df[(st_df["year"] == selected_year) & st_df["cases"].notna()]
            if eff_gran == "monthly":
                m_rows = st_yr[st_yr["month"] == selected_month]
                if m_rows.empty:
                    m_rows = st_yr.tail(4)
                actual_cases = int(round(float(m_rows["cases"].sum())))
                peak_actual = float(m_rows["cases"].max()) if not m_rows.empty else 0.0
                rep_row = m_rows.loc[[m_rows["cases"].idxmax()]] if not m_rows.empty else st_df.iloc[-1:]
                preds_m = np.maximum(0.0, np.expm1(STATE.bundle["best_model"].predict(m_rows[cols].astype(float))))
                pred_int = int(round(float(preds_m.sum())))
                _, drivers = predict_with_shap(rep_row[cols])
                risk_level, risk_score = classify_risk(peak_actual, meta, use_model_scale=False)
                gov_response = build_gov_response(risk_level, actual_cases)
                rain_val = float(m_rows["rainfall_mm"].sum())
                rain_lag2_val = float(m_rows["rain_lag2"].mean())
                temp_val = float(m_rows["temp_mean_c"].mean())
                temp_max_val = float(m_rows["temp_max_c"].max())
                hum_val = float(m_rows["humidity_pct"].mean())
            else:
                match = st_yr[st_yr["week_start"].dt.strftime("%Y-%m-%d") == selected_week]
                base_row = match.iloc[-1:].copy() if not match.empty else st_yr.iloc[-1:].copy()
                raw_c = base_row["cases"].iloc[0]
                actual_cases = int(raw_c) if pd.notna(raw_c) else 0
                pred_cases, drivers = predict_with_shap(base_row[cols])
                pred_int = int(round(pred_cases))
                risk_level, risk_score = classify_risk(float(actual_cases), meta, use_model_scale=False)
                gov_response = build_gov_response(risk_level, actual_cases)
                r0 = base_row.iloc[0]
                rain_val, rain_lag2_val = float(r0["rainfall_mm"]), float(r0["rain_lag2"])
                temp_val, temp_max_val, hum_val = float(r0["temp_mean_c"]), float(r0["temp_max_c"]), float(r0["humidity_pct"])
            weather_source = "NASA POWER + Real EpiClim/IDSP Record"

        rows_out.append(
            {
                "code": code,
                "state": meta["state"],
                "city": meta["city"],
                "region": meta["region"],
                "lat": meta["lat"],
                "lon": meta["lon"],
                "pop_density": meta["pop_density"],
                "urban_pct": meta["urban_pct"],
                "predicted_cases": pred_int,
                "actual_cases": actual_cases,
                "risk_level": risk_level,
                "risk_score": risk_score,
                "rainfall_mm": round(rain_val, 1),
                "rain_lag2_mm": round(rain_lag2_val, 1),
                "temp_mean_c": round(temp_val, 1),
                "temp_max_c": round(temp_max_val, 1),
                "humidity_pct": round(hum_val, 1),
                "weather_source": weather_source,
                "top_drivers": drivers[:5],
                "gov_response": gov_response,
            }
        )

    if mode == "historical":
        rows_out.sort(key=lambda x: (x["actual_cases"] or 0, x["predicted_cases"]), reverse=True)
    else:
        rows_out.sort(key=lambda x: x["predicted_cases"], reverse=True)
    critical_count = sum(1 for r in rows_out if r["risk_level"] == "Critical")
    high_count = sum(1 for r in rows_out if r["risk_level"] == "High")
    total_beds = sum(r["gov_response"]["resources"]["hospital_beds"] for r in rows_out)
    total_kits = sum(r["gov_response"]["resources"]["ns1_test_kits"] for r in rows_out)

    window_label = (
        "Live 7-Day Forecast"
        if mode == "live"
        else (f"{MONTH_NAMES[selected_month - 1]} {selected_year}" if eff_gran == "monthly" else selected_week)
    )

    payload = {
        "mode": mode,
        "granularity": eff_gran,
        "scenario": scenario if mode == "forecast2027" else None,
        "selected_year": selected_year,
        "selected_month": selected_month,
        "available_years": available_years,
        "selected_week": window_label,
        "available_weeks": available_weeks,
        "best_model": STATE.bundle["best_model_name"],
        "summary": {
            "total_predicted_cases": int(sum(r["predicted_cases"] for r in rows_out)),
            "total_actual_cases": int(sum(r["actual_cases"] for r in rows_out if r["actual_cases"] is not None))
            if (mode == "historical" and any(r["actual_cases"] is not None for r in rows_out))
            else None,
            "critical_hotspots": critical_count,
            "high_risk_states": high_count,
            "avg_rainfall_mm": round(float(np.mean([r["rainfall_mm"] for r in rows_out])), 1),
            "avg_humidity_pct": round(float(np.mean([r["humidity_pct"] for r in rows_out])), 1),
            "avg_temp_c": round(float(np.mean([r["temp_mean_c"] for r in rows_out])), 1),
            "top_hotspot": rows_out[0]["state"] if rows_out else None,
            "estimated_hospital_beds": total_beds,
            "estimated_ns1_kits": total_kits,
        },
        "states": rows_out,
    }
    if mode != "live":
        STATE.overview_cache[cache_key] = payload
    return payload


@app.get("/api/states/{state_code}")
def state_detail(
    state_code: str,
    mode: str = Query("forecast2027", pattern="^(historical|live|forecast2027)$"),
    granularity: str = Query("monthly", pattern="^(monthly|weekly)$"),
    year: int | None = Query(None),
    scenario: str = Query("normal", pattern="^(normal|lanina|elnino)$"),
) -> dict[str, Any]:
    code = state_code.upper()
    if code not in STATE.states_meta or STATE.feat_df is None:
        raise HTTPException(status_code=404, detail=f"State code '{state_code}' not found")

    meta = STATE.states_meta[code]
    cols = STATE.bundle["feature_columns"]

    if mode == "forecast2027":
        f_df = get_2027_forecast_df(scenario)
        st_f = f_df[f_df["state_code"] == code].copy().sort_values("week_start")
        st_f["month"] = st_f["week_start"].dt.month
        if granularity == "monthly":
            m_grp = st_f.groupby("month", as_index=False).agg(
                predicted_cases=("predicted_cases", "sum"),
                rainfall_mm=("rainfall_mm", "sum"),
                temp_mean_c=("temp_mean_c", "mean"),
                humidity_pct=("humidity_pct", "mean"),
            )
            history = [
                {
                    "week": f"{MONTH_NAMES[int(r['month']) - 1]} 2027",
                    "actual_cases": None,
                    "predicted_cases": int(round(float(r["predicted_cases"]))),
                    "rainfall_mm": round(float(r["rainfall_mm"]), 1),
                    "temp_mean_c": round(float(r["temp_mean_c"]), 1),
                    "humidity_pct": round(float(r["humidity_pct"]), 1),
                }
                for _, r in m_grp.iterrows()
            ]
        else:
            history = [
                {
                    "week": r["week_str"],
                    "actual_cases": None,
                    "predicted_cases": int(round(float(r["predicted_cases"]))),
                    "rainfall_mm": round(float(r["rainfall_mm"]), 1),
                    "temp_mean_c": round(float(r["temp_mean_c"]), 1),
                    "humidity_pct": round(float(r["humidity_pct"]), 1),
                }
                for _, r in st_f.iterrows()
            ]
        return {"meta": meta, "series_label": f"2027 Forecast ({granularity.title()})", "history_52w": history}

    st_df = STATE.feat_df[
        (STATE.feat_df["state_code"] == code) & STATE.feat_df["cases"].notna()
    ].dropna(subset=cols).sort_values("week_start")
    target_year = year if (year and (st_df["year"] == year).any()) else 2019
    recent = st_df[st_df["year"] == target_year].copy()
    if recent.empty:
        recent = st_df.tail(52).copy()

    preds = np.maximum(0.0, np.expm1(STATE.bundle["best_model"].predict(recent[cols].astype(float))))
    recent["pred"] = preds

    if granularity == "monthly":
        m_grp = recent.groupby("month", as_index=False).agg(
            actual_cases=("cases", "sum"),
            predicted_cases=("pred", "sum"),
            rainfall_mm=("rainfall_mm", "sum"),
            temp_mean_c=("temp_mean_c", "mean"),
            humidity_pct=("humidity_pct", "mean"),
        )
        history = [
            {
                "week": f"{MONTH_NAMES[int(r['month']) - 1]} {target_year}",
                "actual_cases": int(round(float(r["actual_cases"]))),
                "predicted_cases": int(round(float(r["predicted_cases"]))),
                "rainfall_mm": round(float(r["rainfall_mm"]), 1),
                "temp_mean_c": round(float(r["temp_mean_c"]), 1),
                "humidity_pct": round(float(r["humidity_pct"]), 1),
            }
            for _, r in m_grp.iterrows()
        ]
    else:
        history = [
            {
                "week": row["week_start"].strftime("%Y-%m-%d"),
                "actual_cases": int(row["cases"]),
                "predicted_cases": int(round(float(row["pred"]))),
                "rainfall_mm": round(float(row["rainfall_mm"]), 1),
                "temp_mean_c": round(float(row["temp_mean_c"]), 1),
                "humidity_pct": round(float(row["humidity_pct"]), 1),
            }
            for _, row in recent.iterrows()
        ]

    return {
        "meta": meta,
        "series_label": f"{target_year} Actual vs. Model ({granularity.title()})",
        "history_52w": history,
    }


class SimulationRequest(BaseModel):
    state_code: str = Field(..., description="Two-letter Indian state code, e.g. DL, MH, KA, WB")
    rainfall_mm: float = Field(85.0, ge=0, le=500)
    rain_lag2_mm: float = Field(110.0, ge=0, le=500)
    rain_lag3_mm: float = Field(95.0, ge=0, le=500)
    temp_mean_c: float = Field(28.5, ge=5, le=48)
    humidity_pct: float = Field(78.0, ge=10, le=100)
    prev_week_cases: float = Field(180.0, ge=0, le=20000)
    week_of_year: int = Field(38, ge=1, le=52)
    model_name: str | None = Field(None, description="Optional: XGBoost, LightGBM, or Random Forest")


@app.post("/api/simulate")
def simulate_scenario(req: SimulationRequest) -> dict[str, Any]:
    code = req.state_code.upper()
    if code not in STATE.states_meta:
        raise HTTPException(status_code=404, detail=f"Unknown state_code: {req.state_code}")

    meta = STATE.states_meta[code]
    angle = 2.0 * math.pi * req.week_of_year / 52.0
    rain_lag1 = 0.5 * (req.rainfall_mm + req.rain_lag2_mm)
    rain_lag4 = 0.85 * req.rain_lag3_mm
    rain_roll4 = rain_lag1 + req.rain_lag2_mm + req.rain_lag3_mm + rain_lag4

    row = pd.DataFrame(
        [
            {
                "rainfall_mm": req.rainfall_mm,
                "temp_mean_c": req.temp_mean_c,
                "temp_max_c": min(50.0, req.temp_mean_c + 4.8),
                "humidity_pct": req.humidity_pct,
                "lai": float(meta.get("mean_lai", 18.0)),
                "rain_lag1": rain_lag1,
                "rain_lag2": req.rain_lag2_mm,
                "rain_lag3": req.rain_lag3_mm,
                "rain_lag4": rain_lag4,
                "rain_roll4": rain_roll4,
                "hum_lag1": req.humidity_pct,
                "hum_lag2": max(15.0, req.humidity_pct - 2.0),
                "temp_lag1": req.temp_mean_c,
                "temp_lag2": req.temp_mean_c,
                "cases_lag1": req.prev_week_cases,
                "cases_lag2": req.prev_week_cases * 0.9,
                "cases_roll4": req.prev_week_cases * 0.88,
                "pop_density": meta["pop_density"],
                "urban_pct": meta["urban_pct"],
                "lat": meta["lat"],
                "lon": meta["lon"],
                "week_sin": math.sin(angle),
                "week_cos": math.cos(angle),
            }
        ]
    )

    pred_cases, drivers = predict_with_shap(row, model_name=req.model_name)
    risk_level, risk_score = classify_risk(pred_cases, meta, use_model_scale=True)

    # Also compute all 3 models for comparison in simulator
    model_preds = {}
    for m_name, m_obj in STATE.bundle["models"].items():
        p = max(0.0, float(np.expm1(m_obj.predict(row[STATE.bundle["feature_columns"]].astype(float))[0])))
        model_preds[m_name] = int(round(p))

    delta_pct = round(((pred_cases - max(1.0, req.prev_week_cases)) / max(1.0, req.prev_week_cases)) * 100.0, 1)

    return {
        "state_code": code,
        "state": meta["state"],
        "city": meta["city"],
        "model_used": req.model_name or STATE.bundle["best_model_name"],
        "predicted_cases": int(round(pred_cases)),
        "risk_level": risk_level,
        "risk_score": risk_score,
        "week_over_week_change_pct": delta_pct,
        "model_comparison": model_preds,
        "shap_drivers": drivers[:8],
    }


@app.get("/api/analytics")
def analytics() -> dict[str, Any]:
    return {
        "dataset_summary": STATE.dataset_summary,
        "evaluation": STATE.eval_report,
        "epiclim_summary": {
            k: v for k, v in STATE.epiclim_districts.items() if k != "districts"
        } if STATE.epiclim_districts else None,
    }


@app.get("/api/epiclim")
def epiclim_districts() -> dict[str, Any]:
    if not STATE.epiclim_districts:
        raise HTTPException(status_code=404, detail="EpiClim dengue district dataset not loaded")
    return STATE.epiclim_districts


@app.get("/api/predict-city")
def predict_any_city(city: str = Query(..., min_length=2, description="Any Indian city or town name")) -> dict[str, Any]:
    """
    Geocode any Indian city/town via Open-Meteo Geocoding, pull real 28-day past
    lagged weather + live 7-day forecast, and run all 7 trained models + SHAP.
    """
    if STATE.feat_df is None:
        raise HTTPException(status_code=503, detail="Dataset not loaded")

    cache_key = city.strip().lower()
    cached = STATE.city_cache.get(cache_key)
    if cached and (time.time() - cached[0]) < LIVE_CACHE_TTL:
        return cached[1]

    # 1. Geocode Indian city/town (with retry + local state/EpiClim district fallback)
    results = []
    for attempt in range(2):
        try:
            geo_r = requests.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={"name": city.strip(), "count": 5, "language": "en", "format": "json", "countryCode": "IN"},
                timeout=15,
            )
            geo_r.raise_for_status()
            results = geo_r.json().get("results") or []
            break
        except Exception:
            if attempt == 0:
                time.sleep(0.5)

    place = results[0] if results else None
    if place is None:
        # Offline fallback: search our 346 EpiClim districts + 29 state urban hubs
        q_low = cache_key
        for d in STATE.epiclim_districts.get("districts", []):
            if q_low in d["district"].lower():
                place = {
                    "name": d["district"],
                    "admin1": d["state"],
                    "latitude": d["lat"],
                    "longitude": d["lon"],
                    "population": 350000,
                }
                break
        if place is None:
            for m in STATE.states_meta.values():
                if q_low in m["city"].lower() or q_low in m["state"].lower():
                    place = {
                        "name": m["city"],
                        "admin1": m["state"],
                        "latitude": m["lat"],
                        "longitude": m["lon"],
                        "population": 1200000,
                    }
                    break
    if place is None:
        raise HTTPException(status_code=404, detail=f"No Indian city or town found matching '{city}'.")

    lat = float(place["latitude"])
    lon = float(place["longitude"])
    city_name = str(place.get("name", city.strip()))
    admin1 = str(place.get("admin1", "India"))
    pop = int(place.get("population") or 250000)

    # Match to nearest state metadata (by admin1 name first, then geographic distance)
    matched_meta = None
    norm_admin = admin1.strip().lower()
    for m in STATE.states_meta.values():
        if m["state"].lower() == norm_admin or norm_admin in m["state"].lower():
            matched_meta = m
            break
    if matched_meta is None:
        matched_meta = min(
            STATE.states_meta.values(),
            key=lambda m: (m["lat"] - lat) ** 2 + (m["lon"] - lon) ** 2,
        )

    st_hist = STATE.feat_df[STATE.feat_df["state_code"] == matched_meta["code"]].sort_values("week_start")

    # 2. Fetch Open-Meteo 28-day observed + 7-day forecast, with graceful fallback to 7-day-only or NASA POWER baseline
    weather_source = "Open-Meteo Live 7-Day Forecast + 28-Day Observed Lag"
    p_arr: list[float] = []
    t_arr: list[float] = []
    tmax_arr: list[float] = []
    h_arr: list[float] = []

    for past_days, timeout_s in [(28, 20), (0, 12)]:
        try:
            params: dict[str, Any] = {
                "latitude": lat,
                "longitude": lon,
                "daily": "temperature_2m_mean,temperature_2m_max,precipitation_sum,relative_humidity_2m_mean",
                "forecast_days": 7,
                "timezone": "Asia/Kolkata",
            }
            if past_days > 0:
                params["past_days"] = past_days
            w_r = requests.get("https://api.open-meteo.com/v1/forecast", params=params, timeout=timeout_s)
            w_r.raise_for_status()
            daily = w_r.json().get("daily", {})
            p_arr = [float(x) if x is not None else 0.0 for x in daily.get("precipitation_sum", [])]
            t_arr = [float(x) if x is not None else 27.0 for x in daily.get("temperature_2m_mean", [])]
            tmax_arr = [float(x) if x is not None else 32.0 for x in daily.get("temperature_2m_max", [])]
            h_arr = [float(x) if x is not None else 65.0 for x in daily.get("relative_humidity_2m_mean", [])]
            if past_days == 0:
                weather_source = "Open-Meteo Live 7-Day Forecast + NASA POWER Lag"
            break
        except Exception:
            continue

    # Slice into 5 weekly windows: [lag4, lag3, lag2, lag1, forecast_7d]
    def week_slice(arr: list[float], idx: int, agg: str) -> float:
        chunk = arr[idx * 7 : (idx + 1) * 7]
        if not chunk:
            return 0.0
        if agg == "sum":
            return float(np.sum(chunk))
        if agg == "max":
            return float(np.max(chunk))
        return float(np.mean(chunk))

    if len(p_arr) >= 35:
        rain_lag4 = week_slice(p_arr, 0, "sum")
        rain_lag3 = week_slice(p_arr, 1, "sum")
        rain_lag2 = week_slice(p_arr, 2, "sum")
        rain_lag1 = week_slice(p_arr, 3, "sum")
        rain_now = week_slice(p_arr, 4, "sum")
        temp_lag2 = week_slice(t_arr, 2, "mean")
        temp_lag1 = week_slice(t_arr, 3, "mean")
        temp_now = week_slice(t_arr, 4, "mean")
        temp_max_now = week_slice(tmax_arr, 4, "max")
        hum_lag2 = week_slice(h_arr, 2, "mean")
        hum_lag1 = week_slice(h_arr, 3, "mean")
        hum_now = week_slice(h_arr, 4, "mean")
    else:
        # Use state's latest NASA POWER weekly lags; overlay live 7-day forecast if available
        last4 = st_hist.tail(4)
        rain_lag4 = float(last4["rainfall_mm"].iloc[0])
        rain_lag3 = float(last4["rainfall_mm"].iloc[1]) if len(last4) > 1 else rain_lag4
        rain_lag2 = float(last4["rainfall_mm"].iloc[2]) if len(last4) > 2 else rain_lag3
        rain_lag1 = float(last4["rainfall_mm"].iloc[-1])
        temp_lag2 = float(last4["temp_mean_c"].iloc[-2]) if len(last4) > 1 else float(last4["temp_mean_c"].iloc[-1])
        temp_lag1 = float(last4["temp_mean_c"].iloc[-1])
        hum_lag2 = float(last4["humidity_pct"].iloc[-2]) if len(last4) > 1 else float(last4["humidity_pct"].iloc[-1])
        hum_lag1 = float(last4["humidity_pct"].iloc[-1])

        if len(p_arr) >= 7:
            rain_now = float(np.sum(p_arr[:7]))
            temp_now = float(np.mean(t_arr[:7]))
            temp_max_now = float(np.max(tmax_arr[:7]))
            hum_now = float(np.mean(h_arr[:7]))
        else:
            weather_source = "NASA POWER Regional Baseline (Open-Meteo Timed Out)"
            rain_now = rain_lag1
            temp_now = temp_lag1
            temp_max_now = float(last4["temp_max_c"].iloc[-1])
            hum_now = hum_lag1

    now_woy = int(pd.Timestamp.now().isocalendar().week)
    # Use state's real 2009-2022 seasonal mean for current week of year as autoregressive anchor
    woy_match = st_hist[(st_hist["week_of_year"] == now_woy) & st_hist["cases"].notna()]
    anchor_cases = float(woy_match["cases"].mean()) if not woy_match.empty else float(matched_meta["p50_cases"])
    # Scale cases gently by city population share relative to a typical metro hub (1.5M)
    city_scale = min(1.35, max(0.18, (pop / 1_500_000.0) ** 0.45))
    scaled_lag1 = max(2.0, anchor_cases * city_scale)
    angle = 2.0 * math.pi * now_woy / 52.0

    # Estimate urban population density from city population + state baseline
    est_density = max(float(matched_meta["pop_density"]), min(18000.0, pop / 85.0))

    row = pd.DataFrame(
        [
            {
                "rainfall_mm": rain_now,
                "temp_mean_c": temp_now,
                "temp_max_c": temp_max_now,
                "humidity_pct": hum_now,
                "lai": float(matched_meta.get("mean_lai", 18.0)),
                "rain_lag1": rain_lag1,
                "rain_lag2": rain_lag2,
                "rain_lag3": rain_lag3,
                "rain_lag4": rain_lag4,
                "rain_roll4": rain_lag1 + rain_lag2 + rain_lag3 + rain_lag4,
                "hum_lag1": hum_lag1,
                "hum_lag2": hum_lag2,
                "temp_lag1": temp_lag1,
                "temp_lag2": temp_lag2,
                "cases_lag1": scaled_lag1,
                "cases_lag2": scaled_lag1 * 0.92,
                "cases_roll4": scaled_lag1 * 0.90,
                "pop_density": est_density,
                "urban_pct": min(98.0, max(float(matched_meta["urban_pct"]), 55.0 if pop > 100000 else 35.0)),
                "lat": lat,
                "lon": lon,
                "week_sin": math.sin(angle),
                "week_cos": math.cos(angle),
            }
        ]
    )

    cols = STATE.bundle["feature_columns"]
    pred_cases, drivers = predict_with_shap(row[cols])
    risk_level, risk_score = classify_risk(pred_cases, matched_meta, use_model_scale=True)
    pred_int = int(round(pred_cases))

    model_preds = {}
    for m_name, m_obj in STATE.bundle["models"].items():
        p = max(0.0, float(np.expm1(m_obj.predict(row[cols].astype(float))[0])))
        model_preds[m_name] = int(round(p))

    payload = {
        "city": city_name,
        "state": admin1,
        "matched_state_code": matched_meta["code"],
        "lat": round(lat, 4),
        "lon": round(lon, 4),
        "population": pop,
        "est_pop_density": int(round(est_density)),
        "model_used": STATE.bundle["best_model_name"],
        "predicted_cases": pred_int,
        "risk_level": risk_level,
        "risk_score": risk_score,
        "weather": {
            "rainfall_7d_mm": round(rain_now, 1),
            "rain_lag2_mm": round(rain_lag2, 1),
            "rain_4w_total_mm": round(rain_lag1 + rain_lag2 + rain_lag3 + rain_lag4, 1),
            "temp_mean_c": round(temp_now, 1),
            "temp_max_c": round(temp_max_now, 1),
            "humidity_pct": round(hum_now, 1),
            "source": weather_source,
        },
        "model_comparison": model_preds,
        "top_drivers": drivers[:5],
        "gov_response": build_gov_response(risk_level, pred_int),
    }
    STATE.city_cache[cache_key] = (time.time(), payload)
    return payload


@app.post("/api/predict-batch")
async def predict_batch(file: UploadFile = File(...)) -> dict[str, Any]:
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a valid .csv file.")

    raw_bytes = await file.read()
    try:
        in_df = pd.read_csv(io.BytesIO(raw_bytes))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse CSV: {exc}")

    if in_df.empty:
        raise HTTPException(status_code=400, detail="Uploaded CSV is empty.")

    required_min = {"rainfall_mm", "temp_mean_c", "humidity_pct"}
    missing = required_min - set(in_df.columns)
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Missing required columns: {', '.join(sorted(missing))}. Required: rainfall_mm, temp_mean_c, humidity_pct (optional: state_code, pop_density, cases_lag1, rain_lag2, week_of_year).",
        )

    results: list[dict[str, Any]] = []
    cols = STATE.bundle["feature_columns"]
    model = STATE.bundle["best_model"]

    for idx, r in in_df.head(500).iterrows():
        code = str(r.get("state_code", "DL")).upper()
        meta = STATE.states_meta.get(code, next(iter(STATE.states_meta.values())))
        rain = float(r["rainfall_mm"])
        rain_l2 = float(r.get("rain_lag2", rain * 1.1))
        temp = float(r["temp_mean_c"])
        hum = float(r["humidity_pct"])
        cases_l1 = float(r.get("cases_lag1", meta["p50_cases"]))
        woy = int(r.get("week_of_year", 38))
        pop = float(r.get("pop_density", meta["pop_density"]))
        angle = 2.0 * math.pi * woy / 52.0

        feat = pd.DataFrame(
            [
                {
                    "rainfall_mm": rain,
                    "temp_mean_c": temp,
                    "temp_max_c": float(r.get("temp_max_c", temp + 4.5)),
                    "humidity_pct": hum,
                    "lai": float(r.get("lai", meta.get("mean_lai", 18.0))),
                    "rain_lag1": float(r.get("rain_lag1", rain)),
                    "rain_lag2": rain_l2,
                    "rain_lag3": float(r.get("rain_lag3", rain_l2 * 0.9)),
                    "rain_lag4": float(r.get("rain_lag4", rain_l2 * 0.8)),
                    "rain_roll4": rain + rain_l2 * 2.7,
                    "hum_lag1": hum,
                    "hum_lag2": max(15.0, hum - 2.0),
                    "temp_lag1": temp,
                    "temp_lag2": temp,
                    "cases_lag1": cases_l1,
                    "cases_lag2": cases_l1 * 0.9,
                    "cases_roll4": cases_l1 * 0.88,
                    "pop_density": pop,
                    "urban_pct": float(r.get("urban_pct", meta["urban_pct"])),
                    "lat": float(r.get("lat", meta["lat"])),
                    "lon": float(r.get("lon", meta["lon"])),
                    "week_sin": math.sin(angle),
                    "week_cos": math.cos(angle),
                }
            ]
        )
        pred = max(0.0, float(np.expm1(model.predict(feat[cols].astype(float))[0])))
        tier, score = classify_risk(pred, meta, use_model_scale=True)
        results.append(
            {
                "row": int(idx) + 1,
                "state_code": code,
                "state": str(r.get("state", meta["state"])),
                "rainfall_mm": round(rain, 1),
                "temp_mean_c": round(temp, 1),
                "humidity_pct": round(hum, 1),
                "pop_density": round(pop, 1),
                "predicted_cases": int(round(pred)),
                "risk_level": tier,
                "risk_score": score,
            }
        )

    return {
        "rows_processed": len(results),
        "model_used": STATE.bundle["best_model_name"],
        "high_or_critical": sum(1 for x in results if x["risk_level"] in {"High", "Critical"}),
        "predictions": results,
    }
