"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CloudRain,
  Droplets,
  MapPin,
  Printer,
  Radio,
  Search,
  Sparkles,
  Thermometer,
  Users,
  Calendar,
  X,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  fetchEpiClimDistricts,
  fetchOverview,
  fetchStateDetail,
  predictAnyCity,
  RISK_STYLES,
  type CityPredictionResponse,
  type EpiClimResponse,
  type OverviewResponse,
  type StateDetailResponse,
  type StateOverview,
} from "@/lib/api";

const IndiaHotspotMap = dynamic(
  () => import("@/components/IndiaHotspotMap").then((m) => m.IndiaHotspotMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-[540px] lg:h-[600px] w-full bg-slate-100 flex items-center justify-center text-sm text-slate-500">
        Initializing India geospatial layers...
      </div>
    ),
  }
);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function SurveillanceDashboardPage() {
  const [mode, setMode] = useState<"historical" | "live" | "forecast2027">("forecast2027");
  const [granularity, setGranularity] = useState<"monthly" | "weekly">("monthly");
  const [selectedMonth, setSelectedMonth] = useState<number>(9);
  const [scenario, setScenario] = useState<"normal" | "lanina" | "elnino">("normal");
  const [selectedYear, setSelectedYear] = useState<number | undefined>(undefined);
  const [selectedWeek, setSelectedWeek] = useState<string | undefined>(undefined);
  const isHistorical = mode === "historical";
  const isMonthly = granularity === "monthly" && mode !== "live";
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCode, setSelectedCode] = useState<string>("WB");
  const [stateDetail, setStateDetail] = useState<StateDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [layerMode, setLayerMode] = useState<"both" | "choropleth" | "hotspots">("both");
  const [showEpiClim, setShowEpiClim] = useState(false);
  const [epiclimData, setEpiclimData] = useState<EpiClimResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [regionFilter, setRegionFilter] = useState<string>("All");

  // Any Indian City / Town Live Predictor state
  const [cityInput, setCityInput] = useState("");
  const [cityResult, setCityResult] = useState<CityPredictionResponse | null>(null);
  const [cityLoading, setCityLoading] = useState(false);
  const [cityError, setCityError] = useState<string | null>(null);

  const handleCitySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = cityInput.trim();
    if (!q) return;
    setCityLoading(true);
    setCityError(null);
    try {
      const res = await predictAnyCity(q);
      setCityResult(res);
      setSelectedCode(res.matched_state_code);
    } catch (err) {
      setCityError(err instanceof Error ? err.message : "Could not forecast city");
    } finally {
      setCityLoading(false);
    }
  };

  // Lazy-load EpiClim 346-district overlay only when user toggles it on
  useEffect(() => {
    if (!showEpiClim || epiclimData) return;
    fetchEpiClimDistricts()
      .then(setEpiclimData)
      .catch(() => {});
  }, [showEpiClim, epiclimData]);

  // Load national overview whenever mode, granularity, month, scenario, year, or week changes
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchOverview(mode, selectedWeek, selectedYear, scenario, granularity, selectedMonth)
      .then((data) => {
        if (!active) return;
        setOverview(data);
        if (mode === "historical") {
          if (!selectedYear) setSelectedYear(data.selected_year);
          if (granularity === "weekly" && !selectedWeek) setSelectedWeek(data.selected_week);
        } else if (mode === "forecast2027") {
          if (granularity === "weekly" && (!selectedWeek || !selectedWeek.startsWith("2027-"))) {
            setSelectedWeek(data.selected_week);
          }
        }
        if (data.states.length > 0 && !data.states.some((s) => s.code === selectedCode)) {
          setSelectedCode(data.states[0].code);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to reach surveillance API");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode, granularity, selectedMonth, scenario, selectedYear, selectedWeek]);

  // Load state curve synced to active mode, granularity, year, and scenario
  useEffect(() => {
    if (!selectedCode) return;
    let active = true;
    setDetailLoading(true);
    fetchStateDetail(selectedCode, mode, granularity, selectedYear, scenario)
      .then((d) => {
        if (active) setStateDetail(d);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCode, mode, granularity, selectedYear, scenario]);

  const selectedState: StateOverview | null = useMemo(() => {
    if (!overview) return null;
    return overview.states.find((s) => s.code === selectedCode) || overview.states[0] || null;
  }, [overview, selectedCode]);

  const filteredStates = useMemo(() => {
    if (!overview) return [];
    const q = searchQuery.trim().toLowerCase();
    return overview.states.filter((s) => {
      const matchRegion = regionFilter === "All" || s.region === regionFilter;
      const matchQuery =
        !q ||
        s.state.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q);
      return matchRegion && matchQuery;
    });
  }, [overview, searchQuery, regionFilter]);

  const weekIndex = useMemo(() => {
    if (!overview || !selectedWeek) return 0;
    const idx = overview.available_weeks.indexOf(selectedWeek);
    return idx >= 0 ? idx : overview.available_weeks.length - 1;
  }, [overview, selectedWeek]);

  return (
    <div className="space-y-5">
      {/* Page Header + Mode Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#BAE0FD] pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            India Dengue Outbreak Hotspot Map
          </h1>
        </div>

        {/* 2027 Forecast vs Live Open-Meteo vs Historical Actuals (2009-2022) */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-[#BAE0FD] bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => {
                setMode("forecast2027");
                setSelectedWeek(undefined);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm transition-colors ${
                mode === "forecast2027"
                  ? "bg-[#EAB308] text-slate-900 font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              2027 Forecast
            </button>
            <button
              type="button"
              onClick={() => setMode("live")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm transition-colors ${
                mode === "live"
                  ? "bg-[#EAB308] text-slate-900 font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              Live Open-Meteo
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("historical");
                setSelectedWeek(undefined);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm transition-colors ${
                mode === "historical"
                  ? "bg-[#EAB308] text-slate-900 font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              Historical Actuals (2009–2022)
            </button>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#BAE0FD] bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 print:hidden"
            title="Print or save this surveillance brief as PDF"
          >
            <Printer className="h-3.5 w-3.5" />
            Export Brief
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <strong>Backend unreachable:</strong> {error}. Make sure FastAPI is running on port 8000.
        </div>
      )}

      {/* Any Indian City / Town Live Forecast Bar */}
      <div className="bg-white border border-[#BAE0FD] rounded-lg p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
        <form onSubmit={handleCitySearch} className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 shrink-0">
            <MapPin className="h-4 w-4 text-[#0369A1]" />
            <span>Any Indian City / Town Live Forecast:</span>
          </div>
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder="Enter any Indian city or town (e.g. Indore, Silchar, Surat, Mysuru, Varanasi, Coimbatore)..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#BAE0FD] rounded-md bg-slate-50/50 focus:bg-white focus:outline-none focus:border-[#0284C7]"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={cityLoading || cityInput.trim().length < 2}
              className="px-3.5 py-1.5 rounded-md bg-[#EAB308] text-slate-900 font-semibold text-xs font-medium hover:bg-[#0c3e4b] disabled:opacity-50 transition-colors"
            >
              {cityLoading ? "Fetching Live Weather..." : "Forecast City"}
            </button>
            {cityResult && (
              <button
                type="button"
                onClick={() => {
                  setCityResult(null);
                  setCityError(null);
                  setCityInput("");
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#BAE0FD] text-xs text-slate-600 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        </form>

        {cityError && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">{cityError}</div>}

        {cityResult && (
          <div className="border-t border-slate-100 pt-3 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-4">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  {cityResult.city}, {cityResult.state}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    RISK_STYLES[cityResult.risk_level].badgeBg
                  } ${RISK_STYLES[cityResult.risk_level].badgeText} ${RISK_STYLES[cityResult.risk_level].badgeBorder}`}
                >
                  {cityResult.risk_level} ({cityResult.risk_score}/100)
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                {cityResult.lat}°N, {cityResult.lon}°E · Pop {cityResult.population.toLocaleString()} ·{" "}
                {cityResult.gov_response.alert_code}
              </div>
            </div>

            <div className="lg:col-span-3 flex items-center gap-4 text-xs">
              <div>
                <div className="text-[10px] text-slate-400 uppercase">Predicted (7d)</div>
                <div className="text-lg font-mono font-semibold text-slate-900">
                  {cityResult.predicted_cases.toLocaleString()} <span className="text-[11px] font-sans font-normal text-slate-500">cases</span>
                </div>
              </div>
              <div className="border-l border-[#BAE0FD] pl-3 font-mono text-[11px] text-slate-700 space-y-0.5">
                <div>Rain: {cityResult.weather.rainfall_7d_mm} mm (2w lag: {cityResult.weather.rain_lag2_mm})</div>
                <div>{cityResult.weather.temp_mean_c}°C · {cityResult.weather.humidity_pct}% RH</div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                7-Model Live Consensus ({cityResult.city})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(cityResult.model_comparison).map(([m, v]) => (
                  <span
                    key={m}
                    className={`px-2 py-0.5 rounded-xs border text-[11px] font-mono ${
                      m === cityResult.model_used
                        ? "border-[#0F4C5C] bg-[#F0F7FF] text-[#0369A1] font-semibold"
                        : "border-[#BAE0FD] bg-slate-50 text-slate-600"
                    }`}
                  >
                    {m.replace("HistGradientBoosting", "HistGB").replace("MLP Neural Network", "MLP").replace("Ridge Regression", "Ridge")}:{" "}
                    {v}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* National KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#BAE0FD] rounded-lg p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>
              {isHistorical
                ? isMonthly
                  ? "Actual Monthly Cases"
                  : "Actual Reported Cases"
                : isMonthly
                  ? "Predicted Monthly Cases"
                  : "Predicted Weekly Cases"}
            </span>
            <Activity className="h-4 w-4 text-[#0369A1]" />
          </div>
          {loading ? (
            <div className="mt-2.5 space-y-2 animate-pulse">
              <div className="h-7 w-24 rounded-sm bg-[#E0F0FE]" />
              <div className="h-3 w-32 rounded-sm bg-[#F0F7FF]" />
            </div>
          ) : (
            <>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {overview
                    ? (isHistorical
                        ? (overview.summary.total_actual_cases ?? 0)
                        : overview.summary.total_predicted_cases
                      ).toLocaleString()
                    : "—"}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Window: <span className="font-mono text-slate-700">{overview?.selected_week || "—"}</span>
              </div>
            </>
          )}
        </div>

        <div className="bg-white border border-[#BAE0FD] rounded-lg p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Active High / Critical Alerts</span>
            <AlertTriangle className="h-4 w-4 text-red-600" />
          </div>
          {loading ? (
            <div className="mt-2.5 space-y-2 animate-pulse">
              <div className="h-7 w-20 rounded-sm bg-[#E0F0FE]" />
              <div className="h-3 w-28 rounded-sm bg-[#F0F7FF]" />
            </div>
          ) : (
            <>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {overview ? overview.summary.critical_hotspots + overview.summary.high_risk_states : "—"}
                </span>
                <span className="text-xs text-slate-500">of 29 states</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                <span className="font-medium text-red-700">{overview?.summary.critical_hotspots ?? 0} Critical</span> ·{" "}
                <span className="font-medium text-orange-700">{overview?.summary.high_risk_states ?? 0} High</span>
              </div>
            </>
          )}
        </div>

        <div className="bg-white border border-[#BAE0FD] rounded-lg p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>National Climate Mean</span>
            <CloudRain className="h-4 w-4 text-sky-700" />
          </div>
          {loading ? (
            <div className="mt-2.5 space-y-2 animate-pulse">
              <div className="h-7 w-24 rounded-sm bg-[#E0F0FE]" />
              <div className="h-3 w-36 rounded-sm bg-[#F0F7FF]" />
            </div>
          ) : (
            <>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {overview ? `${overview.summary.avg_rainfall_mm} mm` : "—"}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono">
                {overview ? `${overview.summary.avg_temp_c}°C avg · ${overview.summary.avg_humidity_pct}% RH` : "—"}
              </div>
            </>
          )}
        </div>

        <div className="bg-white border border-[#BAE0FD] rounded-lg p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Highest Risk Jurisdiction</span>
            <MapPin className="h-4 w-4 text-orange-600" />
          </div>
          {loading ? (
            <div className="mt-2.5 space-y-2 animate-pulse">
              <div className="h-7 w-32 rounded-sm bg-[#E0F0FE]" />
              <div className="h-3 w-36 rounded-sm bg-[#F0F7FF]" />
            </div>
          ) : (
            <>
              <div className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 truncate">
                {overview?.summary.top_hotspot || "—"}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {overview?.states[0]
                  ? `${(isHistorical
                      ? (overview.states[0].actual_cases ?? 0)
                      : overview.states[0].predicted_cases
                    ).toLocaleString()} cases · Score ${overview.states[0].risk_score}/100`
                  : "—"}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Main Split Workspace: Interactive India Map (Left 8 cols) + State Epidemiological Brief (Right 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Map Panel */}
        <div className="lg:col-span-8 bg-white border border-[#BAE0FD] rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#BAE0FD] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Geospatial Risk Distribution</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowEpiClim((v) => !v)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                  showEpiClim
                    ? "bg-blue-900 text-white border-blue-900"
                    : "bg-white text-slate-700 border-[#BAE0FD] hover:bg-slate-50"
                }`}
                title="Overlay 346 real Indian district dengue outbreak hotspots from Zenodo EpiClim / IDSP"
              >
                EpiClim Districts ({epiclimData?.unique_districts ?? 346})
              </button>
              <div className="inline-flex rounded-md border border-[#BAE0FD] bg-slate-50 p-0.5 text-[11px]">
                {(["both", "choropleth", "hotspots"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setLayerMode(m)}
                    className={`px-2.5 py-1 rounded-xs font-medium capitalize transition-colors ${
                      layerMode === m ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {m === "both" ? "Combined" : m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Monthly (12-Month Horizontal Bar) or Weekly Timeline Scrubber */}
          {(mode === "historical" || mode === "forecast2027") && overview && (
            <div className="px-4 py-2.5 bg-slate-50 border-b border-[#BAE0FD] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#BAE0FD]/70">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Monthly vs Weekly Toggle */}
                  <div className="inline-flex rounded-md border border-[#BAE0FD] bg-white p-0.5 text-[11px]">
                    {(["monthly", "weekly"] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGranularity(g)}
                        className={`px-2.5 py-1 rounded-xs font-medium capitalize transition-colors ${
                          granularity === g
                            ? "bg-[#0369A1] text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>

                  {mode === "historical" ? (
                    <select
                      value={selectedYear ?? overview.selected_year}
                      onChange={(e) => {
                        setSelectedYear(Number(e.target.value));
                        setSelectedWeek(undefined);
                      }}
                      aria-label="Select archive year"
                      className="font-mono text-xs bg-white border border-[#BAE0FD] px-2 py-1 rounded-xs text-slate-900 font-semibold focus:outline-none focus:border-[#0284C7]"
                    >
                      {overview.available_years
                        .slice()
                        .reverse()
                        .map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <span className="font-mono text-xs bg-[#E0F0FE] border border-[#BAE0FD] px-2 py-1 rounded-xs text-[#0C4A6E] font-semibold">
                      2027
                    </span>
                  )}
                </div>

                {mode === "forecast2027" && (
                  <div className="inline-flex rounded-md border border-[#BAE0FD] bg-white p-0.5 text-[11px]">
                    {(
                      [
                        { id: "normal", label: "Normal Monsoon" },
                        { id: "lanina", label: "La Niña (+25% Rain)" },
                        { id: "elnino", label: "El Niño (-22% Rain)" },
                      ] as const
                    ).map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => setScenario(sc.id)}
                        className={`px-2.5 py-1 rounded-xs font-medium transition-colors ${
                          scenario === sc.id
                            ? "bg-[#EAB308] text-slate-900 font-semibold"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {sc.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {granularity === "monthly" ? (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {MONTHS.map((mName, idx) => {
                    const mNum = idx + 1;
                    const active = selectedMonth === mNum;
                    return (
                      <button
                        key={mName}
                        type="button"
                        onClick={() => setSelectedMonth(mNum)}
                        className={`flex-1 min-w-[46px] py-1.5 px-2 rounded-md text-xs font-mono font-medium border transition-colors ${
                          active
                            ? "bg-[#EAB308] text-slate-900 border-[#CA8A04] font-semibold shadow-2xs"
                            : "bg-white text-slate-600 border-[#BAE0FD] hover:bg-[#F0F7FF] hover:text-[#0C4A6E]"
                        }`}
                      >
                        {mName}
                      </button>
                    );
                  })}
                </div>
              ) : (
                overview.available_weeks.length > 0 && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-700 shrink-0">
                      <span>Week of</span>
                      <span className="font-mono bg-white border border-[#BAE0FD] px-2 py-0.5 rounded-xs text-[#0369A1]">
                        {selectedWeek || overview.selected_week}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={overview.available_weeks.length - 1}
                      value={weekIndex}
                      onChange={(e) => setSelectedWeek(overview.available_weeks[Number(e.target.value)])}
                      className="w-full accent-[#0284C7] cursor-pointer"
                      aria-label="Select surveillance week"
                    />
                    <div className="text-[11px] font-mono text-slate-500 shrink-0">
                      {overview.available_weeks[0]} → {overview.available_weeks[overview.available_weeks.length - 1]}
                    </div>
                  </div>
                )
              )}
            </div>
          )}

          {loading && !overview ? (
            <div className="h-[540px] lg:h-[600px] flex flex-col items-center justify-center gap-3 bg-[#F0F7FF]/60">
              <div className="h-6 w-6 rounded-full border-2 border-[#BAE0FD] border-t-[#0369A1] animate-spin" />
              <div className="text-xs font-medium text-[#0C4A6E]">Loading geospatial surveillance feed...</div>
            </div>
          ) : (
            <div className="relative">
              {loading && (
                <div className="absolute top-0 left-0 right-0 z-[500] h-1 bg-[#E0F0FE] overflow-hidden">
                  <div className="h-full w-1/2 bg-[#EAB308] animate-pulse" />
                </div>
              )}
              <IndiaHotspotMap
                states={overview?.states || []}
                selectedCode={selectedCode}
                onSelectState={setSelectedCode}
                layerMode={layerMode}
                isHistoricalActuals={isHistorical}
                showEpiClim={showEpiClim}
                epiclimDistricts={epiclimData?.districts || []}
                searchedCity={cityResult}
              />
            </div>
          )}
        </div>

        {/* Right Side Panel: State Epidemiological Brief */}
        <div className="lg:col-span-4 bg-white border border-[#BAE0FD] rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 space-y-4">
          {loading && !selectedState ? (
            <div className="space-y-4 animate-pulse">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div className="space-y-2">
                  <div className="h-3 w-28 rounded-sm bg-[#F0F7FF]" />
                  <div className="h-6 w-40 rounded-sm bg-[#E0F0FE]" />
                </div>
                <div className="h-6 w-16 rounded-full bg-[#E0F0FE]" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="h-20 rounded-md bg-[#F0F7FF]" />
                <div className="h-20 rounded-md bg-[#F0F7FF]" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="h-12 rounded-md bg-[#F0F7FF]" />
                <div className="h-12 rounded-md bg-[#F0F7FF]" />
                <div className="h-12 rounded-md bg-[#F0F7FF]" />
                <div className="h-12 rounded-md bg-[#F0F7FF]" />
              </div>
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="h-3 w-36 rounded-sm bg-[#E0F0FE]" />
                <div className="h-2 w-full rounded-full bg-[#F0F7FF]" />
                <div className="h-2 w-5/6 rounded-full bg-[#F0F7FF]" />
                <div className="h-2 w-2/3 rounded-full bg-[#F0F7FF]" />
              </div>
              <div className="h-32 rounded-md bg-[#F0F7FF]" />
            </div>
          ) : selectedState ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    {selectedState.region} India · {selectedState.city}
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                    {selectedState.state}{" "}
                    <span className="text-xs font-mono font-normal text-slate-400">({selectedState.code})</span>
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                    RISK_STYLES[selectedState.risk_level].badgeBg
                  } ${RISK_STYLES[selectedState.risk_level].badgeText} ${
                    RISK_STYLES[selectedState.risk_level].badgeBorder
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${RISK_STYLES[selectedState.risk_level].dot}`} />
                  {selectedState.risk_level}
                </span>
              </div>

              {/* Prediction & Risk Score */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-md border border-[#BAE0FD] bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">
                    {isHistorical
                      ? isMonthly
                        ? "Actual Monthly Cases"
                        : "Actual Reported Cases"
                      : isMonthly
                        ? "Predicted Monthly Cases"
                        : "Predicted Weekly Cases"}
                  </div>
                  <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {(isHistorical
                      ? (selectedState.actual_cases ?? 0)
                      : selectedState.predicted_cases
                    ).toLocaleString()}
                  </div>
                  {isHistorical && (
                    <div className="text-[11px] text-slate-500 mt-0.5">EpiClim / IDSP observed</div>
                  )}
                </div>
                <div className="rounded-md border border-[#BAE0FD] bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">Composite Risk Index</div>
                  <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {selectedState.risk_score}
                    <span className="text-xs font-normal text-slate-400"> / 100</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-1.5">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${selectedState.risk_score}%`,
                        backgroundColor: RISK_STYLES[selectedState.risk_level].fill,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Climate & Demographic Indicators */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex items-center gap-2 border border-slate-100 rounded-md px-2.5 py-2">
                  <CloudRain className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                  <div>
                    <div className="text-[10px] text-slate-400">Rainfall (2w lag)</div>
                    <div className="font-mono font-medium text-slate-800">
                      {selectedState.rainfall_mm} mm ({selectedState.rain_lag2_mm})
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 border border-slate-100 rounded-md px-2.5 py-2">
                  <Thermometer className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <div>
                    <div className="text-[10px] text-slate-400">Mean / Max Temp</div>
                    <div className="font-mono font-medium text-slate-800">
                      {selectedState.temp_mean_c}°C / {selectedState.temp_max_c}°C
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 border border-slate-100 rounded-md px-2.5 py-2">
                  <Droplets className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                  <div>
                    <div className="text-[10px] text-slate-400">Relative Humidity</div>
                    <div className="font-mono font-medium text-slate-800">{selectedState.humidity_pct}%</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 border border-slate-100 rounded-md px-2.5 py-2">
                  <Users className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  <div>
                    <div className="text-[10px] text-slate-400">Pop. Density</div>
                    <div className="font-mono font-medium text-slate-800">
                      {selectedState.pop_density.toLocaleString()}/km²
                    </div>
                  </div>
                </div>
              </div>

              {/* SHAP Explainability Drivers */}
              <div className="border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    SHAP Risk Attribution
                  </h3>
                  <span className="text-[10px] text-slate-400">Log-case contribution</span>
                </div>
                <div className="space-y-2">
                  {selectedState.top_drivers.map((d) => {
                    const widthPct = Math.min(100, Math.abs(d.shap_impact) * 140);
                    const isUp = d.shap_impact >= 0;
                    return (
                      <div key={d.feature} className="text-xs">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-slate-700 truncate pr-2">{d.label}</span>
                          <span
                            className={`font-mono text-[11px] font-medium ${
                              isUp ? "text-red-700" : "text-emerald-700"
                            }`}
                          >
                            {isUp ? "+" : ""}
                            {d.shap_impact.toFixed(3)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${isUp ? "bg-red-500" : "bg-emerald-500"}`}
                            style={{ width: `${Math.max(6, widthPct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Synced Epidemiological Curve (Monthly 12-pt or Weekly 52-pt) */}
              <div className="border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    {isMonthly ? "12-Month Epidemiological Curve" : "52-Week Epidemiological Curve"}
                  </h3>
                  <span className="text-[10px] text-slate-400">
                    {stateDetail?.series_label || (mode === "forecast2027" ? "2027 Forecast" : "Actual vs Model")}
                  </span>
                </div>
                <div className="h-36 w-full">
                  {detailLoading || !stateDetail ? (
                    <div className="h-full flex items-center justify-center text-xs text-slate-400">
                      Loading curve...
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={stateDetail.history_52w} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis
                          dataKey="week"
                          tick={{ fontSize: 10, fill: "#64748B" }}
                          tickFormatter={(v) => (isMonthly ? String(v).slice(0, 3) : String(v).slice(5, 7))}
                          interval={isMonthly ? 1 : 8}
                        />
                        <YAxis tick={{ fontSize: 10, fill: "#64748B" }} />
                        <Tooltip
                          contentStyle={{
                            fontSize: 11,
                            borderRadius: 6,
                            border: "1px solid #E2E8F0",
                          }}
                        />
                        {mode !== "forecast2027" && (
                          <Area
                            type="monotone"
                            dataKey="actual_cases"
                            name="Actual"
                            stroke="#94A3B8"
                            fill="#E2E8F0"
                            fillOpacity={0.5}
                            strokeWidth={1.5}
                          />
                        )}
                        <Area
                          type="monotone"
                          dataKey="predicted_cases"
                          name="Predicted"
                          stroke="#0284C7"
                          fill="#0284C7"
                          fillOpacity={0.14}
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
                <div className="mt-2 text-[10px] text-slate-400">
                  Weather feed: <span className="text-slate-600">{selectedState.weather_source}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="text-sm text-slate-500 py-10 text-center">Select a state on the map to inspect.</div>
          )}
        </div>
      </div>

      {/* State Surveillance Registry Table */}
      <div className="bg-white border border-[#BAE0FD] rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#BAE0FD] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">State-Level Surveillance Table</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter state or city..."
                className="pl-8 pr-3 py-1.5 text-xs border border-[#BAE0FD] rounded-md bg-white focus:outline-none focus:border-[#0284C7]"
              />
            </div>
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-[#BAE0FD] rounded-md bg-white text-slate-700 focus:outline-none focus:border-[#0284C7]"
            >
              {["All", "North", "South", "East", "West", "Central", "Northeast"].map((r) => (
                <option key={r} value={r}>
                  {r === "All" ? "All Regions" : r}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#BAE0FD] text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">State / UT</th>
                <th className="px-4 py-2.5 font-semibold">Urban Hub</th>
                <th className="px-4 py-2.5 font-semibold text-right">
                  {isHistorical ? "Actual Cases" : "Predicted Cases"}
                </th>
                <th className="px-4 py-2.5 font-semibold">Risk Tier</th>
                <th className="px-4 py-2.5 font-semibold text-right">Rainfall (mm)</th>
                <th className="px-4 py-2.5 font-semibold text-right">2w Lag Rain</th>
                <th className="px-4 py-2.5 font-semibold text-right">Temp (°C)</th>
                <th className="px-4 py-2.5 font-semibold text-right">Humidity</th>
                <th className="px-4 py-2.5 font-semibold text-right">Pop. Density</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && filteredStates.length === 0
                ? Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="px-4 py-3"><div className="h-3.5 w-28 rounded-sm bg-[#E0F0FE]" /></td>
                      <td className="px-4 py-3"><div className="h-3.5 w-20 rounded-sm bg-[#F0F7FF]" /></td>
                      <td className="px-4 py-3"><div className="h-3.5 w-10 ml-auto rounded-sm bg-[#E0F0FE]" /></td>
                      <td className="px-4 py-3"><div className="h-4 w-16 rounded-full bg-[#F0F7FF]" /></td>
                      <td className="px-4 py-3"><div className="h-3.5 w-10 ml-auto rounded-sm bg-[#F0F7FF]" /></td>
                      <td className="px-4 py-3"><div className="h-3.5 w-10 ml-auto rounded-sm bg-[#F0F7FF]" /></td>
                      <td className="px-4 py-3"><div className="h-3.5 w-10 ml-auto rounded-sm bg-[#F0F7FF]" /></td>
                      <td className="px-4 py-3"><div className="h-3.5 w-10 ml-auto rounded-sm bg-[#F0F7FF]" /></td>
                      <td className="px-4 py-3"><div className="h-3.5 w-12 ml-auto rounded-sm bg-[#F0F7FF]" /></td>
                    </tr>
                  ))
                : filteredStates.map((st) => {
                const isSelected = st.code === selectedCode;
                return (
                  <tr
                    key={st.code}
                    onClick={() => setSelectedCode(st.code)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-[#F0F7FF]" : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {st.state} <span className="font-mono text-[10px] text-slate-400 ml-1">{st.code}</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{st.city}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {(isHistorical ? (st.actual_cases ?? 0) : st.predicted_cases).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                          RISK_STYLES[st.risk_level].badgeBg
                        } ${RISK_STYLES[st.risk_level].badgeText} ${RISK_STYLES[st.risk_level].badgeBorder}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${RISK_STYLES[st.risk_level].dot}`} />
                        {st.risk_level}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {st.rainfall_mm.toFixed(1)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {st.rain_lag2_mm.toFixed(1)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {st.temp_mean_c.toFixed(1)}°
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {st.humidity_pct.toFixed(0)}%
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                      {st.pop_density.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
