"use client";

import { useEffect, useState } from "react";
import { Award, CheckCircle2, Database, Layers } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchAnalytics, type AnalyticsResponse } from "@/lib/api";

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAnalytics()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load model analytics"));
  }, []);

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="border-b border-[#BAE0FD] pb-4">
          <div className="h-7 w-80 rounded-sm bg-[#E0F0FE]" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-white border border-[#BAE0FD] rounded-lg p-4 space-y-2.5">
              <div className="h-3 w-28 rounded-sm bg-[#F0F7FF]" />
              <div className="h-7 w-24 rounded-sm bg-[#E0F0FE]" />
              <div className="h-3 w-36 rounded-sm bg-[#F0F7FF]" />
            </div>
          ))}
        </div>
        <div className="bg-white border border-[#BAE0FD] rounded-lg p-5 space-y-3">
          <div className="h-4 w-56 rounded-sm bg-[#E0F0FE]" />
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-7 w-full rounded-sm bg-[#F0F7FF]" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white border border-[#BAE0FD] rounded-lg p-5 h-80" />
          <div className="lg:col-span-5 bg-white border border-[#BAE0FD] rounded-lg p-5 h-80" />
        </div>
      </div>
    );
  }

  const { dataset_summary: ds, evaluation: ev } = data;
  const holdoutYear = ev.holdout_year ?? 2025;
  const topShap = ev.shap_importance.slice(0, 12);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#BAE0FD] pb-4">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
          AI Model Benchmarks &amp; SHAP Explainability
        </h1>
      </div>

      {/* Provenance Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#BAE0FD] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Selected Production Model</span>
            <Award className="h-4 w-4 text-[#0369A1]" />
          </div>
          <div className="mt-2 text-xl font-semibold text-slate-900">{ev.best_model}</div>
          <div className="mt-1 text-[11px] text-slate-500">Lowest holdout RMSE on {holdoutYear} unseen data</div>
        </div>

        <div className="bg-white border border-[#BAE0FD] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Training / Holdout Split</span>
            <Layers className="h-4 w-4 text-slate-500" />
          </div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {ev.train_rows.toLocaleString()} / {ev.test_rows.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">{ev.feature_count} engineered spatiotemporal features</div>
        </div>

        <div className="bg-white border border-[#BAE0FD] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>NASA POWER Satellite Coverage</span>
            <Database className="h-4 w-4 text-sky-700" />
          </div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {ds.nasa_power_states_fetched} / {ds.states} states
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Span: {ds.date_range[0]} to {ds.date_range[1]}
          </div>
        </div>

        <div className="bg-white border border-[#BAE0FD] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Best Outbreak ROC-AUC</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {(ev.benchmarks[0]?.roc_auc ?? ev.benchmarks[0]?.r2 ?? 0).toFixed(4)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            0% Synthetic · MAE: {ev.benchmarks[0]?.mae} · Log-Corr: {ev.benchmarks[0]?.log_corr?.toFixed(3) ?? "—"}
          </div>
        </div>
      </div>

      {/* Model Comparison Table */}
      <div className="bg-white border border-[#BAE0FD] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="px-4 py-3 border-b border-[#BAE0FD]">
          <h2 className="text-sm font-semibold text-slate-900">Algorithm Benchmark Comparison ({holdoutYear} Holdout)</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#BAE0FD] text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Model Architecture</th>
                <th className="px-4 py-2.5 font-semibold">Model Family</th>
                <th className="px-4 py-2.5 font-semibold text-right">Outbreak ROC-AUC</th>
                <th className="px-4 py-2.5 font-semibold text-right">MAE (Cases)</th>
                <th className="px-4 py-2.5 font-semibold text-right">RMSE (Cases)</th>
                <th className="px-4 py-2.5 font-semibold text-right">Log-Corr</th>
                <th className="px-4 py-2.5 font-semibold text-right">Train Time</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ev.benchmarks.map((b) => {
                const isBest = b.model === ev.best_model;
                return (
                  <tr key={b.model} className={isBest ? "bg-[#F0F7FF]" : ""}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{b.model}</td>
                    <td className="px-4 py-3 text-slate-500">{b.family || "ML Ensemble"}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {(b.roc_auc ?? 0).toFixed(4)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{b.mae.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {b.rmse.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{(b.log_corr ?? b.r2).toFixed(4)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">{b.train_seconds}s</td>
                    <td className="px-4 py-3">
                      {isBest ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                          Active Production
                        </span>
                      ) : (
                        <span className="text-slate-400">Benchmark</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 27-Year National Historical Trend (2000-2026) */}
      {ev.annual_trend_2000_2026 && ev.annual_trend_2000_2026.length > 0 && (
        <div className="bg-white border border-[#BAE0FD] rounded-lg p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            Real EpiClim / IDSP Annual Dengue &amp; NASA Temperature Trajectory (2009–2022)
          </h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={ev.annual_trend_2000_2026} margin={{ top: 5, right: 16, left: 4, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: "#64748B" }} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: "#64748B" }} />
                <YAxis yAxisId="right" orientation="right" domain={["dataMin - 0.5", "dataMax + 0.5"]} tick={{ fontSize: 11, fill: "#D97706" }} unit="°C" />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, border: "1px solid #E2E8F0" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="total_cases"
                  name="Annual Cases (29 States)"
                  stroke="#0284C7"
                  strokeWidth={2.2}
                  dot={{ r: 2.5 }}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="avg_temp_c"
                  name="NASA Mean Temp (°C)"
                  stroke="#EAB308"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Charts Grid: Actual vs Predicted + Global SHAP Importance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white border border-[#BAE0FD] rounded-lg p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">{holdoutYear} National Holdout: Actual vs. Predicted Curve</h2>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={ev.national_2024_series} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="week"
                  tick={{ fontSize: 11, fill: "#64748B" }}
                  tickFormatter={(v) => String(v).slice(5)}
                  interval={5}
                />
                <YAxis tick={{ fontSize: 11, fill: "#64748B" }} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, border: "1px solid #E2E8F0" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="actual" name="Actual Cases" stroke="#0F172A" strokeWidth={2.2} dot={false} />
                <Line
                  type="monotone"
                  dataKey="predicted"
                  name={`${ev.best_model} Forecast`}
                  stroke="#0284C7"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={false}
                />
                <Line type="monotone" dataKey="mlp" name="MLP Neural Network" stroke="#EA580C" strokeWidth={1.5} dot={false} />
                <Line type="monotone" dataKey="rf" name="Random Forest" stroke="#94A3B8" strokeWidth={1.4} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#BAE0FD] rounded-lg p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Global SHAP Feature Importance</h2>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topShap} layout="vertical" margin={{ top: 0, right: 16, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: "#64748B" }} unit="%" />
                <YAxis type="category" dataKey="label" width={145} tick={{ fontSize: 10, fill: "#334155" }} />
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6, border: "1px solid #E2E8F0" }} />
                <Bar dataKey="share_pct" name="Importance Share (%)" fill="#0284C7" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Per-State 2024 Accuracy Table */}
      <div className="bg-white border border-[#BAE0FD] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="px-4 py-3 border-b border-[#BAE0FD]">
          <h2 className="text-sm font-semibold text-slate-900">Per-State {holdoutYear} Holdout Verification</h2>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#BAE0FD] text-[11px] uppercase tracking-wider text-slate-500 sticky top-0">
              <tr>
                <th className="px-4 py-2.5 font-semibold">State / UT</th>
                <th className="px-4 py-2.5 font-semibold text-right">{holdoutYear} Actual</th>
                <th className="px-4 py-2.5 font-semibold text-right">{holdoutYear} Predicted</th>
                <th className="px-4 py-2.5 font-semibold text-right">Weekly MAE</th>
                <th className="px-4 py-2.5 font-semibold text-right">Weekly RMSE</th>
                <th className="px-4 py-2.5 font-semibold text-right">R²</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ev.state_accuracy_2024.map((s) => (
                <tr key={s.state_code} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium text-slate-900">
                    {s.state} <span className="font-mono text-[10px] text-slate-400">({s.state_code})</span>
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{s.total_actual_2024.toLocaleString()}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums font-medium text-[#0369A1]">
                    {s.total_predicted_2024.toLocaleString()}
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{s.mae.toFixed(1)}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{s.rmse.toFixed(1)}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700 font-medium">
                    {s.r2.toFixed(3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
