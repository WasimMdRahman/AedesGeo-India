"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Map, Sliders, BarChart3, FileSpreadsheet } from "lucide-react";

const OVERVIEW_URL =
  process.env.NEXT_PUBLIC_OVERVIEW_URL ||
  (typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ? "http://127.0.0.1:3001"
    : "https://aedesgeo-overview.onrender.com");

const NAV_ITEMS = [
  { href: "/", label: "Surveillance Map", icon: Map },
  { href: "/simulator", label: "Climate Simulator", icon: Sliders },
  { href: "/analytics", label: "Model Benchmarks", icon: BarChart3 },
  { href: "/predict", label: "Batch Predictor", icon: FileSpreadsheet },
];

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 w-full border-b border-[#DBEAFE] bg-white/95 backdrop-blur-sm">
      <div className="w-full px-3 sm:px-5 h-14 flex items-center">
        {/* Far-left full-width back button to Overview page */}
        <a
          href={OVERVIEW_URL}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 mr-3 rounded-md border border-[#BAE0FD] bg-[#F0F7FF] hover:bg-[#E0F0FE] text-xs font-semibold text-[#0C4A6E] transition-colors shrink-0"
          title="Back to AedesGeo India Overview"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#0369A1]" />
          <span className="hidden sm:inline">Overview</span>
        </a>

        {/* Existing header elements preserved in their centered layout */}
        <div className="mx-auto max-w-[1440px] flex-1 flex items-center justify-between gap-4 min-w-0">
          {/* Institutional brand mark */}
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <div className="h-8 w-8 rounded-md bg-[#0369A1] border-b-2 border-[#EAB308] text-white flex items-center justify-center shadow-xs">
              <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="8" strokeOpacity="0.45" />
                <circle cx="12" cy="12" r="3.5" />
                <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
              </svg>
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-tight text-slate-900">AedesGeo India</div>
              <div className="text-[11px] text-slate-500 hidden sm:block">
                Geospatial Dengue Analytics
              </div>
            </div>
          </Link>

          {/* Primary navigation */}
          <nav className="flex items-center gap-1 overflow-x-auto">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? "bg-[#E0F0FE] text-[#0C4A6E] border-b-2 border-[#EAB308]"
                      : "text-slate-600 hover:text-[#0C4A6E] hover:bg-[#F0F7FF]"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? "text-[#0369A1]" : "text-slate-400"}`} />
                  {label}
                </Link>
              );
            })}
          </nav>

          {/* Data provenance indicator */}
          <div className="hidden xl:flex items-center gap-2 text-[11px] text-[#0C4A6E] border border-[#BAE0FD] bg-[#F0F7FF] rounded-md px-2.5 py-1 shrink-0">
            <span className="h-1.5 w-1.5 rounded-full bg-[#EAB308]" />
            <span className="font-semibold">NASA POWER</span>
            <span className="text-[#BAE0FD]">·</span>
            <span>EpiClim (IDSP)</span>
            <span className="text-[#BAE0FD]">·</span>
            <span>Open-Meteo</span>
          </div>
        </div>
      </div>
    </header>
  );
}
