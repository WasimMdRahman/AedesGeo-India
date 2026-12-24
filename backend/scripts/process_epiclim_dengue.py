"""
Cleans and extracts ONLY Dengue records from Zenodo EpiClim (DOI: 10.5281/zenodo.14580510),
deletes the raw multi-disease CSV, and writes:
  - backend/data/epiclim_dengue_only.csv
  - backend/data/epiclim_dengue_districts.json
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"

STATE_TO_CODE = {
    "delhi": "DL", "nct of delhi": "DL",
    "maharashtra": "MH", "karnataka": "KA", "kerala": "KL",
    "tamil nadu": "TN", "west bengal": "WB", "uttar pradesh": "UP",
    "bihar": "BR", "rajasthan": "RJ", "gujarat": "GJ",
    "telangana": "TS", "andhra pradesh": "AP", "madhya pradesh": "MP",
    "punjab": "PB", "haryana": "HR", "odisha": "OR", "orissa": "OR",
    "assam": "AS", "jharkhand": "JH", "chhattisgarh": "CG",
    "uttarakhand": "UK", "uttaranchal": "UK", "himachal pradesh": "HP",
    "jammu and kashmir": "JK", "jammu & kashmir": "JK",
    "goa": "GA", "tripura": "TR", "manipur": "MN",
    "meghalaya": "ML", "nagaland": "NL", "puducherry": "PY",
    "chandigarh": "CH",
}


def parse_week_num(val: object) -> int | None:
    m = re.search(r"(\d+)", str(val))
    return int(m.group(1)) if m else None


def main() -> None:
    raw_path = DATA_DIR / "epiclim_raw.csv"
    dengue_path = DATA_DIR / "epiclim_dengue_only.csv"

    src = raw_path if raw_path.exists() else dengue_path
    df = pd.read_csv(src)

    # Filter strictly to Dengue records
    dengue = df[df["Disease"].astype(str).str.lower().str.contains("dengue", na=False)].copy()
    if "Unnamed: 0" in dengue.columns:
        dengue = dengue.drop(columns=["Unnamed: 0"])

    dengue["Cases"] = pd.to_numeric(dengue["Cases"], errors="coerce").fillna(0).astype(int)
    dengue["Deaths"] = pd.to_numeric(dengue["Deaths"], errors="coerce").fillna(0).astype(int)
    dengue["year"] = pd.to_numeric(dengue["year"], errors="coerce")
    dengue["mon"] = pd.to_numeric(dengue["mon"], errors="coerce")
    dengue["week_num"] = dengue["week_of_outbreak"].apply(parse_week_num)
    dengue["Latitude"] = pd.to_numeric(dengue["Latitude"], errors="coerce")
    dengue["Longitude"] = pd.to_numeric(dengue["Longitude"], errors="coerce")
    dengue["preci"] = pd.to_numeric(dengue["preci"], errors="coerce")
    dengue["LAI"] = pd.to_numeric(dengue["LAI"], errors="coerce")
    dengue["Temp_C"] = pd.to_numeric(dengue["Temp"], errors="coerce") - 273.15
    dengue["state_code"] = dengue["state_ut"].astype(str).str.strip().str.lower().map(STATE_TO_CODE)

    dengue.to_csv(dengue_path, index=False)

    # Remove the multi-disease raw file so only dengue remains
    if raw_path.exists():
        raw_path.unlink()

    # Build district-level hotspot summary for geospatial overlay
    valid_geo = dengue.dropna(subset=["Latitude", "Longitude", "district", "state_ut"]).copy()
    dist_grp = (
        valid_geo.groupby(["state_ut", "district"], as_index=False)
        .agg(
            state_code=("state_code", "first"),
            lat=("Latitude", "mean"),
            lon=("Longitude", "mean"),
            outbreak_events=("Cases", "count"),
            total_cases=("Cases", "sum"),
            total_deaths=("Deaths", "sum"),
            avg_temp_c=("Temp_C", "mean"),
            avg_lai=("LAI", "mean"),
            first_year=("year", "min"),
            last_year=("year", "max"),
        )
        .sort_values("total_cases", ascending=False)
    )

    districts = [
        {
            "state": str(r["state_ut"]),
            "state_code": str(r["state_code"]) if pd.notna(r["state_code"]) else None,
            "district": str(r["district"]),
            "lat": round(float(r["lat"]), 4),
            "lon": round(float(r["lon"]), 4),
            "outbreak_events": int(r["outbreak_events"]),
            "total_cases": int(r["total_cases"]),
            "total_deaths": int(r["total_deaths"]),
            "avg_temp_c": round(float(r["avg_temp_c"]), 1) if pd.notna(r["avg_temp_c"]) else None,
            "avg_lai": round(float(r["avg_lai"]), 1) if pd.notna(r["avg_lai"]) else None,
            "years": f"{int(r['first_year'])}–{int(r['last_year'])}" if pd.notna(r["first_year"]) else "2009–2022",
        }
        for _, r in dist_grp.iterrows()
    ]

    summary = {
        "source": "EpiClim (Zenodo DOI: 10.5281/zenodo.14580510) — Dengue-Only Subset",
        "total_dengue_events": int(len(dengue)),
        "total_reported_cases": int(dengue["Cases"].sum()),
        "total_reported_deaths": int(dengue["Deaths"].sum()),
        "unique_states": int(dengue["state_ut"].nunique()),
        "unique_districts": int(len(districts)),
        "year_range": [int(dengue["year"].min()), int(dengue["year"].max())],
        "districts": districts,
    }
    (DATA_DIR / "epiclim_dengue_districts.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(
        f"Cleaned EpiClim Dengue-only dataset: {len(dengue)} events, "
        f"{len(districts)} districts, {summary['total_reported_cases']:,} cases, "
        f"{summary['total_reported_deaths']:,} deaths ({summary['year_range'][0]}-{summary['year_range'][1]})."
    )


if __name__ == "__main__":
    main()
