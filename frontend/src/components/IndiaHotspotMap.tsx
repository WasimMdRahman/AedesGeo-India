"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import type { GeoJsonObject } from "geojson";
import { RISK_STYLES, type CityPredictionResponse, type EpiClimDistrict, type RiskLevel, type StateOverview } from "@/lib/api";

interface IndiaHotspotMapProps {
  states: StateOverview[];
  selectedCode: string;
  onSelectState: (code: string) => void;
  layerMode: "both" | "choropleth" | "hotspots";
  isHistoricalActuals?: boolean;
  showEpiClim?: boolean;
  epiclimDistricts?: EpiClimDistrict[];
  searchedCity?: CityPredictionResponse | null;
}

const GEOJSON_ALIASES: Record<string, string> = {
  orissa: "odisha",
  uttaranchal: "uttarakhand",
  "jammu and kashmir": "jammu & kashmir",
  "nct of delhi": "delhi",
};

function normalizeStateName(name: string): string {
  const n = name.trim().toLowerCase();
  return GEOJSON_ALIASES[n] || n;
}

export function IndiaHotspotMap({
  states,
  selectedCode,
  onSelectState,
  layerMode,
  isHistoricalActuals = false,
  showEpiClim = false,
  epiclimDistricts = [],
  searchedCity = null,
}: IndiaHotspotMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const geoLayerRef = useRef<L.GeoJSON | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const epiclimLayerRef = useRef<L.LayerGroup | null>(null);
  const cityPinRef = useRef<L.LayerGroup | null>(null);
  const [geoData, setGeoData] = useState<GeoJsonObject | null>(null);

  const stateByNormName = useMemo(() => {
    const m = new Map<string, StateOverview>();
    for (const s of states) {
      m.set(normalizeStateName(s.state), s);
    }
    return m;
  }, [states]);

  // Load simplified India States GeoJSON once
  useEffect(() => {
    let active = true;
    fetch("/india_states.geojson")
      .then((r) => r.json())
      .then((d) => {
        if (active) setGeoData(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [22.6, 82.2],
      zoom: 5,
      minZoom: 4,
      maxZoom: 9,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: "topright" }).addTo(map);

    // Esri World Light Gray Canvas — clean institutional cartography (no API key / no watermark)
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      {
        attribution: "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ",
        maxZoom: 16,
      }
    ).addTo(map);

    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 16,
        opacity: 0.75,
      }
    ).addTo(map);

    markerLayerRef.current = L.layerGroup().addTo(map);
    epiclimLayerRef.current = L.layerGroup().addTo(map);
    cityPinRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      geoLayerRef.current = null;
      markerLayerRef.current = null;
      epiclimLayerRef.current = null;
      cityPinRef.current = null;
    };
  }, []);

  // Update Choropleth & Hotspot layers whenever data, selection, or mode changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (geoLayerRef.current) {
      geoLayerRef.current.remove();
      geoLayerRef.current = null;
    }

    if (geoData && (layerMode === "both" || layerMode === "choropleth")) {
      const geoLayer = L.geoJSON(geoData, {
        style: (feature) => {
          const rawName = String(feature?.properties?.name || "");
          const st = stateByNormName.get(normalizeStateName(rawName));
          const isSelected = st?.code === selectedCode;
          const fillColor = st ? RISK_STYLES[st.risk_level].fill : "#CBD5E1";

          return {
            fillColor,
            weight: isSelected ? 2.2 : 1,
            opacity: 1,
            color: isSelected ? "#0F172A" : "#FFFFFF",
            fillOpacity: st ? (isSelected ? 0.82 : 0.62) : 0.25,
          };
        },
        onEachFeature: (feature, layer) => {
          const rawName = String(feature?.properties?.name || "");
          const st = stateByNormName.get(normalizeStateName(rawName));
          if (!st) {
            layer.bindTooltip(`<div class="font-medium">${rawName}</div><div class="text-slate-300">No surveillance feed</div>`, {
              sticky: true,
            });
            return;
          }

          const shownCases = isHistoricalActuals ? (st.actual_cases ?? 0) : st.predicted_cases;
          const caseLbl = isHistoricalActuals ? "Reported" : "Predicted";
          layer.bindTooltip(
            `<div style="min-width:155px">
              <div style="font-weight:600;margin-bottom:2px">${st.state} <span style="opacity:0.7">(${st.code})</span></div>
              <div style="display:flex;justify-content:space-between;gap:12px">
                <span style="opacity:0.75">${caseLbl}</span>
                <span style="font-family:monospace;font-weight:600">${shownCases.toLocaleString()} cases</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:12px">
                <span style="opacity:0.75">Risk Tier</span>
                <span style="font-weight:600">${st.risk_level} (${st.risk_score}/100)</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:12px">
                <span style="opacity:0.75">Rain / Hum</span>
                <span style="font-family:monospace">${st.rainfall_mm} mm · ${st.humidity_pct}%</span>
              </div>
            </div>`,
            { sticky: true }
          );

          layer.on("mouseover", () => {
            (layer as L.Path).setStyle({ weight: 2, color: "#0F172A", fillOpacity: 0.8 });
          });
          layer.on("mouseout", () => {
            const isSel = st.code === selectedCode;
            (layer as L.Path).setStyle({
              weight: isSel ? 2.2 : 1,
              color: isSel ? "#0F172A" : "#FFFFFF",
              fillOpacity: isSel ? 0.82 : 0.62,
            });
          });
          layer.on("click", () => {
            onSelectState(st.code);
          });
        },
      }).addTo(map);

      geoLayerRef.current = geoLayer;
    }

    // Proportional urban hotspot circle markers
    const markers = markerLayerRef.current;
    if (markers) {
      markers.clearLayers();
      if (layerMode === "both" || layerMode === "hotspots") {
        const getVal = (s: StateOverview) => (isHistoricalActuals ? (s.actual_cases ?? 0) : s.predicted_cases);
        const maxCases = Math.max(25, ...states.map(getVal));
        for (const st of states) {
          const isSelected = st.code === selectedCode;
          const color = RISK_STYLES[st.risk_level].fill;
          const val = getVal(st);
          const radius = 5 + Math.sqrt(val / maxCases) * 14;

          const circle = L.circleMarker([st.lat, st.lon], {
            radius,
            color: isSelected ? "#0F172A" : "#FFFFFF",
            weight: isSelected ? 2.2 : 1.2,
            fillColor: color,
            fillOpacity: layerMode === "hotspots" ? 0.78 : 0.9,
          });

          circle.bindTooltip(
            `<div>
              <div style="font-weight:600">${st.city}, ${st.state}</div>
              <div style="font-family:monospace">${val.toLocaleString()} ${isHistoricalActuals ? "reported" : "predicted"} · ${st.risk_level}</div>
            </div>`,
            { direction: "top" }
          );
          circle.on("click", () => onSelectState(st.code));
          circle.addTo(markers);
        }
      }
    }
    // Optional EpiClim real district-level IDSP dengue outbreak pins (346 districts)
    const epiLayer = epiclimLayerRef.current;
    if (epiLayer) {
      epiLayer.clearLayers();
      if (showEpiClim && epiclimDistricts.length > 0) {
        const maxDistCases = Math.max(100, ...epiclimDistricts.map((d) => d.total_cases));
        for (const d of epiclimDistricts) {
          const r = 3 + Math.sqrt(d.total_cases / maxDistCases) * 8;
          const pin = L.circleMarker([d.lat, d.lon], {
            radius: r,
            color: "#0F172A",
            weight: 1,
            fillColor: "#1E3A8A",
            fillOpacity: 0.78,
          });
          pin.bindTooltip(
            `<div style="min-width:165px">
              <div style="font-weight:600">${d.district}, ${d.state}</div>
              <div style="font-size:10px;opacity:0.75;margin-bottom:3px">EpiClim / IDSP Real Outbreaks (${d.years})</div>
              <div style="display:flex;justify-content:space-between;gap:10px">
                <span style="opacity:0.75">Events / Cases</span>
                <span style="font-family:monospace;font-weight:600">${d.outbreak_events} · ${d.total_cases.toLocaleString()}</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:10px">
                <span style="opacity:0.75">Deaths / LAI</span>
                <span style="font-family:monospace">${d.total_deaths} · ${d.avg_lai ?? "—"}</span>
              </div>
            </div>`,
            { direction: "top" }
          );
          if (d.state_code) {
            pin.on("click", () => onSelectState(d.state_code!));
          }
          pin.addTo(epiLayer);
        }
      }
    }
    // Searched city pin & smooth pan
    const pinGroup = cityPinRef.current;
    if (pinGroup) {
      pinGroup.clearLayers();
      if (searchedCity) {
        const pinColor = RISK_STYLES[searchedCity.risk_level].fill;
        const outer = L.circleMarker([searchedCity.lat, searchedCity.lon], {
          radius: 13,
          color: "#0F172A",
          weight: 2,
          fillColor: pinColor,
          fillOpacity: 0.28,
        });
        const inner = L.circleMarker([searchedCity.lat, searchedCity.lon], {
          radius: 6,
          color: "#FFFFFF",
          weight: 2,
          fillColor: "#0F172A",
          fillOpacity: 1,
        });
        inner.bindTooltip(
          `<div style="min-width:160px">
            <div style="font-weight:700">${searchedCity.city}, ${searchedCity.state}</div>
            <div style="font-family:monospace">${searchedCity.predicted_cases} predicted cases · ${searchedCity.risk_level}</div>
            <div style="font-size:10px;opacity:0.75">Live 7d Rain: ${searchedCity.weather.rainfall_7d_mm} mm · ${searchedCity.weather.temp_mean_c}°C</div>
          </div>`,
          { permanent: true, direction: "top", offset: [0, -10] }
        );
        outer.addTo(pinGroup);
        inner.addTo(pinGroup);
        map.flyTo([searchedCity.lat, searchedCity.lon], 7, { duration: 0.8 });
      }
    }
  }, [geoData, states, selectedCode, layerMode, isHistoricalActuals, showEpiClim, epiclimDistricts, searchedCity, stateByNormName, onSelectState]);

  const legendItems: Array<{ label: RiskLevel; desc: string }> = [
    { label: "Critical", desc: "≥ 90th pct" },
    { label: "High", desc: "75–89th pct" },
    { label: "Moderate", desc: "50–74th pct" },
    { label: "Low", desc: "< 50th pct" },
  ];

  return (
    <div className="relative h-[540px] lg:h-[600px] w-full rounded-b-lg overflow-hidden">
      <div ref={containerRef} className="h-full w-full" />

      {/* Crisp floating cartographic legend */}
      <div className="absolute bottom-3 left-3 z-[400] bg-white/95 backdrop-blur-xs border border-slate-200 rounded-md px-3 py-2.5 shadow-xs">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
          Outbreak Risk Tier
        </div>
        <div className="space-y-1">
          {legendItems.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-4 text-[11px]">
              <span className="flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-xs"
                  style={{ backgroundColor: RISK_STYLES[item.label].fill }}
                />
                {item.label}
              </span>
              <span className="font-mono text-[10px] text-slate-400">{item.desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
