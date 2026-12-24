# AedesGeo India — AI-Based Dengue Outbreak Prediction Using Geospatial & Climate Data

An end-to-end geospatial epidemiological surveillance and outbreak forecasting platform for India built with **0% synthetic data**. Fuses 27 years of **NASA POWER** satellite meteorology (`2000–2026`), **1,698 real Indian district dengue outbreak records** and satellite **Leaf Area Index (LAI)** from **EpiClim / IDSP** (`2009–2022`), **Census of India / NASA SEDAC** population density, and live **Open-Meteo** weather forecasts & town geocoding.

---

## System Architecture

```text
website/   (Overview Portal)       ──► Editorial landing page with live India mini-map & city check
frontend/  (Next.js Analytics App) ──► Surveillance Map, Climate Simulator, 7-Model Benchmarks, Batch CSV
backend/   (FastAPI ML Engine)     ──► 7 Trained Models, TreeSHAP Explainability, 2027 ENSO Forecasts, Open-Meteo
```

---

## Empirical Validation (100% Real Data · 2019–2022 Unseen Holdout)

Trained chronologically on `2009–2018` (`15,080` state-weeks) and evaluated on unseen `2019–2022` (`6,032` state-weeks):

| Rank | Model | Family | Outbreak ROC-AUC | MAE (Cases) | RMSE | Log-Corr |
|---:|---|---|---:|---:|---:|---:|
| **1** | **LightGBM** *(Active)* | Leaf-wise Gradient Boosting | **0.9484** | 2.96 | 76.75 | 0.6962 |
| **2** | **XGBoost** | Regularized Gradient Boosting | 0.9481 | **2.93** | **76.74** | **0.7204** |
| **3** | **HistGradientBoosting** | Histogram Gradient Boosting | 0.9385 | 2.97 | 76.82 | 0.6688 |
| **4** | **Extra Trees** | Extremely Randomized Trees | 0.9277 | 3.10 | 77.00 | 0.5955 |
| **5** | **Random Forest** | Bagging Tree Ensemble | 0.9178 | 2.97 | 76.96 | 0.6541 |
| **6** | **MLP Neural Network** | Deep Learning (MLP) | 0.8702 | 3.21 | 77.70 | 0.5405 |
| **7** | **Ridge Regression** | Regularized Linear Baseline | 0.7851 | 3.19 | 77.33 | 0.2224 |

### Dataset Ablation Study (LightGBM · 2019–2022 Holdout)

| Dataset Fusion Stage | Features | ROC-AUC | MAE | Log-Corr |
|---|---:|---:|---:|---:|
| 1. Climate Only (NASA POWER) | 15 | 0.7214 | 3.80 | 0.1590 |
| 2. + Vegetation (LAI) & Demographics (Census/SEDAC) | 20 | **0.9519** | 3.10 | 0.6705 |
| 3. Full Fused System (+ Real EpiClim Case Lags) | 23 | 0.9484 | **2.96** | **0.6962** |

---

## Verified Real Data Sources

1. **NASA POWER API (`2000–2026`, NASA LaRC):** Daily satellite rainfall (`PRECTOTCORR`), mean/max temperature (`T2M`, `T2M_MAX`), and relative humidity (`RH2M`).
2. **EpiClim Dengue-Only Subset (`2009–2022`, Zenodo DOI: `10.5281/zenodo.14580510`):** 1,698 real IDSP district dengue outbreaks across 346 districts (`244,304` cases) and satellite Leaf Area Index (`LAI`).
3. **Open-Meteo Weather & Geocoding API:** Real-time 7-day forecasts, 28-day observed lags, and GPS geocoding for any Indian city/town.
4. **Census of India & NASA SEDAC (GPW v4):** State-level population density and urbanization rates.
5. **India Administrative Boundaries GeoJSON (DataMeet / GeoHacker):** State/UT choropleth GIS polygons.
6. **Esri World Light Gray Canvas:** Clean cartographic GIS basemap tiles.

---

## Running Locally

```powershell
# 1. Backend (FastAPI on :8000)
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000

# 2. Analytics Frontend (Next.js on :3000)
cd frontend
npm run dev

# 3. Overview Website (Static on :3001)
cd website
..\backend\.venv\Scripts\python.exe -m http.server 3001 --bind 127.0.0.1
```

---

## Team & Supervision
- **Mohammed Rehan Khan**
- **Wasim Mahmudur Rahman**
- **Guide:** Dr. C. Gokulnath
