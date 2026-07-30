import React, { useState, useEffect, useRef } from "react";
import "./GeoIntelCenter.css";

/* ─────────────── API Placeholder Base ─────────────── */
const API = {
  satellite:  "http://localhost:5000/api/satellite",
  dem:        "http://localhost:5000/api/dem",
  features:   "http://localhost:5000/api/features",
  dataset:    "http://localhost:5000/api/dataset",
  train:      "http://localhost:5000/api/train",
  predict:    "http://localhost:5000/api/predict",
  model:      "http://localhost:5000/api/model",
};

/* ─────────────── Sidebar Nav Items ─────────────── */
const NAV_ITEMS = [
  { id: "satellite",   icon: "🛰️",  label: "Satellite Data" },
  { id: "terrain",     icon: "⛰️",  label: "Terrain Processing" },
  { id: "features",    icon: "🧬",  label: "Feature Extraction" },
  { id: "dataset",     icon: "📊",  label: "Dataset Generator" },
  { id: "training",    icon: "🤖",  label: "AI Model Training" },
  { id: "deployment",  icon: "🚀",  label: "Model Deployment" },
  { id: "prediction",  icon: "🎯",  label: "Live Prediction Test" },
  { id: "history",     icon: "📜",  label: "Prediction History" },
  { id: "settings",    icon: "⚙️",  label: "Settings" },
];

/* ─────────────── Animated Progress Bar ─────────────── */
function ProgressBar({ value, color = "#00e5ff", label, animated = false }) {
  const [displayed, setDisplayed] = useState(0);
  useEffect(() => {
    if (animated) {
      let cur = 0;
      const step = value / 60;
      const id = setInterval(() => {
        cur = Math.min(cur + step, value);
        setDisplayed(cur);
        if (cur >= value) clearInterval(id);
      }, 16);
      return () => clearInterval(id);
    } else {
      setDisplayed(value);
    }
  }, [value, animated]);

  return (
    <div className="gic-prog-wrap">
      {label && <div className="gic-prog-label">{label}<span style={{ color }}>{Math.round(displayed)}%</span></div>}
      <div className="gic-prog-track">
        <div
          className="gic-prog-fill"
          style={{ width: `${displayed}%`, background: `linear-gradient(90deg, ${color}88, ${color})` }}
        />
        {animated && <div className="gic-prog-shimmer" style={{ background: `linear-gradient(90deg, transparent, ${color}40, transparent)` }} />}
      </div>
    </div>
  );
}

/* ─────────────── Glassmorphism Card ─────────────── */
function GlassCard({ children, className = "", style = {}, glow }) {
  return (
    <div
      className={`gic-glass-card ${className}`}
      style={{ ...style, ...(glow ? { boxShadow: `0 0 24px ${glow}22, 0 8px 32px rgba(0,0,0,0.5), inset 0 0 0 1px ${glow}18` } : {}) }}
    >
      {children}
    </div>
  );
}

/* ─────────────── Status Badge ─────────────── */
function StatusBadge({ status }) {
  const map = {
    active:    { color: "#10b981", label: "● ACTIVE" },
    ready:     { color: "#00e5ff", label: "● READY" },
    training:  { color: "#f59e0b", label: "⚙ TRAINING" },
    deployed:  { color: "#10b981", label: "🚀 DEPLOYED" },
    idle:      { color: "#64748b", label: "○ IDLE" },
    error:     { color: "#ef4444", label: "✕ ERROR" },
  };
  const s = map[status] || map.idle;
  return <span className="gic-badge" style={{ color: s.color, borderColor: s.color + "40" }}>{s.label}</span>;
}

/* ─────────────── Mini Sparkline (SVG) ─────────────── */
function Sparkline({ data, color = "#00e5ff", height = 36 }) {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const w = 120, h = height;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - ((v - min) / range) * (h - 4) - 2}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height }}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx={pts.split(" ").pop()?.split(",")[0]} cy={pts.split(" ").pop()?.split(",")[1]} r="3" fill={color} />
    </svg>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE 1 — SATELLITE DATA
═══════════════════════════════════════════════════════════ */
function SatellitePage() {
  const [mineName, setMineName] = useState("Gevra Open Cast Mine");
  const [lat, setLat]           = useState("22.0574");
  const [lon, setLon]           = useState("82.5387");
  const [dateFrom, setDateFrom] = useState("2024-01-01");
  const [dateTo, setDateTo]     = useState("2024-03-31");
  const [resolution, setRes]    = useState("10m");
  const [loading, setLoading]   = useState({});
  const [fetched, setFetched]   = useState([]);
  const [selected, setSelected] = useState(null);

  const datasets = [
    { id: "sentinel2", icon: "🛰️", label: "Sentinel-2 Images",  color: "#00e5ff", endpoint: API.satellite, bands: "RGB + NIR" },
    { id: "sentinel1", icon: "📡", label: "Sentinel-1 SAR",     color: "#8b5cf6", endpoint: API.satellite, bands: "VV + VH" },
    { id: "srtm",      icon: "⛰️", label: "SRTM DEM",          color: "#f59e0b", endpoint: API.dem,       bands: "30m DEM" },
    { id: "copernicus",icon: "🌍", label: "Copernicus DEM",     color: "#10b981", endpoint: API.dem,       bands: "GLO-30" },
    { id: "weather",   icon: "🌧️", label: "Weather Data",       color: "#3b82f6", endpoint: API.satellite, bands: "ERA5" },
  ];

  const simulateFetch = (id) => {
    setLoading(l => ({ ...l, [id]: true }));
    setTimeout(() => {
      setLoading(l => ({ ...l, [id]: false }));
      const ds = datasets.find(d => d.id === id);
      const entry = {
        id, label: ds.label, icon: ds.icon, color: ds.color, bands: ds.bands,
        date: new Date().toISOString().split("T")[0],
        cloud: Math.floor(Math.random() * 20) + "%",
        resolution,
        size: `${(Math.random() * 800 + 200).toFixed(0)} MB`,
        crs: "EPSG:4326",
        status: "Downloaded",
      };
      setFetched(f => [entry, ...f.filter(x => x.id !== id)]);
      setSelected(entry);
    }, 2200);
  };

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">🛰️ Satellite Data Acquisition</h2>
          <p className="gic-page-sub">Multi-source remote sensing data pipeline — Gevra Open Cast Mine</p>
        </div>
        <StatusBadge status="ready" />
      </div>

      <div className="gic-sat-grid">
        {/* Search & Config Panel */}
        <GlassCard className="gic-sat-config" glow="#00e5ff">
          <h3 className="gic-card-title">📍 Area of Interest</h3>

          <div className="gic-form-group">
            <label>Mine / Region Name</label>
            <div className="gic-input-wrap">
              <span>🔍</span>
              <input value={mineName} onChange={e => setMineName(e.target.value)} placeholder="Search mine..." />
            </div>
          </div>

          <div className="gic-form-row">
            <div className="gic-form-group">
              <label>Latitude</label>
              <input value={lat} onChange={e => setLat(e.target.value)} />
            </div>
            <div className="gic-form-group">
              <label>Longitude</label>
              <input value={lon} onChange={e => setLon(e.target.value)} />
            </div>
          </div>

          <div className="gic-form-row">
            <div className="gic-form-group">
              <label>Date From</label>
              <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
            </div>
            <div className="gic-form-group">
              <label>Date To</label>
              <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
            </div>
          </div>

          <div className="gic-form-group">
            <label>Resolution</label>
            <select value={resolution} onChange={e => setRes(e.target.value)}>
              <option value="10m">10m (Sentinel-2)</option>
              <option value="20m">20m (Sentinel-2 SCL)</option>
              <option value="30m">30m (SRTM DEM)</option>
              <option value="90m">90m (SRTM 3arc)</option>
            </select>
          </div>

          {/* Fetch Buttons */}
          <div className="gic-fetch-btns">
            {datasets.map(ds => (
              <button
                key={ds.id}
                className="gic-fetch-btn"
                style={{ "--btn-color": ds.color }}
                onClick={() => simulateFetch(ds.id)}
                disabled={loading[ds.id]}
              >
                {loading[ds.id] ? (
                  <span className="gic-spinner" style={{ borderTopColor: ds.color }} />
                ) : ds.icon}
                <span>{loading[ds.id] ? "Fetching…" : `Fetch ${ds.label}`}</span>
              </button>
            ))}
          </div>

          {/* AOI Mini-Map Placeholder */}
          <div className="gic-aoi-map">
            <div className="gic-aoi-grid" />
            <div className="gic-aoi-crosshair">
              <div className="gic-aoi-dot" />
              <span className="gic-aoi-label">{mineName}</span>
              <span className="gic-aoi-coords">{lat}°N  {lon}°E</span>
            </div>
            <div className="gic-aoi-corner tl" />
            <div className="gic-aoi-corner tr" />
            <div className="gic-aoi-corner bl" />
            <div className="gic-aoi-corner br" />
            <div className="gic-aoi-scan" />
          </div>
        </GlassCard>

        {/* Right panel */}
        <div className="gic-sat-right">
          {/* Image Viewer */}
          <GlassCard className="gic-img-viewer" glow={selected?.color}>
            <div className="gic-img-viewer-header">
              <h3 className="gic-card-title">🖼️ Satellite Image Viewer</h3>
              {selected && <StatusBadge status="active" />}
            </div>
            {selected ? (
              <div className="gic-img-display">
                <div className="gic-img-fake" style={{ "--img-color": selected.color }}>
                  <div className="gic-img-terrain" />
                  <div className="gic-img-overlay-grid" />
                  <div className="gic-img-label">
                    <span style={{ color: selected.color }}>{selected.icon} {selected.label}</span>
                    <span style={{ color: "#64748b" }}>{selected.bands}</span>
                  </div>
                  <div className="gic-img-scanline" />
                </div>
                <div className="gic-metadata-grid">
                  {[
                    { label: "Satellite",       value: selected.label },
                    { label: "Acquisition Date", value: selected.date },
                    { label: "Cloud Coverage",   value: selected.cloud },
                    { label: "Resolution",       value: selected.resolution },
                    { label: "Coordinate System",value: selected.crs },
                    { label: "Image Size",       value: selected.size },
                    { label: "Bands",            value: selected.bands },
                    { label: "Status",           value: selected.status, color: "#10b981" },
                  ].map(m => (
                    <div key={m.label} className="gic-meta-item">
                      <span className="gic-meta-label">{m.label}</span>
                      <span className="gic-meta-value" style={m.color ? { color: m.color } : {}}>{m.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="gic-img-empty">
                <span className="gic-img-empty-icon">🛰️</span>
                <p>No imagery loaded</p>
                <p>Fetch satellite data to view imagery here</p>
              </div>
            )}
          </GlassCard>

          {/* Downloaded datasets list */}
          {fetched.length > 0 && (
            <GlassCard>
              <h3 className="gic-card-title">📥 Downloaded Datasets</h3>
              <div className="gic-ds-list">
                {fetched.map(f => (
                  <div
                    key={f.id}
                    className={`gic-ds-item ${selected?.id === f.id ? "active" : ""}`}
                    onClick={() => setSelected(f)}
                    style={{ "--ds-color": f.color }}
                  >
                    <span className="gic-ds-icon">{f.icon}</span>
                    <div className="gic-ds-info">
                      <span className="gic-ds-name">{f.label}</span>
                      <span className="gic-ds-sub">{f.date} · {f.size} · {f.bands}</span>
                    </div>
                    <span className="gic-ds-status" style={{ color: "#10b981" }}>✓</span>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE 2 — TERRAIN PROCESSING
═══════════════════════════════════════════════════════════ */
const TERRAIN_PIPELINE = [
  { id: "raw",      label: "Satellite Image",      icon: "🛰️", color: "#00e5ff" },
  { id: "dem",      label: "DEM Generation",        icon: "⛰️", color: "#8b5cf6" },
  { id: "elev",     label: "Elevation Map",         icon: "🗻", color: "#10b981" },
  { id: "slope",    label: "Slope Map",             icon: "📐", color: "#f59e0b" },
  { id: "aspect",   label: "Aspect Map",            icon: "🧭", color: "#f97316" },
  { id: "curv",     label: "Curvature Map",         icon: "〰️", color: "#ef4444" },
  { id: "tri",      label: "Terrain Ruggedness",    icon: "🏔️", color: "#14b8a6" },
  { id: "hill",     label: "Hillshade",             icon: "☀️", color: "#eab308" },
  { id: "flow",     label: "Flow Direction",        icon: "💧", color: "#3b82f6" },
];

function TerrainPage() {
  const [running, setRunning]   = useState(false);
  const [progress, setProgress] = useState({});
  const [done, setDone]         = useState([]);

  const runPipeline = () => {
    setRunning(true);
    setProgress({});
    setDone([]);
    TERRAIN_PIPELINE.forEach((step, i) => {
      const delay = i * 800;
      setTimeout(() => {
        // animate progress
        let p = 0;
        const id = setInterval(() => {
          p = Math.min(p + 3, 100);
          setProgress(prev => ({ ...prev, [step.id]: p }));
          if (p >= 100) {
            clearInterval(id);
            setDone(prev => [...prev, step.id]);
          }
        }, 30);
      }, delay);
    });
    setTimeout(() => setRunning(false), TERRAIN_PIPELINE.length * 800 + 1200);
  };

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">⛰️ Terrain Processing Pipeline</h2>
          <p className="gic-page-sub">DEM analysis and raster terrain derivative generation</p>
        </div>
        <button className={`gic-action-btn ${running ? "running" : ""}`} onClick={runPipeline} disabled={running}>
          {running ? <><span className="gic-spinner" />Processing…</> : "▶ Run Pipeline"}
        </button>
      </div>

      <div className="gic-terrain-layout">
        {/* Pipeline column */}
        <GlassCard className="gic-pipeline-card" glow="#00e5ff">
          <h3 className="gic-card-title">⚙️ Processing Steps</h3>
          <div className="gic-pipeline">
            {TERRAIN_PIPELINE.map((step, i) => {
              const isDone = done.includes(step.id);
              const prog   = progress[step.id] || 0;
              return (
                <React.Fragment key={step.id}>
                  <div className={`gic-pipe-step ${isDone ? "done" : ""} ${prog > 0 && !isDone ? "active" : ""}`}>
                    <div className="gic-pipe-icon" style={{ color: step.color, borderColor: step.color + "40" }}>
                      {isDone ? "✓" : step.icon}
                    </div>
                    <div className="gic-pipe-info">
                      <span className="gic-pipe-label">{step.label}</span>
                      {prog > 0 && (
                        <ProgressBar value={prog} color={step.color} animated={false} />
                      )}
                    </div>
                    <span className="gic-pipe-status" style={{ color: isDone ? "#10b981" : prog > 0 ? step.color : "#334155" }}>
                      {isDone ? "DONE" : prog > 0 ? `${prog}%` : "WAITING"}
                    </span>
                  </div>
                  {i < TERRAIN_PIPELINE.length - 1 && (
                    <div className={`gic-pipe-arrow ${done.includes(TERRAIN_PIPELINE[i + 1]?.id) ? "done" : ""}`}>↓</div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </GlassCard>

        {/* Preview cards grid */}
        <div className="gic-terrain-previews">
          {TERRAIN_PIPELINE.slice(2).map(step => {
            const isDone = done.includes(step.id);
            const prog   = progress[step.id] || 0;
            return (
              <GlassCard key={step.id} className="gic-preview-card" glow={isDone ? step.color : undefined}>
                <div className="gic-preview-header">
                  <span style={{ color: step.color }}>{step.icon} {step.label}</span>
                  {isDone && <span style={{ color: "#10b981", fontSize: "0.65rem" }}>✓ READY</span>}
                </div>
                <div className="gic-preview-img" style={{ "--preview-color": step.color }}>
                  {isDone ? (
                    <>
                      <div className="gic-preview-terrain-bg" />
                      <div className="gic-preview-overlay" style={{ background: `radial-gradient(ellipse at 50% 80%, ${step.color}25 0%, transparent 70%)` }} />
                      <div className="gic-preview-ready-label" style={{ color: step.color }}>RENDERED</div>
                    </>
                  ) : prog > 0 ? (
                    <div className="gic-preview-processing">
                      <div className="gic-preview-spin" style={{ borderTopColor: step.color }} />
                      <span style={{ color: step.color }}>{prog}%</span>
                    </div>
                  ) : (
                    <div className="gic-preview-waiting">PENDING</div>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE 3 — FEATURE EXTRACTION
═══════════════════════════════════════════════════════════ */
const FEATURES = [
  { id: "elev",   label: "Elevation",              icon: "🗻", color: "#00e5ff", min: 280, max: 780, mean: 432, std: 95 },
  { id: "slope",  label: "Slope",                  icon: "📐", color: "#f59e0b", min: 0,   max: 72,  mean: 18,  std: 12 },
  { id: "aspect", label: "Aspect",                 icon: "🧭", color: "#8b5cf6", min: 0,   max: 360, mean: 185, std: 102 },
  { id: "curv",   label: "Curvature",              icon: "〰️", color: "#ef4444", min: -3.2,max: 3.8, mean: 0.1, std: 0.9 },
  { id: "ndvi",   label: "NDVI",                   icon: "🌿", color: "#10b981", min: -0.2,max: 0.9, mean: 0.4, std: 0.2 },
  { id: "lcover", label: "Land Cover",             icon: "🗺️", color: "#14b8a6", min: 1,   max: 8,   mean: 3,   std: 1.8 },
  { id: "rain",   label: "Rainfall",               icon: "🌧️", color: "#3b82f6", min: 0,   max: 380, mean: 142, std: 68 },
  { id: "temp",   label: "Temperature",            icon: "🌡️", color: "#f97316", min: 12,  max: 48,  mean: 32,  std: 8 },
  { id: "hum",    label: "Humidity",               icon: "💧", color: "#06b6d4", min: 28,  max: 98,  mean: 62,  std: 14 },
  { id: "dbench", label: "Distance to Bench",      icon: "📏", color: "#eab308", min: 0,   max: 500, mean: 120, std: 88 },
  { id: "bheight",label: "Bench Height",           icon: "📊", color: "#a855f7", min: 5,   max: 35,  mean: 15,  std: 6 },
  { id: "tri",    label: "Terrain Ruggedness",     icon: "🏔️", color: "#ec4899", min: 0,   max: 80,  mean: 22,  std: 18 },
  { id: "flow",   label: "Flow Accumulation",      icon: "🌊", color: "#0ea5e9", min: 0,   max: 9800,mean: 420, std: 1200 },
  { id: "tpi",    label: "Topographic Position",   icon: "📍", color: "#84cc16", min: -42, max: 55,  mean: 2,   std: 15 },
];

function FeaturePage() {
  const [extracted, setExtracted] = useState(false);
  const [loading, setLoading]     = useState(false);
  const [selected, setSelected]   = useState(FEATURES[0]);

  const distData = Array.from({ length: 30 }, (_, i) => {
    const x = selected.min + (i / 29) * (selected.max - selected.min);
    const z = (x - selected.mean) / selected.std;
    return Math.round(5000 * Math.exp(-0.5 * z * z));
  });
  const maxDist = Math.max(...distData);

  const extract = () => {
    setLoading(true);
    setTimeout(() => { setLoading(false); setExtracted(true); }, 2500);
  };

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">🧬 Feature Extraction</h2>
          <p className="gic-page-sub">Automated ML feature generation from satellite & terrain data</p>
        </div>
        <button className={`gic-action-btn ${loading ? "running" : ""}`} onClick={extract} disabled={loading}>
          {loading ? <><span className="gic-spinner" />Extracting…</> : "⚡ Extract Features"}
        </button>
      </div>

      <div className="gic-feat-layout">
        <div className="gic-feat-cards">
          {FEATURES.map(f => (
            <GlassCard
              key={f.id}
              className={`gic-feat-card ${selected?.id === f.id ? "active" : ""} ${!extracted ? "dim" : ""}`}
              onClick={() => extracted && setSelected(f)}
              glow={selected?.id === f.id && extracted ? f.color : undefined}
            >
              <div className="gic-feat-top">
                <span className="gic-feat-icon">{f.icon}</span>
                <span className="gic-feat-name">{f.label}</span>
              </div>
              {extracted ? (
                <>
                  <div className="gic-feat-stats">
                    <div className="gic-feat-stat"><span>Min</span><span style={{ color: f.color }}>{f.min}</span></div>
                    <div className="gic-feat-stat"><span>Max</span><span style={{ color: f.color }}>{f.max}</span></div>
                    <div className="gic-feat-stat"><span>Mean</span><span style={{ color: f.color }}>{f.mean}</span></div>
                    <div className="gic-feat-stat"><span>StdDev</span><span style={{ color: f.color }}>{f.std}</span></div>
                  </div>
                  <ProgressBar value={Math.min(100, Math.abs(f.mean / (f.max || 1)) * 100)} color={f.color} />
                </>
              ) : (
                <div className="gic-feat-pending">
                  {loading ? <span className="gic-spinner" style={{ borderTopColor: f.color }} /> : "—"}
                </div>
              )}
            </GlassCard>
          ))}
        </div>

        {/* Distribution Chart */}
        {extracted && selected && (
          <GlassCard className="gic-feat-dist" glow={selected.color}>
            <h3 className="gic-card-title" style={{ color: selected.color }}>
              {selected.icon} {selected.label} — Distribution
            </h3>
            <div className="gic-dist-chart">
              {distData.map((v, i) => (
                <div key={i} className="gic-dist-bar-wrap">
                  <div
                    className="gic-dist-bar"
                    style={{ height: `${(v / maxDist) * 100}%`, background: `${selected.color}${Math.round(80 + (v / maxDist) * 175).toString(16).padStart(2, "0")}` }}
                  />
                </div>
              ))}
            </div>
            <div className="gic-dist-axis">
              <span>{selected.min}</span><span>mean: {selected.mean}</span><span>{selected.max}</span>
            </div>
            <div className="gic-stat-pills">
              <div className="gic-stat-pill" style={{ borderColor: selected.color + "40" }}>
                <span>MIN</span><strong style={{ color: selected.color }}>{selected.min}</strong>
              </div>
              <div className="gic-stat-pill" style={{ borderColor: selected.color + "40" }}>
                <span>MAX</span><strong style={{ color: selected.color }}>{selected.max}</strong>
              </div>
              <div className="gic-stat-pill" style={{ borderColor: selected.color + "40" }}>
                <span>MEAN</span><strong style={{ color: selected.color }}>{selected.mean}</strong>
              </div>
              <div className="gic-stat-pill" style={{ borderColor: selected.color + "40" }}>
                <span>STD</span><strong style={{ color: selected.color }}>{selected.std}</strong>
              </div>
            </div>
          </GlassCard>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE 4 — DATASET GENERATOR
═══════════════════════════════════════════════════════════ */
const DS_COLUMNS = ["Latitude","Longitude","Elevation","Slope","Aspect","Curvature","NDVI","Rainfall","Temperature","Humidity","Distance_Bench","Historical_RF","Risk_Label"];

function generateRow(i) {
  const lat  = (22.05 + Math.random() * 0.01).toFixed(6);
  const lon  = (82.53 + Math.random() * 0.01).toFixed(6);
  const elev = (280 + Math.random() * 500).toFixed(1);
  const slp  = (Math.random() * 70).toFixed(2);
  const asp  = (Math.random() * 360).toFixed(1);
  const cur  = (Math.random() * 6 - 3).toFixed(3);
  const ndvi = (Math.random() * 1.1 - 0.2).toFixed(3);
  const rain = (Math.random() * 380).toFixed(1);
  const temp = (12 + Math.random() * 36).toFixed(1);
  const hum  = (28 + Math.random() * 70).toFixed(1);
  const db   = (Math.random() * 500).toFixed(0);
  const hrf  = (Math.random() * 5).toFixed(0);
  const risk = slp > 45 || cur > 2 ? "HIGH" : slp > 25 ? "MODERATE" : "LOW";
  return [lat,lon,elev,slp,asp,cur,ndvi,rain,temp,hum,db,hrf,risk];
}

function DatasetPage() {
  const [rows, setRows]     = useState([]);
  const [loading, setLoad]  = useState(false);
  const [count, setCount]   = useState(500);

  const generate = () => {
    setLoad(true);
    setTimeout(() => {
      setRows(Array.from({ length: count }, (_, i) => generateRow(i)));
      setLoad(false);
    }, 1500);
  };

  const stats = rows.length > 0 ? {
    total: rows.length,
    high: rows.filter(r => r[12] === "HIGH").length,
    mod:  rows.filter(r => r[12] === "MODERATE").length,
    low:  rows.filter(r => r[12] === "LOW").length,
  } : null;

  const downloadCSV = () => {
    const csv = [DS_COLUMNS.join(","), ...rows.map(r => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "geoshield_dataset.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">📊 Dataset Generator</h2>
          <p className="gic-page-sub">ML-ready dataset creation with labeled rockfall risk zones</p>
        </div>
        <div className="gic-ds-controls">
          <input type="number" value={count} min={100} max={10000} step={100}
            onChange={e => setCount(Number(e.target.value))} className="gic-count-input" />
          <button className={`gic-action-btn ${loading ? "running" : ""}`} onClick={generate} disabled={loading}>
            {loading ? <><span className="gic-spinner" />Generating…</> : "⚡ Generate Dataset"}
          </button>
        </div>
      </div>

      <div className="gic-ds-layout">
        {/* Table */}
        <GlassCard className="gic-ds-table-wrap">
          <div className="gic-ds-table-header">
            <h3 className="gic-card-title">📋 Dataset Preview</h3>
            <div className="gic-ds-btns">
              <button className="gic-sm-btn" onClick={downloadCSV} disabled={!rows.length}>⬇ Download CSV</button>
              <button className="gic-sm-btn" disabled>📤 Export GeoJSON</button>
              <button className="gic-sm-btn" disabled>🗺️ Export Shapefile</button>
            </div>
          </div>
          {rows.length > 0 ? (
            <div className="gic-table-scroll">
              <table className="gic-dataset-table">
                <thead>
                  <tr>{DS_COLUMNS.map(c => <th key={c}>{c}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.slice(0, 50).map((r, i) => (
                    <tr key={i}>
                      {r.map((v, j) => (
                        <td key={j} style={j === 12 ? {
                          color: v === "HIGH" ? "#ef4444" : v === "MODERATE" ? "#f59e0b" : "#10b981",
                          fontWeight: 700,
                        } : {}}>
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="gic-ds-empty">
              <span>📊</span>
              <p>Generate a dataset to preview rows here</p>
            </div>
          )}
        </GlassCard>

        {/* Stats sidebar */}
        <div className="gic-ds-stats-col">
          <GlassCard glow="#00e5ff">
            <h3 className="gic-card-title">📈 Dataset Statistics</h3>
            {stats ? (
              <div className="gic-ds-stat-list">
                <div className="gic-ds-stat-item"><span>Total Samples</span><strong style={{ color: "#00e5ff" }}>{stats.total.toLocaleString()}</strong></div>
                <div className="gic-ds-stat-item"><span>Features</span><strong style={{ color: "#8b5cf6" }}>{DS_COLUMNS.length - 1}</strong></div>
                <div className="gic-ds-stat-item"><span>Label Column</span><strong style={{ color: "#94a3b8" }}>Risk_Label</strong></div>
                <hr className="gic-divider" />
                <div className="gic-ds-stat-item"><span>HIGH Risk</span><strong style={{ color: "#ef4444" }}>{stats.high} ({Math.round(stats.high/stats.total*100)}%)</strong></div>
                <ProgressBar value={stats.high / stats.total * 100} color="#ef4444" />
                <div className="gic-ds-stat-item"><span>MODERATE Risk</span><strong style={{ color: "#f59e0b" }}>{stats.mod} ({Math.round(stats.mod/stats.total*100)}%)</strong></div>
                <ProgressBar value={stats.mod / stats.total * 100} color="#f59e0b" />
                <div className="gic-ds-stat-item"><span>LOW Risk</span><strong style={{ color: "#10b981" }}>{stats.low} ({Math.round(stats.low/stats.total*100)}%)</strong></div>
                <ProgressBar value={stats.low / stats.total * 100} color="#10b981" />
              </div>
            ) : (
              <p style={{ color: "#475569", fontSize: "0.75rem", marginTop: 12 }}>Generate dataset to view statistics</p>
            )}
          </GlassCard>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE 5 — AI MODEL TRAINING
═══════════════════════════════════════════════════════════ */
const MODELS = [
  { id: "rf",      label: "Random Forest",  icon: "🌲", color: "#10b981" },
  { id: "xgb",     label: "XGBoost",        icon: "⚡", color: "#f59e0b" },
  { id: "lgbm",    label: "LightGBM",       icon: "💡", color: "#8b5cf6" },
  { id: "catboost",label: "CatBoost",       icon: "🐱", color: "#f97316" },
  { id: "lstm",    label: "LSTM",           icon: "🔁", color: "#00e5ff" },
  { id: "cnn",     label: "CNN",            icon: "🧠", color: "#ec4899" },
];

function TrainingPage() {
  const [selModel, setSelModel]   = useState("rf");
  const [phase, setPhase]         = useState("idle"); // idle | training | paused | done
  const [epoch, setEpoch]         = useState(0);
  const [maxEpoch]                = useState(50);
  const [trainAcc, setTrainAcc]   = useState(0);
  const [valAcc, setValAcc]       = useState(0);
  const [lossHistory, setLossHist] = useState([]);
  const [valHistory, setValHist]  = useState([]);
  const timerRef = useRef(null);

  const startTraining = () => {
    setPhase("training");
    setEpoch(0); setTrainAcc(0); setValAcc(0);
    setLossHist([]); setValHist([]);
    const run = (e) => {
      if (e >= maxEpoch) { setPhase("done"); return; }
      timerRef.current = setTimeout(() => {
        const ta = Math.min(99.8, 60 + e * 0.8 + Math.random() * 2);
        const va = Math.min(97.5, 58 + e * 0.75 + Math.random() * 2);
        setEpoch(e + 1);
        setTrainAcc(ta);
        setValAcc(va);
        setLossHist(prev => [...prev.slice(-49), +(1.2 * Math.exp(-e * 0.08) + Math.random() * 0.05).toFixed(3)]);
        setValHist(prev => [...prev.slice(-49), +(1.4 * Math.exp(-e * 0.07) + Math.random() * 0.08).toFixed(3)]);
        run(e + 1);
      }, 120);
    };
    run(0);
  };

  const pauseTraining  = () => { clearTimeout(timerRef.current); setPhase("paused"); };
  const resumeTraining = () => {
    setPhase("training");
    const run = (e) => {
      if (e >= maxEpoch) { setPhase("done"); return; }
      timerRef.current = setTimeout(() => {
        const ta = Math.min(99.8, 60 + e * 0.8 + Math.random() * 2);
        const va = Math.min(97.5, 58 + e * 0.75 + Math.random() * 2);
        setEpoch(e + 1);
        setTrainAcc(ta);
        setValAcc(va);
        setLossHist(prev => [...prev.slice(-49), +(1.2 * Math.exp(-e * 0.08) + Math.random() * 0.05).toFixed(3)]);
        setValHist(prev => [...prev.slice(-49), +(1.4 * Math.exp(-e * 0.07) + Math.random() * 0.08).toFixed(3)]);
        run(e + 1);
      }, 120);
    };
    run(epoch);
  };

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const model = MODELS.find(m => m.id === selModel);
  const precision  = trainAcc > 0 ? (trainAcc * 0.98).toFixed(1) : "—";
  const recall     = trainAcc > 0 ? (trainAcc * 0.97).toFixed(1) : "—";
  const f1         = trainAcc > 0 ? (trainAcc * 0.975).toFixed(1) : "—";

  /* Confusion matrix mock */
  const cm = [[Math.round(trainAcc * 0.9), Math.round((100 - trainAcc) * 0.4)],
              [Math.round((100 - trainAcc) * 0.6), Math.round(trainAcc * 0.88)]];

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">🤖 AI Model Training</h2>
          <p className="gic-page-sub">Professional training workspace with real-time metrics</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {phase === "idle" && <button className="gic-action-btn" onClick={startTraining}>▶ Start Training</button>}
          {phase === "training" && <button className="gic-action-btn running" onClick={pauseTraining}>⏸ Pause</button>}
          {phase === "paused" && <button className="gic-action-btn" onClick={resumeTraining}>▶ Resume</button>}
          {phase === "done" && (
            <>
              <button className="gic-action-btn" style={{ background: "rgba(16,185,129,0.15)", borderColor: "#10b981", color: "#10b981" }}>💾 Save Model</button>
              <button className="gic-action-btn" style={{ background: "rgba(0,229,255,0.12)", borderColor: "#00e5ff", color: "#00e5ff" }}>🚀 Deploy Model</button>
            </>
          )}
        </div>
      </div>

      <div className="gic-train-layout">
        {/* Model selector */}
        <GlassCard className="gic-model-selector">
          <h3 className="gic-card-title">🎛️ Model Selection</h3>
          <div className="gic-model-grid">
            {MODELS.map(m => (
              <div
                key={m.id}
                className={`gic-model-card ${selModel === m.id ? "active" : ""}`}
                style={{ "--model-color": m.color }}
                onClick={() => phase === "idle" && setSelModel(m.id)}
              >
                <span className="gic-model-icon">{m.icon}</span>
                <span className="gic-model-name">{m.label}</span>
                {selModel === m.id && <span className="gic-model-check" style={{ color: m.color }}>✓</span>}
              </div>
            ))}
          </div>

          {/* Epoch progress */}
          <div style={{ marginTop: 20 }}>
            <div className="gic-prog-label">
              Epoch Progress
              <span style={{ color: model.color }}>{epoch} / {maxEpoch}</span>
            </div>
            <ProgressBar value={(epoch / maxEpoch) * 100} color={model.color} />
          </div>

          {/* Metrics */}
          <div className="gic-metric-grid">
            {[
              { label: "Training Acc",   value: trainAcc > 0 ? trainAcc.toFixed(1) + "%" : "—", color: model.color },
              { label: "Validation Acc", value: valAcc > 0 ? valAcc.toFixed(1) + "%" : "—",   color: "#00e5ff" },
              { label: "Precision",      value: precision + "%",  color: "#10b981" },
              { label: "Recall",         value: recall + "%",     color: "#f59e0b" },
              { label: "F1 Score",       value: f1 + "%",         color: "#8b5cf6" },
            ].map(m => (
              <div key={m.label} className="gic-metric-item">
                <span>{m.label}</span>
                <strong style={{ color: m.color }}>{m.value}</strong>
              </div>
            ))}
          </div>
        </GlassCard>

        {/* Charts panel */}
        <div className="gic-charts-panel">
          {/* Loss curve */}
          <GlassCard glow="#00e5ff">
            <h3 className="gic-card-title">📉 Training Loss</h3>
            <div className="gic-loss-chart">
              {lossHistory.length > 1 && (() => {
                const max = Math.max(...lossHistory, ...valHistory);
                const W = 400, H = 80;
                const tlPts = lossHistory.map((v,i) => `${(i/(lossHistory.length-1))*W},${H - (v/max)*H}`).join(" ");
                const vlPts = valHistory.map((v,i) => `${(i/(valHistory.length-1))*W},${H - (v/max)*H}`).join(" ");
                return (
                  <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: 80 }}>
                    <polyline points={tlPts} fill="none" stroke="#00e5ff" strokeWidth="2" />
                    <polyline points={vlPts} fill="none" stroke="#8b5cf6" strokeWidth="2" strokeDasharray="4 2" />
                  </svg>
                );
              })()}
              {lossHistory.length <= 1 && (
                <div className="gic-chart-empty">Start training to view loss curves</div>
              )}
              <div className="gic-chart-legend">
                <span><span style={{ color: "#00e5ff" }}>— </span>Train Loss</span>
                <span><span style={{ color: "#8b5cf6" }}>- - </span>Val Loss</span>
              </div>
            </div>
          </GlassCard>

          {/* ROC Curve */}
          <GlassCard glow="#10b981">
            <h3 className="gic-card-title">📊 ROC Curve</h3>
            <div className="gic-roc-chart">
              <svg viewBox="0 0 100 100" style={{ width: "100%", height: 120 }}>
                <line x1="0" y1="100" x2="100" y2="0" stroke="#1e293b" strokeWidth="0.8" strokeDasharray="3 2" />
                <path d={`M0,100 Q20,60 40,30 Q60,10 80,5 L100,0`} fill="none" stroke="#10b981" strokeWidth="2" />
                <path d={`M0,100 Q20,60 40,30 Q60,10 80,5 L100,0 L100,100 Z`} fill="rgba(16,185,129,0.08)" />
                <text x="55" y="50" fill="#10b981" fontSize="7" fontFamily="monospace">AUC = {trainAcc > 0 ? (0.88 + trainAcc * 0.001).toFixed(3) : "0.000"}</text>
              </svg>
            </div>
          </GlassCard>

          {/* Confusion Matrix */}
          <GlassCard glow="#f59e0b">
            <h3 className="gic-card-title">🔲 Confusion Matrix</h3>
            <div className="gic-cm">
              <div className="gic-cm-grid">
                {cm.map((row, i) => row.map((v, j) => (
                  <div key={`${i}${j}`} className="gic-cm-cell"
                    style={{ background: i === j ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.1)", color: i === j ? "#10b981" : "#ef4444" }}>
                    {trainAcc > 0 ? v : "—"}
                  </div>
                )))}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: "0.6rem", color: "#475569" }}>
                <span>Pred: Negative</span><span>Pred: Positive</span>
              </div>
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE 6 — MODEL DEPLOYMENT
═══════════════════════════════════════════════════════════ */
const DEPLOYED_MODELS = [
  { version: "v2.4.1", name: "Random Forest", accuracy: "96.2%", date: "2024-03-15", status: "deployed", endpoint: "/api/predict/rf/v2" },
  { version: "v2.3.0", name: "XGBoost",       accuracy: "94.8%", date: "2024-02-20", status: "idle",     endpoint: "/api/predict/xgb/v2" },
  { version: "v1.9.2", name: "LightGBM",      accuracy: "93.1%", date: "2024-01-10", status: "idle",     endpoint: "/api/predict/lgbm/v1" },
  { version: "v1.5.0", name: "LSTM",          accuracy: "91.5%", date: "2023-12-01", status: "idle",     endpoint: "/api/predict/lstm/v1" },
];

function DeploymentPage() {
  const [models, setModels] = useState(DEPLOYED_MODELS);

  const activate = (i) => setModels(m => m.map((mod, j) => ({ ...mod, status: j === i ? "deployed" : "idle" })));
  const rollback = (i) => alert(`Rolling back to previous version before ${models[i].version}…`);
  const del      = (i) => setModels(m => m.filter((_, j) => j !== i));

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">🚀 Model Deployment</h2>
          <p className="gic-page-sub">Deploy, manage & monitor production AI models</p>
        </div>
        <StatusBadge status="active" />
      </div>

      <div className="gic-deploy-grid">
        {models.map((m, i) => (
          <GlassCard key={m.version} className="gic-deploy-card" glow={m.status === "deployed" ? "#10b981" : undefined}>
            <div className="gic-deploy-header">
              <div>
                <span className="gic-deploy-version">{m.version}</span>
                <span className="gic-deploy-name">{m.name}</span>
              </div>
              <StatusBadge status={m.status} />
            </div>
            <div className="gic-deploy-meta">
              <div><span>Accuracy</span><strong style={{ color: "#00e5ff" }}>{m.accuracy}</strong></div>
              <div><span>Trained</span><strong style={{ color: "#94a3b8" }}>{m.date}</strong></div>
              <div><span>Endpoint</span><code style={{ color: "#8b5cf6", fontSize: "0.65rem" }}>{m.endpoint}</code></div>
            </div>
            <div className="gic-deploy-actions">
              <button className="gic-deploy-btn activate" onClick={() => activate(i)} disabled={m.status === "deployed"}>
                {m.status === "deployed" ? "✓ Active" : "⚡ Activate"}
              </button>
              <button className="gic-deploy-btn rollback" onClick={() => rollback(i)}>↩ Rollback</button>
              <button className="gic-deploy-btn delete" onClick={() => del(i)}>🗑 Delete</button>
            </div>
          </GlassCard>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE 7 — LIVE PREDICTION TEST
═══════════════════════════════════════════════════════════ */
const RISK_COLORS = { HIGH: "#ef4444", MODERATE: "#f97316", LOW: "#10b981" };

function PredictionPage() {
  const [lat, setLat]       = useState("22.0574");
  const [lon, setLon]       = useState("82.5387");
  const [running, setRun]   = useState(false);
  const [result, setResult] = useState(null);
  const [step, setStep]     = useState(0);

  const STEPS = ["Satellite Image", "Terrain Features", "Current Weather", "AI Prediction", "Rockfall Probability", "Risk Level", "AI Recommendation"];

  const predict = () => {
    setRun(true); setResult(null); setStep(0);
    STEPS.forEach((_, i) => {
      setTimeout(() => {
        setStep(i + 1);
        if (i === STEPS.length - 1) {
          const prob   = Math.round(Math.random() * 100);
          const risk   = prob >= 70 ? "HIGH" : prob >= 40 ? "MODERATE" : "LOW";
          const recs   = {
            HIGH:     "🚨 IMMEDIATE EVACUATION — Critical rockfall probability detected. All personnel must leave the zone immediately. Notify emergency response team.",
            MODERATE: "⚠️ ELEVATED RISK — Restrict non-essential access. Deploy additional monitoring sensors. Inspect bench geometry within 2 hours.",
            LOW:      "✅ CONDITIONS STABLE — Continue normal operations with standard monitoring protocols. Review weekly geotechnical assessment.",
          };
          setResult({ prob, risk, rec: recs[risk], lat, lon,
            features: { elevation: (280 + Math.random()*500).toFixed(1), slope: (Math.random()*70).toFixed(1),
              aspect: (Math.random()*360).toFixed(0), ndvi: (Math.random()).toFixed(3),
              rainfall: (Math.random()*380).toFixed(1), temp: (20+Math.random()*28).toFixed(1) }
          });
          setRun(false);
        }
      }, i * 600);
    });
  };

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">🎯 Live Prediction Test</h2>
          <p className="gic-page-sub">Real-time rockfall risk assessment for any mine location</p>
        </div>
        <StatusBadge status={running ? "training" : "ready"} />
      </div>

      <div className="gic-pred-layout">
        {/* Input panel */}
        <GlassCard className="gic-pred-input" glow="#00e5ff">
          <h3 className="gic-card-title">📍 Select Mine Point</h3>
          <div className="gic-form-row">
            <div className="gic-form-group">
              <label>Latitude</label>
              <input value={lat} onChange={e => setLat(e.target.value)} disabled={running} />
            </div>
            <div className="gic-form-group">
              <label>Longitude</label>
              <input value={lon} onChange={e => setLon(e.target.value)} disabled={running} />
            </div>
          </div>

          {/* Mini map */}
          <div className="gic-aoi-map" style={{ height: 180 }}>
            <div className="gic-aoi-grid" />
            <div className="gic-aoi-crosshair">
              <div className={`gic-aoi-dot ${running ? "pulse" : ""}`} style={result ? { background: RISK_COLORS[result.risk] } : {}} />
              <span className="gic-aoi-label" style={result ? { color: RISK_COLORS[result.risk] } : {}}>
                {result ? `${result.risk} RISK` : "Gevra Mine"}
              </span>
              <span className="gic-aoi-coords">{lat}°N  {lon}°E</span>
            </div>
            <div className="gic-aoi-corner tl" /><div className="gic-aoi-corner tr" />
            <div className="gic-aoi-corner bl" /><div className="gic-aoi-corner br" />
            {running && <div className="gic-aoi-scan" />}
          </div>

          <button className={`gic-action-btn ${running ? "running" : ""}`} onClick={predict} disabled={running} style={{ width: "100%", marginTop: 12 }}>
            {running ? <><span className="gic-spinner" />Analyzing…</> : "⚡ Run Prediction"}
          </button>

          {/* Pipeline steps */}
          <div className="gic-pred-pipeline">
            {STEPS.map((s, i) => (
              <div key={s} className={`gic-pred-step ${step > i ? "done" : step === i && running ? "active" : ""}`}>
                <span className="gic-pred-step-icon">
                  {step > i ? "✓" : step === i && running ? <span className="gic-spinner" style={{ borderTopColor: "#00e5ff", width: 10, height: 10, borderWidth: 1.5 }} /> : "○"}
                </span>
                <span>{s}</span>
              </div>
            ))}
          </div>
        </GlassCard>

        {/* Result panel */}
        {result && (
          <div className="gic-pred-result-col">
            <GlassCard glow={RISK_COLORS[result.risk]} className="gic-pred-prob-card">
              <h3 className="gic-card-title">📊 Rockfall Probability</h3>
              <div className="gic-prob-display" style={{ color: RISK_COLORS[result.risk] }}>
                <span className="gic-prob-num">{result.prob}%</span>
                <span className="gic-prob-label">{result.risk} RISK</span>
              </div>
              <div className="gic-prob-bar-wrap">
                <div className="gic-prob-bar" style={{ width: `${result.prob}%`, background: `linear-gradient(90deg, ${RISK_COLORS[result.risk]}55, ${RISK_COLORS[result.risk]})` }} />
              </div>
              <ProgressBar value={result.prob} color={RISK_COLORS[result.risk]} />
            </GlassCard>

            <GlassCard glow="#8b5cf6">
              <h3 className="gic-card-title">🧬 Terrain Features</h3>
              <div className="gic-pred-feat-grid">
                {Object.entries(result.features).map(([k, v]) => (
                  <div key={k} className="gic-pred-feat-item">
                    <span>{k}</span><strong style={{ color: "#00e5ff" }}>{v}</strong>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard glow={RISK_COLORS[result.risk]} className="gic-pred-rec">
              <h3 className="gic-card-title">🤖 AI Recommendation</h3>
              <p style={{ color: RISK_COLORS[result.risk], lineHeight: 1.7, fontSize: "0.82rem" }}>{result.rec}</p>
            </GlassCard>
          </div>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE — PREDICTION HISTORY
═══════════════════════════════════════════════════════════ */
function HistoryPage() {
  const history = Array.from({ length: 20 }, (_, i) => {
    const prob = Math.round(Math.random() * 100);
    const risk = prob >= 70 ? "HIGH" : prob >= 40 ? "MODERATE" : "LOW";
    return { id: i + 1, date: `2024-0${Math.ceil((i+1)/7)}-${10 + i}`, lat: (22.05 + Math.random() * 0.02).toFixed(4), lon: (82.53 + Math.random() * 0.02).toFixed(4), prob, risk, model: MODELS[i % MODELS.length].label };
  });

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">📜 Prediction History</h2>
          <p className="gic-page-sub">Log of all AI rockfall risk predictions</p>
        </div>
      </div>
      <GlassCard>
        <div className="gic-table-scroll">
          <table className="gic-dataset-table">
            <thead>
              <tr><th>#</th><th>Date</th><th>Latitude</th><th>Longitude</th><th>Model</th><th>Probability</th><th>Risk</th></tr>
            </thead>
            <tbody>
              {history.map(h => (
                <tr key={h.id}>
                  <td>{h.id}</td>
                  <td>{h.date}</td>
                  <td>{h.lat}</td>
                  <td>{h.lon}</td>
                  <td>{h.model}</td>
                  <td style={{ color: RISK_COLORS[h.risk] }}>{h.prob}%</td>
                  <td><span className="gic-badge" style={{ color: RISK_COLORS[h.risk], borderColor: RISK_COLORS[h.risk] + "40" }}>{h.risk}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   PAGE — SETTINGS
═══════════════════════════════════════════════════════════ */
function SettingsPage() {
  const [apiKey, setApiKey]         = useState("GEE-XXXXXXXXXX-XXXX");
  const [geeProject, setGeeProj]    = useState("geoshield-ai-platform");
  const [autoTrain, setAutoTrain]   = useState(false);
  const [notif, setNotif]           = useState(true);

  return (
    <div className="gic-page">
      <div className="gic-page-header">
        <div>
          <h2 className="gic-page-title">⚙️ Settings</h2>
          <p className="gic-page-sub">Configure API connections, credentials & pipeline behavior</p>
        </div>
      </div>
      <div className="gic-settings-grid">
        <GlassCard glow="#00e5ff">
          <h3 className="gic-card-title">🔑 API Configuration</h3>
          <div className="gic-form-group">
            <label>Google Earth Engine API Key</label>
            <input value={apiKey} onChange={e => setApiKey(e.target.value)} type="password" />
          </div>
          <div className="gic-form-group">
            <label>GEE Project ID</label>
            <input value={geeProject} onChange={e => setGeeProj(e.target.value)} />
          </div>
          <div className="gic-form-group">
            <label>GeoShield Backend URL</label>
            <input defaultValue="http://localhost:5000" />
          </div>
          <button className="gic-action-btn" style={{ marginTop: 12 }}>💾 Save Configuration</button>
        </GlassCard>

        <GlassCard glow="#8b5cf6">
          <h3 className="gic-card-title">🤖 Pipeline Settings</h3>
          <div className="gic-toggle-row">
            <span>Auto-retrain models weekly</span>
            <button className={`gic-toggle ${autoTrain ? "on" : ""}`} onClick={() => setAutoTrain(a => !a)}>
              <div className="gic-toggle-thumb" />
            </button>
          </div>
          <div className="gic-toggle-row">
            <span>Push notification on training complete</span>
            <button className={`gic-toggle ${notif ? "on" : ""}`} onClick={() => setNotif(n => !n)}>
              <div className="gic-toggle-thumb" />
            </button>
          </div>
          <div className="gic-form-group" style={{ marginTop: 12 }}>
            <label>Default Model</label>
            <select defaultValue="rf">
              {MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="gic-card-title">📡 API Endpoints</h3>
          <div className="gic-endpoint-list">
            {Object.entries(API).map(([k, v]) => (
              <div key={k} className="gic-endpoint-item">
                <code style={{ color: "#8b5cf6" }}>/{k}</code>
                <span style={{ color: "#475569", fontSize: "0.7rem" }}>{v}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   MAIN GEOINTEL CENTER COMPONENT
═══════════════════════════════════════════════════════════ */
const PAGE_MAP = {
  satellite:  <SatellitePage />,
  terrain:    <TerrainPage />,
  features:   <FeaturePage />,
  dataset:    <DatasetPage />,
  training:   <TrainingPage />,
  deployment: <DeploymentPage />,
  prediction: <PredictionPage />,
  history:    <HistoryPage />,
  settings:   <SettingsPage />,
};

export default function GeoIntelCenter({ onBack }) {
  const [activePage, setActivePage] = useState("satellite");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="gic-root">
      {/* Particle background */}
      <div className="gic-bg-grid" />
      <div className="gic-bg-glow" />

      {/* ── Header ── */}
      <header className="gic-header">
        <div className="gic-header-left">
          <button className="gic-back-btn" onClick={onBack} title="Back to Dashboard">
            ← Dashboard
          </button>
          <div className="gic-logo">
            <span className="gic-logo-icon">🛰️</span>
            <div>
              <h1 className="gic-title">GeoShield · Intelligence Center</h1>
              <p className="gic-subtitle">GEOSPATIAL AI TRAINING PLATFORM</p>
            </div>
          </div>
        </div>

        <div className="gic-header-center">
          <div className="gic-sys-status">
            <span className="gic-status-dot" />
            <span>SYSTEM READY</span>
          </div>
        </div>

        <div className="gic-header-right">
          <div className="gic-hdr-pill">🌍 Gevra Mine · 22.05°N, 82.53°E</div>
          <div className="gic-hdr-pill" style={{ color: "#10b981", borderColor: "rgba(16,185,129,0.25)" }}>● GEE CONNECTED</div>
          <button className="gic-hamburger" onClick={() => setSidebarOpen(s => !s)}>☰</button>
        </div>
      </header>

      <div className="gic-layout">
        {/* ── Sidebar ── */}
        <aside className={`gic-sidebar ${sidebarOpen ? "open" : ""}`}>
          <div className="gic-sidebar-section-title">PIPELINE</div>
          {NAV_ITEMS.map(item => (
            <button
              key={item.id}
              className={`gic-nav-item ${activePage === item.id ? "active" : ""}`}
              onClick={() => { setActivePage(item.id); setSidebarOpen(false); }}
            >
              <span className="gic-nav-icon">{item.icon}</span>
              <span className="gic-nav-label">{item.label}</span>
              {activePage === item.id && <span className="gic-nav-active-bar" />}
            </button>
          ))}

          <div className="gic-sidebar-footer">
            <div className="gic-sidebar-version">GeoShield Intel v1.0</div>
            <div className="gic-sidebar-env">Endpoint: localhost:5000</div>
          </div>
        </aside>

        {/* ── Main Content ── */}
        <main className="gic-main">
          <div key={activePage} className="gic-page-anim">
            {PAGE_MAP[activePage]}
          </div>
        </main>
      </div>
    </div>
  );
}
