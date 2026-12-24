"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { RISK_STYLES, uploadBatchCsv, type BatchPredictionResponse } from "@/lib/api";

const SAMPLE_CSV = `state_code,state,rainfall_mm,rain_lag2,temp_mean_c,humidity_pct,pop_density,cases_lag1,week_of_year
DL,Delhi,115.4,162.0,29.2,81.5,11320,310,38
MH,Maharashtra,184.0,210.5,27.8,86.0,365,420,37
KA,Karnataka,98.2,135.0,26.1,79.4,319,480,38
WB,West Bengal,152.6,188.0,29.5,85.2,1028,620,39
RJ,Rajasthan,12.0,18.5,35.4,42.0,200,45,22
KL,Kerala,205.0,240.0,27.2,88.1,860,390,35
`;

export default function BatchPredictPage() {
  const [result, setResult] = useState<BatchPredictionResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setLoading(true);
    setError(null);
    try {
      const res = await uploadBatchCsv(file);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setLoading(false);
    }
  };

  const downloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "india_dengue_sample_input.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadResults = () => {
    if (!result) return;
    const header = "row,state_code,state,rainfall_mm,temp_mean_c,humidity_pct,pop_density,predicted_cases,risk_level,risk_score\n";
    const body = result.predictions
      .map(
        (r) =>
          `${r.row},${r.state_code},"${r.state}",${r.rainfall_mm},${r.temp_mean_c},${r.humidity_pct},${r.pop_density},${r.predicted_cases},${r.risk_level},${r.risk_score}`
      )
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aedesgeo_batch_predictions.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-[#BAE0FD] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            Batch CSV Outbreak Predictor
          </h1>
        </div>
        <button
          type="button"
          onClick={downloadSample}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#BAE0FD] bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
        >
          <Download className="h-3.5 w-3.5" />
          Download Sample CSV
        </button>
      </div>

      {/* Upload Dropzone */}
      <div className="bg-white border border-[#BAE0FD] rounded-lg p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <label className="flex flex-col items-center justify-center border-2 border-dashed border-[#BAE0FD] hover:border-[#0284C7] rounded-lg py-10 px-4 cursor-pointer transition-colors bg-slate-50/40">
          <Upload className="h-7 w-7 text-slate-400 mb-2" />
          <div className="text-sm font-medium text-slate-800">
            {loading ? "Running inference..." : fileName ? `Loaded: ${fileName}` : "Select a CSV file to score"}
          </div>
          <div className="text-xs text-slate-500 mt-1 text-center max-w-xl">
            Required columns: <code className="font-mono text-slate-700">rainfall_mm</code>,{" "}
            <code className="font-mono text-slate-700">temp_mean_c</code>,{" "}
            <code className="font-mono text-slate-700">humidity_pct</code>. Optional:{" "}
            <code className="font-mono text-slate-700">state_code, pop_density, rain_lag2, cases_lag1, week_of_year</code>.
          </div>
          <input
            type="file"
            accept=".csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />
        </label>

        {error && (
          <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}
      </div>

      {/* Results Table */}
      {result && (
        <div className="bg-white border border-[#BAE0FD] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="px-4 py-3 border-b border-[#BAE0FD] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#0369A1]" />
              <span className="text-sm font-semibold text-slate-900">
                Scored {result.rows_processed} rows ({result.model_used})
              </span>
              <span className="text-xs text-slate-500">
                · {result.high_or_critical} High/Critical alerts detected
              </span>
            </div>
            <button
              type="button"
              onClick={downloadResults}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EAB308] text-slate-900 font-semibold hover:bg-[#FACC15]"
            >
              <Download className="h-3.5 w-3.5" />
              Export Predictions CSV
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-[#BAE0FD] text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">#</th>
                  <th className="px-4 py-2.5 font-semibold">State</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Rainfall</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Temp</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Humidity</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Predicted Cases</th>
                  <th className="px-4 py-2.5 font-semibold">Risk Tier</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.predictions.map((r) => (
                  <tr key={r.row} className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-mono text-slate-400">{r.row}</td>
                    <td className="px-4 py-2 font-medium text-slate-900">
                      {r.state} <span className="font-mono text-[10px] text-slate-400">({r.state_code})</span>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{r.rainfall_mm} mm</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{r.temp_mean_c}°C</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{r.humidity_pct}%</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {r.predicted_cases.toLocaleString()}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${RISK_STYLES[r.risk_level].badgeBg
                          } ${RISK_STYLES[r.risk_level].badgeText} ${RISK_STYLES[r.risk_level].badgeBorder}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${RISK_STYLES[r.risk_level].dot}`} />
                        {r.risk_level}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">{r.risk_score}/100</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
