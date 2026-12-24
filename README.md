# AedesGeo India — AI-Based Dengue Outbreak Prediction Using Geospatial & Climate Data

**AedesGeo India** is an end-to-end geospatial machine learning surveillance and outbreak forecasting platform for India trained on **100% real observed data (0% synthetic or simulated cases)**. The system integrates 27 years of **NASA POWER** satellite meteorology (`2000–2026`), real district-level Indian dengue outbreak records and satellite **Leaf Area Index (LAI)** from **EpiClim / IDSP** (`2009–2022`), **Census of India / NASA SEDAC** demographics, and live **Open-Meteo** weather forecasts & town geocoding to predict dengue outbreak hotspots and support proactive public-health planning.

---

## 1. Abstract & Key Findings

Conventional dengue surveillance relies on reactive hospital case reporting that lags behind vector proliferation by 2 to 4 weeks. Because *Aedes aegypti* breeding, survival, and viral extrinsic incubation depend strongly on lagged precipitation, temperature, humidity, vegetation cover, and human host density, fusing satellite meteorology with epidemiological records enables proactive outbreak risk forecasting.

- **Zero Synthetic Data:** All 7 models are trained strictly on `15,080` real observed Indian state-weeks (`2009–2018`) and evaluated under a strict leak-free chronological holdout on `6,032` unseen real state-weeks (`2019–2022`).
- **Best Performance:** **LightGBM** achieved **`0.9484` Outbreak ROC-AUC**, **`MAE = 2.96` cases**, and **`0.6962` log-scale correlation** on unseen 2019–2022 real outbreaks, outperforming XGBoost (`0.9481`), HistGradientBoosting (`0.9385`), Extra Trees (`0.9277`), Random Forest (`0.9178`), MLP Neural Network (`0.8702`), and Ridge Regression (`0.7851`).
- **Verified Multi-Dataset Contribution (Ablation Study):** Fusing satellite vegetation (**LAI**) and demographic density (**Census/SEDAC**) with **NASA POWER** climate boosted Outbreak ROC-AUC by **+23.05 percentage points** (`0.7214 → 0.9519`), while adding real EpiClim autoregressive case lags minimized prediction error (`MAE: 3.80 → 2.96`).
- **Explainable AI (TreeSHAP):** Satellite **Leaf Area Index (LAI)** (`20.84%`), **4-Week Rolling Cases** (`14.35%`), **Latitude** (`11.33%`), **Urbanization** (`9.02%`), and **Population Density** (`7.56%`) emerged as the strongest global predictors.

---

## 2. Problem Statement & Epidemiological Motivation

> **Problem Statement:** Develop a geospatial AI system to predict dengue outbreak hotspots across India by integrating weather data (rainfall, humidity, temperature), environmental vegetation indicators (LAI), population density, and historical dengue case records, visualized on an interactive GIS platform showing low-, moderate-, high-, and critical-risk zones.

### Biological Transmission Mechanisms Modeled
1. **Hydrological Breeding Lag (14–28 Days):** Rainfall creates stagnant aquatic breeding habitats for *Aedes aegypti*. Adult mosquito emergence and human infection spikes lag precipitation by **2 to 4 weeks**.
2. **Thermal & Humidity Survival Window:** Mosquito lifespan and dengue viral replication peak between **24°C and 32°C** under elevated relative humidity (**>65%**), while extreme dry heat (**>38°C**) and cool winters (**<18°C**) suppress vector activity.
3. **Vegetation Canopy (LAI) & Urban Host Density:** Shaded peri-urban vegetation retains microclimate moisture (captured via satellite **Leaf Area Index**), while dense urban populations accelerate human-vector transmission cycles.

---

## 3. Datasets, Publishers & Scientific Justification

All sources are grouped transparently into **Core ML Training Datasets**, **Live Operational Inference Feeds**, and **GIS Cartographic Layers**:

### A. Core Fused ML Training Datasets (Aligned by Location × ISO Epidemiological Week)

| # | Dataset | Publisher / Authority | Coverage | Exact Scientific Role |
|---|---|---|---|---|
| **1** | **NASA POWER Daily Meteorology** ([power.larc.nasa.gov](https://power.larc.nasa.gov/)) | **NASA Langley Research Center (LaRC)** — derived from **MERRA-2** & **GPM IMERG** satellites | `2000–2026` (27 yrs · 29 States/UTs · `40,832` state-weeks) | Supplies continuous daily precipitation (`PRECTOTCORR`), mean temperature (`T2M`), max temperature (`T2M_MAX`), and relative humidity (`RH2M`) for 1–4 week climate lag engineering. |
| **2** | **EpiClim Dengue-Only Subset** ([DOI: 10.5281/zenodo.14580510](https://zenodo.org/records/14580510)) | **Kaur et al. (Zenodo)** — curated from **IDSP** (Integrated Disease Surveillance Programme, Govt. of India) & satellite LAI | `2009–2022` (`1,698` real outbreaks · `346` districts · `244,304` cases · `634` deaths) | Supplies the **100% real ground-truth dengue case counts** (training target & historical actuals), 346 district hotspot coordinates, and satellite **Leaf Area Index (LAI)** vegetation cover. All non-dengue diseases were excluded. |
| **3** | **Population Density & Urbanization** ([NASA SEDAC GPW v4](https://sedac.ciesin.columbia.edu/data/collection/gpw-v4)) | **Office of the Registrar General & Census Commissioner, India** & **NASA SEDAC (CIESIN, Columbia Univ.)** | All 29 Indian States & UTs | Provides human population density (persons/$\text{km}^2$) and urbanization percentage to model human-host contact amplification. |

### B. Live Real-Time Operational Feed (Deployment & Any-City Inference)

| # | API / Feed | Provider | Coverage | Exact Operational Role |
|---|---|---|---|---|
| **4** | **Open-Meteo Weather & Geocoding API** ([open-meteo.com](https://open-meteo.com/en/docs)) | **Open-Meteo** (integrating **NOAA GFS**, **ECMWF**, **DWD ICON** & GeoNames) | Real-time 7-day forecast + 28-day observed past weather across India | Bridges retrospective ML into a live early-warning system, powering **Live Mode** across 29 states and on-demand forecasting for **any Indian city or town** (4,000+ geocodable locations). |

### C. GIS Visualization Layers (Cartography Only — Not ML Inputs)

| # | GIS Layer | Provider | Exact Visualization Role |
|---|---|---|---|
| **5** | **India Administrative Boundaries GeoJSON** ([geohacker/india](https://github.com/geohacker/india)) | **DataMeet / GeoHacker India** (GADM / Survey of India) | 36 simplified state/UT polygons (`278 KB`) rendering the interactive Leaflet choropleth risk map. |
| **6** | **World Light Gray Canvas Tiles** ([Esri ArcGIS Online](https://www.arcgis.com/home/item.html?id=ed712cb1db3e4bae9e85329040fb9a49)) | **Esri, DeLorme, NAVTEQ** | Watermark-free institutional cartographic basemap beneath geospatial risk layers. |

---

## 4. Data Preprocessing & Feature Engineering (`23` Predictors)

1. **Temporal Alignment:** Daily NASA POWER observations (`2000-01-01` to `2026-12-20`) are aggregated into Monday-aligned ISO epidemiological weeks (`sum` for precipitation, `mean` for temperature & humidity, `max` for peak temperature).
2. **Spatial Fusion:** EpiClim dengue-only records (`epiclim_dengue_only.csv`) are standardized to 29 state/UT codes and joined with NASA POWER weekly climate on `(state_code, year, week_of_year)`. Within the active surveillance window (`2009–2022`), weeks without an IDSP outbreak report carry `0` reported outbreak cases; outside `2009–2022`, observed `cases` are preserved as `NaN` (no synthetic imputation).
3. **Engineered Feature Set (23 Features):**

| Category | Features | Purpose |
|---|---|---|
| **Current Climate (4)** | `rainfall_mm`, `temp_mean_c`, `temp_max_c`, `humidity_pct` | Immediate weather suitability |
| **Hydrological Lags (5)** | `rain_lag1`, `rain_lag2`, `rain_lag3`, `rain_lag4`, `rain_roll4` | Captures 1–4 week *Aedes* aquatic breeding cycle |
| **Microclimate Lags (4)** | `hum_lag1`, `hum_lag2`, `temp_lag1`, `temp_lag2` | Vector survival & extrinsic incubation lag |
| **Environmental (1)** | `lai` | Satellite Leaf Area Index (vegetation habitat cover) |
| **Epidemiological Lags (3)** | `cases_lag1`, `cases_lag2`, `cases_roll4` | Real recent outbreak transmission momentum |
| **Demographics & Spatial (4)** | `pop_density`, `urban_pct`, `lat`, `lon` | Urban host density & regional climate geography |
| **Cyclical Seasonality (2)** | `week_sin`, `week_cos` | Smooth year-boundary seasonal encoding ($\sin/\cos(2\pi w / 52)$) |

---

## 5. Model Development, Validation & Benchmarks

- **Target Transformation:** Weekly case counts are log-transformed (`log1p(y)`) during training and back-transformed (`expm1(ŷ)`) during evaluation to stabilize heavy-tailed epidemic bursts.
- **Outbreak Class Upweighting:** Active outbreak weeks (`cases > 0`) receive `3.0×` sample weight during training so models accurately detect sparse outbreak spikes rather than collapsing toward zero.
- **Strict Chronological Holdout:** Trained exclusively on **`2009–2018`** (`15,080` state-weeks) and evaluated on unseen **`2019–2022`** (`6,032` state-weeks) to eliminate temporal data leakage. The winning architecture (**LightGBM**) is then refit on all `2009–2022` real observations for `2027` seasonal ENSO forecasting and live inference.

### 7-Model Comparative Benchmark (`2019–2022` Unseen Holdout)

| Rank | Model Architecture | Family | Outbreak ROC-AUC | MAE (Cases) | RMSE | Log-Corr | Train Time |
|---:|---|---|---:|---:|---:|---:|---:|
| **1** | **LightGBM** *(Production)* | Leaf-wise Gradient Boosting | **0.9484** | 2.96 | 76.75 | 0.6962 | 1.22s |
| **2** | **XGBoost** | Regularized Gradient Boosting | 0.9481 | **2.93** | **76.74** | **0.7204** | 1.19s |
| **3** | **HistGradientBoosting** | Histogram Gradient Boosting | 0.9385 | 2.97 | 76.82 | 0.6688 | 0.97s |
| **4** | **Extra Trees** | Extremely Randomized Trees | 0.9277 | 3.10 | 77.00 | 0.5955 | 0.51s |
| **5** | **Random Forest** | Bagging Tree Ensemble | 0.9178 | 2.97 | 76.96 | 0.6541 | 1.76s |
| **6** | **MLP Neural Network** | Deep Learning (2-Layer MLP) | 0.8702 | 3.21 | 77.70 | 0.5405 | 3.86s |
| **7** | **Ridge Regression** | Regularized Linear Baseline | 0.7851 | 3.19 | 77.33 | 0.2224 | 0.02s |

> **Key Insight:** Non-linear gradient-boosted decision trees (**LightGBM / XGBoost**) significantly outperform both linear baselines (**Ridge**, `0.7851` AUC) and deep feedforward neural networks (**MLP**, `0.8702` AUC) on tabular spatiotemporal epidemiology data.

---

## 6. Dataset Ablation Study & Biological Sanity Verification

Executed via [`backend/scripts/verify_ablation.py`](backend/scripts/verify_ablation.py) on the unseen `2019–2022` holdout:

### A. Incremental Dataset Ablation (LightGBM)

| Fusion Configuration | Features | Outbreak ROC-AUC | MAE (Cases) | Log-Corr |
|---|---:|---:|---:|---:|
| **1. Climate Only (NASA POWER)** | 15 | 0.7214 | 3.80 | 0.1590 |
| **2. + Vegetation (LAI) & Demographics (Census/SEDAC)** | 20 | **0.9519** | 3.10 | 0.6705 |
| **3. Full Fused System (+ Real EpiClim Case Lags)** | 23 | 0.9484 | **2.96** | **0.6962** |

### B. Biological Counterfactual Sanity Checks (Maharashtra)

| Climate Scenario | Parameters | Predicted Cases |
|---|---|---:|
| **Cool Winter (Jan)** | `16°C`, `2 mm` rain, `52%` RH | `10.9` |
| **Dry Summer Heatwave (May)** | `39°C`, `3 mm` rain, `30%` RH | `8.0` |
| **Peak Monsoon Surge (Sep)** | `28°C`, `190 mm` 2-week lagged rain, `85%` RH | **`49.8`** (~6× surge) |

---

## 7. Explainable AI — Global TreeSHAP Feature Importance

Top global predictors computed via `shap.TreeExplainer` on unseen `2019–2022` holdout samples:

| Rank | Feature | Mean \|SHAP\| | Importance Share |
|---:|---|---:|---:|
| **1** | **Leaf Area Index (Vegetation `lai`)** | `0.2050` | **20.84%** |
| **2** | **4-Week Rolling Avg Cases (`cases_roll4`)** | `0.1412` | **14.35%** |
| **3** | **Latitude (`lat`)** | `0.1115` | **11.33%** |
| **4** | **Urbanization (`urban_pct`)** | `0.0887` | **9.02%** |
| **5** | **Population Density (`pop_density`)** | `0.0744` | **7.56%** |
| **6** | **Seasonality (`week_sin`)** | `0.0693` | **7.05%** |
| **7** | **Longitude (`lon`)** | `0.0599` | **6.09%** |

---

## 8. System Architecture & Platform Modules

```text
e:\Minor Project\
├── website/                        # Standalone Institutional Overview Portal (HTML/CSS/JS + Leaflet + Chart.js)
│   ├── index.html                  # Live India mini-map, Quick City Risk Check, 14-yr chart, 7-model ROC-AUC
│   └── india_states.geojson
├── frontend/                       # Next.js 16 (App Router + TypeScript + Tailwind CSS + Leaflet + Recharts)
│   └── src/app/
│       ├── page.tsx                # Surveillance Map (2027 ENSO Forecast, Live Open-Meteo, 2009–2022 Actuals, Any-City)
│       ├── simulator/page.tsx      # Counterfactual Climate Simulator (7-model consensus + live TreeSHAP)
│       ├── analytics/page.tsx      # 7-Model Benchmarks, 2009–2022 Trend, Holdout Curves & Global SHAP
│       └── predict/page.tsx        # Batch CSV Upload, Bulk Risk Scoring & CSV Export
└── backend/                        # Python FastAPI ML & Geospatial Inference Server
    ├── app/main.py                 # REST API (/api/health, /api/overview, /api/states/{code}, /api/simulate, /api/analytics, /api/epiclim, /api/predict-city, /api/predict-batch)
    ├── scripts/
    │   ├── fetch_and_build_dataset.py  # NASA POWER ingestion + 0%-synthetic EpiClim fusion
    │   ├── process_epiclim_dengue.py   # Extracts Dengue-only subset & 346 district hotspots
    │   ├── train.py                    # Trains & benchmarks all 7 models + TreeSHAP + 2027 refit
    │   └── verify_ablation.py          # Dataset ablation study & biological sanity checks
    ├── Dockerfile                  # Production container (port 7860, libgomp1)
    └── requirements.txt
```

---

## 9. Limitations & Future Scope

- **Current Granularity:** Publicly available historical dengue records in India (EpiClim/IDSP) are reported at the **district/state** level (`346` districts across `29` states/UTs) from `2009–2022`. For the Any-City Live Predictor, exact GPS weather and population are fetched live via Open-Meteo while prior-week case momentum is anchored to the parent state's real historical EpiClim seasonal average.
- **Future Scope:** Direct authenticated integration with the Government of India's restricted **IDSP-IHIP** portal and municipal corporation surveillance feeds (MCD, BMC, BBMP, KMC) would allow the exact same ML pipeline to operate at **ward-level micro-hotspot resolution** in real time.

---

## 10. Running Locally & Reproducibility

### 1. Start the FastAPI Backend (Port `8000`)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000
```

### 2. Start the Next.js Analytics App (Port `3000`)
```powershell
cd frontend
npm install
npm run dev
```

### 3. Start the Overview Portal (Port `3001`)
```powershell
cd website
..\backend\.venv\Scripts\python.exe -m http.server 3001 --bind 127.0.0.1
```

### Re-running Training & Verification
```powershell
cd backend
.\.venv\Scripts\python.exe scripts\fetch_and_build_dataset.py
.\.venv\Scripts\python.exe scripts\train.py
.\.venv\Scripts\python.exe scripts\verify_ablation.py
```

---

## 11. Team & Supervision

- **Mohammed Rehan Khan**
- **Wasim Mahmudur Rahman**
- **Project Guide:** Dr. C. Gokulnath
