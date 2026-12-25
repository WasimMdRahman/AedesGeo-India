const DEFAULT_PROD_API = "https://aedesgeo-india.onrender.com";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ? "http://127.0.0.1:8000"
    : DEFAULT_PROD_API);

export type RiskLevel = "Low" | "Moderate" | "High" | "Critical";

export interface ShapDriver {
  feature: string;
  label: string;
  value: number;
  shap_impact: number;
  direction: "increases" | "decreases";
}

export interface GovResponse {
  program: string;
  alert_code: string;
  actions: string[];
  resources: {
    hospital_beds: number;
    ns1_test_kits: number;
    platelet_units: number;
    fogging_teams: number;
  };
}

export interface StateOverview {
  code: string;
  state: string;
  city: string;
  region: string;
  lat: number;
  lon: number;
  pop_density: number;
  urban_pct: number;
  predicted_cases: number;
  actual_cases: number | null;
  risk_level: RiskLevel;
  risk_score: number;
  rainfall_mm: number;
  rain_lag2_mm: number;
  temp_mean_c: number;
  temp_max_c: number;
  humidity_pct: number;
  weather_source: string;
  top_drivers: ShapDriver[];
  gov_response?: GovResponse;
}

export interface OverviewResponse {
  mode: "historical" | "live" | "forecast2027";
  granularity?: "monthly" | "weekly";
  scenario?: "normal" | "lanina" | "elnino" | null;
  selected_year: number;
  selected_month?: number;
  available_years: number[];
  selected_week: string;
  available_weeks: string[];
  best_model: string;
  summary: {
    total_predicted_cases: number;
    total_actual_cases: number | null;
    critical_hotspots: number;
    high_risk_states: number;
    avg_rainfall_mm: number;
    avg_humidity_pct: number;
    avg_temp_c: number;
    top_hotspot: string | null;
    estimated_hospital_beds?: number;
    estimated_ns1_kits?: number;
  };
  states: StateOverview[];
}

export interface StateHistoryPoint {
  week: string;
  actual_cases: number | null;
  predicted_cases: number;
  rainfall_mm: number;
  temp_mean_c: number;
  humidity_pct: number;
}

export interface StateDetailResponse {
  meta: {
    code: string;
    state: string;
    city: string;
    region: string;
    lat: number;
    lon: number;
    pop_density: number;
    urban_pct: number;
    annual_baseline: number;
    climate_source: string;
    p50_cases: number;
    p75_cases: number;
    p90_cases: number;
    max_weekly_cases: number;
  };
  series_label?: string;
  history_52w: StateHistoryPoint[];
}

export interface SimulationRequest {
  state_code: string;
  rainfall_mm: number;
  rain_lag2_mm: number;
  rain_lag3_mm: number;
  temp_mean_c: number;
  humidity_pct: number;
  prev_week_cases: number;
  week_of_year: number;
  model_name?: string;
}

export interface SimulationResponse {
  state_code: string;
  state: string;
  city: string;
  model_used: string;
  predicted_cases: number;
  risk_level: RiskLevel;
  risk_score: number;
  week_over_week_change_pct: number;
  model_comparison: Record<string, number>;
  shap_drivers: ShapDriver[];
}

export interface AnalyticsResponse {
  dataset_summary: {
    rows: number;
    states: number;
    date_range: [string, string];
    nasa_power_states_fetched: number;
    fallback_states: number;
    climate_sources: string[];
    epidemiology_reference: string;
    demographics_reference: string;
  };
  evaluation: {
    best_model: string;
    synthetic_data_pct?: number;
    split_strategy: string;
    holdout_year?: number | string;
    train_rows: number;
    test_rows: number;
    feature_count: number;
    benchmarks: Array<{
      model: string;
      family?: string;
      mae: number;
      rmse: number;
      r2: number;
      roc_auc?: number;
      log_corr?: number;
      smape_pct: number;
      train_seconds: number;
    }>;
    shap_importance: Array<{
      feature: string;
      label: string;
      mean_abs_shap: number;
      share_pct: number;
    }>;
    national_2024_series: Array<{
      week: string;
      actual: number;
      predicted: number;
      xgb: number;
      lgbm: number;
      rf: number;
      mlp?: number;
    }>;
    state_accuracy_2024: Array<{
      state_code: string;
      state: string;
      total_actual_2024: number;
      total_predicted_2024: number;
      mae: number;
      rmse: number;
      r2: number;
      smape_pct: number;
    }>;
    annual_trend_2000_2026?: Array<{
      year: number;
      total_cases: number;
      avg_temp_c: number;
      avg_weekly_rain_mm: number;
      avg_humidity_pct: number;
    }>;
  };
}

export interface BatchPredictionResponse {
  rows_processed: number;
  model_used: string;
  high_or_critical: number;
  predictions: Array<{
    row: number;
    state_code: string;
    state: string;
    rainfall_mm: number;
    temp_mean_c: number;
    humidity_pct: number;
    pop_density: number;
    predicted_cases: number;
    risk_level: RiskLevel;
    risk_score: number;
  }>;
}

export async function fetchOverview(
  mode: "historical" | "live" | "forecast2027",
  week?: string,
  year?: number,
  scenario: "normal" | "lanina" | "elnino" = "normal",
  granularity: "monthly" | "weekly" = "monthly",
  month: number = 9
): Promise<OverviewResponse> {
  const qs = new URLSearchParams({ mode, granularity });
  if (year && mode === "historical") qs.set("year", String(year));
  if (granularity === "monthly" && mode !== "live") qs.set("month", String(month));
  if (granularity === "weekly" && week && (mode === "historical" || mode === "forecast2027")) qs.set("week", week);
  if (mode === "forecast2027") qs.set("scenario", scenario);
  const res = await fetch(`${API_BASE}/api/overview?${qs.toString()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error (${res.status})`);
  return res.json();
}

export async function fetchStateDetail(
  code: string,
  mode: "historical" | "live" | "forecast2027" = "forecast2027",
  granularity: "monthly" | "weekly" = "monthly",
  year?: number,
  scenario: "normal" | "lanina" | "elnino" = "normal"
): Promise<StateDetailResponse> {
  const qs = new URLSearchParams({ mode, granularity, scenario });
  if (year && mode === "historical") qs.set("year", String(year));
  const res = await fetch(`${API_BASE}/api/states/${encodeURIComponent(code)}?${qs.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`API error (${res.status})`);
  return res.json();
}

export async function runSimulation(payload: SimulationRequest): Promise<SimulationResponse> {
  const res = await fetch(`${API_BASE}/api/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Simulation error (${res.status})`);
  return res.json();
}

export interface EpiClimDistrict {
  state: string;
  state_code: string | null;
  district: string;
  lat: number;
  lon: number;
  outbreak_events: number;
  total_cases: number;
  total_deaths: number;
  avg_temp_c: number | null;
  avg_lai: number | null;
  years: string;
}

export interface EpiClimResponse {
  source: string;
  total_dengue_events: number;
  total_reported_cases: number;
  total_reported_deaths: number;
  unique_states: number;
  unique_districts: number;
  year_range: [number, number];
  districts: EpiClimDistrict[];
}

export async function fetchEpiClimDistricts(): Promise<EpiClimResponse> {
  const res = await fetch(`${API_BASE}/api/epiclim`, { cache: "no-store" });
  if (!res.ok) throw new Error(`EpiClim API error (${res.status})`);
  return res.json();
}

export interface CityPredictionResponse {
  city: string;
  state: string;
  matched_state_code: string;
  lat: number;
  lon: number;
  population: number;
  est_pop_density: number;
  model_used: string;
  predicted_cases: number;
  risk_level: RiskLevel;
  risk_score: number;
  weather: {
    rainfall_7d_mm: number;
    rain_lag2_mm: number;
    rain_4w_total_mm: number;
    temp_mean_c: number;
    temp_max_c: number;
    humidity_pct: number;
    source: string;
  };
  model_comparison: Record<string, number>;
  top_drivers: ShapDriver[];
  gov_response: GovResponse;
}

export async function predictAnyCity(city: string): Promise<CityPredictionResponse> {
  const res = await fetch(`${API_BASE}/api/predict-city?city=${encodeURIComponent(city)}`, { cache: "no-store" });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || "City forecast failed");
  }
  return res.json();
}

export async function fetchAnalytics(): Promise<AnalyticsResponse> {
  const res = await fetch(`${API_BASE}/api/analytics`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Analytics error (${res.status})`);
  return res.json();
}

export async function uploadBatchCsv(file: File): Promise<BatchPredictionResponse> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/predict-batch`, { method: "POST", body: form });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || "Batch prediction failed");
  }
  return res.json();
}

export const RISK_STYLES: Record<
  RiskLevel,
  { badgeBg: string; badgeText: string; badgeBorder: string; fill: string; dot: string }
> = {
  Low: {
    badgeBg: "bg-emerald-50",
    badgeText: "text-emerald-800",
    badgeBorder: "border-emerald-200",
    fill: "#16A34A",
    dot: "bg-emerald-600",
  },
  Moderate: {
    badgeBg: "bg-amber-50",
    badgeText: "text-amber-800",
    badgeBorder: "border-amber-200",
    fill: "#D97706",
    dot: "bg-amber-500",
  },
  High: {
    badgeBg: "bg-orange-50",
    badgeText: "text-orange-800",
    badgeBorder: "border-orange-200",
    fill: "#EA580C",
    dot: "bg-orange-600",
  },
  Critical: {
    badgeBg: "bg-red-50",
    badgeText: "text-red-800",
    badgeBorder: "border-red-200",
    fill: "#DC2626",
    dot: "bg-red-600",
  },
};
