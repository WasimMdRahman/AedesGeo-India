"use client";

import { useEffect, useState } from "react";
import { RotateCcw, Sliders, TrendingUp, TrendingDown } from "lucide-react";
import {
  fetchOverview,
  runSimulation,
  RISK_STYLES,
  type SimulationResponse,
  type StateOverview,
} from "@/lib/api";

const PRESETS = [
  {
    name: "Peak Monsoon Surge",
    desc: "Heavy 2–3 week lagged rainfall + 84% humidity",
    values: { rainfall_mm: 145, rain_lag2_mm: 195, rain_lag3_mm: 170, temp_mean_c: 28.5, humidity_pct: 84, week_of_year: 38 },
  },
  {
    name: "Post-Monsoon Stagnation",
    desc: "Moderate current rain after heavy prior rain",
    values: { rainfall_mm: 40, rain_lag2_mm: 165, rain_lag3_mm: 140, temp_mean_c: 27.0, humidity_pct: 76, week_of_year: 41 },
  },
  {
    name: "Dry Summer Heatwave",
    desc: "High temperature (>37°C) + low humidity suppresses vectors",
    values: { rainfall_mm: 4, rain_lag2_mm: 2, rain_lag3_mm: 5, temp_mean_c: 38.5, humidity_pct: 32, week_of_year: 20 },
  },
  {
    name: "Cool Winter Baseline",
    desc: "Low temperature suppresses Aedes aegypti activity",
    values: { rainfall_mm: 8, rain_lag2_mm: 10, rain_lag3_mm: 6, temp_mean_c: 15.5, humidity_pct: 58, week_of_year: 3 },
  },
];

export default function ClimateSimulatorPage() {
  const [states, setStates] = useState<StateOverview[]>([]);
  const [stateCode, setStateCode] = useState("DL");
  const [modelName, setModelName] = useState<string>("LightGBM");

  const [rainfallMm, setRainfallMm] = useState(95);
  const [rainLag2Mm, setRainLag2Mm] = useState(140);
  const [rainLag3Mm, setRainLag3Mm] = useState(120);
  const [tempMeanC, setTempMeanC] = useState(28.5);
  const [humidityPct, setHumidityPct] = useState(80);
  const [prevWeekCases, setPrevWeekCases] = useState(220);
  const [weekOfYear, setWeekOfYear] = useState(38);

  const [result, setResult] = useState<SimulationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchOverview("historical")
      .then((d) => setStates(d.states))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      runSimulation({
        state_code: stateCode,
        rainfall_mm: rainfallMm,
        rain_lag2_mm: rainLag2Mm,
        rain_lag3_mm: rainLag3Mm,
        temp_mean_c: tempMeanC,
        humidity_pct: humidityPct,
        prev_week_cases: prevWeekCases,
        week_of_year: weekOfYear,
        model_name: modelName,
      })
        .then((res) => {
          if (active) setResult(res);
        })
        .catch((err) => {
          if (active) setError(err instanceof Error ? err.message : "Simulation failed");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [stateCode, rainfallMm, rainLag2Mm, rainLag3Mm, tempMeanC, humidityPct, prevWeekCases, weekOfYear, modelName]);

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    setRainfallMm(p.values.rainfall_mm);
    setRainLag2Mm(p.values.rain_lag2_mm);
    setRainLag3Mm(p.values.rain_lag3_mm);
    setTempMeanC(p.values.temp_mean_c);
    setHumidityPct(p.values.humidity_pct);
    setWeekOfYear(p.values.week_of_year);
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-[#BAE0FD] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            Climate &amp; Outbreak Scenario Simulator
          </h1>
        </div>
        <button
          type="button"
          onClick={() => applyPreset(PRESETS[0])}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#BAE0FD] bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset to Monsoon Baseline
        </button>
      </div>

      {/* Quick Scenario Presets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            onClick={() => applyPreset(p)}
            className="text-left bg-white border border-[#BAE0FD] hover:border-[#EAB308] rounded-lg p-3 transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.02)]"
          >
            <div className="text-xs font-semibold text-slate-900">{p.name}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{p.desc}</div>
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Parameter Controls */}
        <div className="lg:col-span-5 bg-white border border-[#BAE0FD] rounded-lg p-5 space-y-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Sliders className="h-4 w-4 text-[#0369A1]" />
            <h2 className="text-sm font-semibold text-slate-900">Input Parameters</h2>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Jurisdiction (State / UT)</label>
              <select
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-[#BAE0FD] rounded-md bg-white text-slate-900 focus:outline-none focus:border-[#0284C7]"
              >
                {states.length > 0 ? (
                  states
                    .slice()
                    .sort((a, b) => a.state.localeCompare(b.state))
                    .map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.state} ({s.code})
                      </option>
                    ))
                ) : (
                  <option value="DL">Delhi (DL)</option>
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Inference Model</label>
              <select
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-[#BAE0FD] rounded-md bg-white text-slate-900 focus:outline-none focus:border-[#0284C7]"
              >
                <option value="LightGBM">LightGBM</option>
                <option value="XGBoost">XGBoost</option>
                <option value="HistGradientBoosting">HistGradientBoosting</option>
                <option value="Random Forest">Random Forest</option>
                <option value="Extra Trees">Extra Trees</option>
                <option value="MLP Neural Network">MLP Neural Network</option>
                <option value="Ridge Regression">Ridge Regression</option>
              </select>
            </div>
          </div>

          {[
            { label: "Current Week Rainfall", value: rainfallMm, set: setRainfallMm, min: 0, max: 350, step: 5, unit: "mm" },
            { label: "Rainfall (2-Week Lag — Breeding Window)", value: rainLag2Mm, set: setRainLag2Mm, min: 0, max: 350, step: 5, unit: "mm" },
            { label: "Rainfall (3-Week Lag)", value: rainLag3Mm, set: setRainLag3Mm, min: 0, max: 350, step: 5, unit: "mm" },
            { label: "Mean Temperature", value: tempMeanC, set: setTempMeanC, min: 10, max: 44, step: 0.5, unit: "°C" },
            { label: "Relative Humidity", value: humidityPct, set: setHumidityPct, min: 15, max: 98, step: 1, unit: "%" },
            { label: "Previous Week Confirmed Cases", value: prevWeekCases, set: setPrevWeekCases, min: 0, max: 2500, step: 10, unit: "cases" },
            { label: "Epidemiological Week of Year", value: weekOfYear, set: setWeekOfYear, min: 1, max: 52, step: 1, unit: "wk" },
          ].map((ctrl) => (
            <div key={ctrl.label}>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-slate-700">{ctrl.label}</span>
                <span className="font-mono tabular-nums font-semibold text-[#0369A1]">
                  {ctrl.value} {ctrl.unit}
                </span>
              </div>
              <input
                type="range"
                min={ctrl.min}
                max={ctrl.max}
                step={ctrl.step}
                value={ctrl.value}
                onChange={(e) => ctrl.set(Number(e.target.value))}
                className="w-full accent-[#0284C7] cursor-pointer"
              />
            </div>
          ))}
        </div>

        {/* Simulation Output Panel */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white border border-[#BAE0FD] rounded-lg p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <div className="text-xs text-slate-500">
                  Simulated Forecast · {result?.state || stateCode} ({result?.city || "—"})
                </div>
                <div className="mt-1 flex items-baseline gap-3">
                  {loading && !result ? (
                    <div className="h-10 w-28 rounded-sm bg-[#E0F0FE] animate-pulse" />
                  ) : (
                    <>
                      <span className="text-4xl font-semibold font-mono tabular-nums text-slate-900">
                        {result ? result.predicted_cases.toLocaleString() : "—"}
                      </span>
                      <span className="text-sm text-slate-500">predicted weekly cases</span>
                    </>
                  )}
                </div>
              </div>
              {result && (
                <div className="flex flex-col items-end gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                      RISK_STYLES[result.risk_level].badgeBg
                    } ${RISK_STYLES[result.risk_level].badgeText} ${RISK_STYLES[result.risk_level].badgeBorder}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${RISK_STYLES[result.risk_level].dot}`} />
                    {result.risk_level} Risk ({result.risk_score}/100)
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-mono ${
                      result.week_over_week_change_pct >= 0 ? "text-red-700" : "text-emerald-700"
                    }`}
                  >
                    {result.week_over_week_change_pct >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {result.week_over_week_change_pct >= 0 ? "+" : ""}
                    {result.week_over_week_change_pct}% vs prior week
                  </span>
                </div>
              )}
            </div>

            {/* Cross-Model Consensus */}
            {result && (
              <div className="mt-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  7-Model Ensemble Consensus {loading && "(updating...)"}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {Object.entries(result.model_comparison).map(([mName, val]) => {
                    const isActive = mName === result.model_used;
                    return (
                      <button
                        type="button"
                        key={mName}
                        onClick={() => setModelName(mName)}
                        className={`text-left rounded-md border p-2.5 transition-colors ${
                          isActive
                            ? "border-[#EAB308] bg-[#FEFCE8]"
                            : "border-[#BAE0FD] bg-slate-50/50 hover:border-slate-300"
                        }`}
                      >
                        <div className="text-[11px] font-medium text-slate-600 truncate">{mName}</div>
                        <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                          {val.toLocaleString()}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Per-Prediction SHAP Explanation */}
          <div className="bg-white border border-[#BAE0FD] rounded-lg p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <h2 className="text-sm font-semibold text-slate-900">SHAP Feature Attribution</h2>
            </div>

            <div className="space-y-3">
              {result?.shap_drivers.map((d) => {
                const isUp = d.shap_impact >= 0;
                const widthPct = Math.min(100, Math.abs(d.shap_impact) * 120);
                return (
                  <div key={d.feature} className="grid grid-cols-12 items-center gap-3 text-xs">
                    <div className="col-span-5 sm:col-span-4 truncate">
                      <span className="font-medium text-slate-800">{d.label}</span>
                      <span className="block font-mono text-[10px] text-slate-400">input: {d.value}</span>
                    </div>
                    <div className="col-span-5 sm:col-span-6">
                      <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${isUp ? "bg-red-500" : "bg-emerald-600"}`}
                          style={{ width: `${Math.max(4, widthPct)}%` }}
                        />
                      </div>
                    </div>
                    <div
                      className={`col-span-2 text-right font-mono tabular-nums font-medium ${
                        isUp ? "text-red-700" : "text-emerald-700"
                      }`}
                    >
                      {isUp ? "+" : ""}
                      {d.shap_impact.toFixed(3)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
