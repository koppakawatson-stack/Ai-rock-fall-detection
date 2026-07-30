import React, { useEffect, useState, useRef, useCallback } from "react";
import axios from "axios";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer
} from 'recharts';
import "./App.css";
import MineCanvas from "./components/ThreeMineCanvas";
import GeoIntelCenter from "./components/GeoIntelCenter";

/* ─────────────────────────── Error Boundary ─────────────────────────── */
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { hasError: false, error: null }; }
  static getDerivedStateFromError(e) { return { hasError: true, error: e }; }
  render() {
    if (this.state.hasError)
      return <div style={{ color: "#ef4444", padding: 24 }}><h2>⚠ Error: {this.state.error?.message}</h2></div>;
    return this.props.children;
  }
}

/* ─────────────────────────── Constants ─────────────────────────── */
const locations = ["Zone A - Deep Shaft", "Zone B - Main Tunnel", "Zone C - North Entry", "Zone D - Lower Level"];

/* ─────────────────────────── Helpers ─────────────────────────── */
function getRiskMeta(score) {
  if (score >= 76) return { color: "#ef4444", label: "CRITICAL", bgAlpha: "rgba(239,68,68,0.12)",   dotClass: "dot-critical" };
  if (score >= 51) return { color: "#f97316", label: "HIGH",     bgAlpha: "rgba(249,115,22,0.12)",  dotClass: "dot-high"     };
  if (score >= 26) return { color: "#eab308", label: "MODERATE", bgAlpha: "rgba(234,179,8,0.12)",   dotClass: "dot-moderate" };
  return                  { color: "#10b981", label: "SAFE",     bgAlpha: "rgba(16,185,129,0.08)",  dotClass: "dot-safe"     };
}

function getTlIcon(score) {
  if (score >= 76) return "🚨";
  if (score >= 51) return "⚠️";
  if (score >= 26) return "📊";
  return "✅";
}

/* ─────────────────────────── Particle Background ─────────────────────────── */
function ParticleCanvas() {
  const ref = useRef(null);
  const particlesRef = useRef([]);
  const animRef      = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    const resize = () => {
      canvas.width  = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    // Initialize particles
    const count = Math.floor((window.innerWidth * window.innerHeight) / 14000);
    particlesRef.current = Array.from({ length: count }, () => ({
      x:    Math.random() * window.innerWidth,
      y:    Math.random() * window.innerHeight,
      vx:   (Math.random() - 0.5) * 0.4,
      vy:   (Math.random() - 0.5) * 0.4,
      r:    Math.random() * 1.5 + 0.5,
      alpha: Math.random() * 0.6 + 0.2,
    }));

    const draw = () => {
      const W = canvas.width, H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      particlesRef.current.forEach(p => {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0) p.x = W; if (p.x > W) p.x = 0;
        if (p.y < 0) p.y = H; if (p.y > H) p.y = 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(0,229,255,${p.alpha})`;
        ctx.fill();
      });
      animRef.current = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animRef.current);
    };
  }, []);

  return <canvas ref={ref} className="gs-particle-canvas" />;
}

/* ─────────────────────────── Circular Progress Ring ─────────────────────────── */
function ProgressRing({ value, max = 100, color, size = 44, strokeWidth = 4 }) {
  const r          = (size - strokeWidth) / 2;
  const circ       = 2 * Math.PI * r;
  const pct        = Math.min(value / max, 1);
  const dashOffset = circ * (1 - pct);
  return (
    <div className="gsc-ring-wrap" style={{ width: size, height: size }}>
      <svg className="gsc-ring-svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="gsc-ring-bg" cx={size/2} cy={size/2} r={r} strokeWidth={strokeWidth} />
        <circle
          className="gsc-ring-fill"
          cx={size/2} cy={size/2} r={r}
          strokeWidth={strokeWidth}
          stroke={color}
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
          style={{ filter: `drop-shadow(0 0 4px ${color}88)` }}
        />
      </svg>
      <div className="gsc-ring-label" style={{ color }}>{Math.round(pct * 100)}</div>
    </div>
  );
}

/* ─────────────────────────── Custom Recharts Tooltip ─────────────────────────── */
function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="recharts-tooltip-custom">
      <p>{payload[0].name}: <strong>{typeof payload[0].value === 'number' ? payload[0].value.toFixed(2) : payload[0].value}</strong></p>
    </div>
  );
}

/* ─────────────────────────── System Health Bar ─────────────────────────── */
function HealthBar({ backendOk, aiOk, sensorOk, uptime }) {
  const pills = [
    { label: "AI MODEL",  ok: aiOk,     icon: "🤖" },
    { label: "BACKEND",   ok: backendOk, icon: "🔗" },
    { label: "SENSOR",    ok: sensorOk,  icon: "📡" },
    { label: "MONGODB",   ok: backendOk, icon: "🗄️" },
    { label: "ALERTS",    ok: true,      icon: "🔔" },
  ];
  return (
    <div className="gs-health-bar">
      <span className="gs-health-label">SYS STATUS</span>
      {pills.map(p => (
        <div key={p.label} className={`gs-health-pill ${p.ok ? "ok" : "err"}`}>
          <span className="gs-health-dot" />
          <span>{p.icon} {p.label}</span>
        </div>
      ))}
      <div className="gs-health-spacer" />
      <span className="gs-health-uptime">⏱ UPTIME {uptime}</span>
    </div>
  );
}

/* ─────────────────────────── Timeline Entry ─────────────────────────── */
function TimelineList({ entries }) {
  const listRef = useRef(null);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [entries.length]);

  return (
    <div className="gs-timeline-list" ref={listRef}>
      {entries.length === 0 && (
        <div style={{ color: "#475569", fontSize: "0.65rem", padding: "12px 0", textAlign: "center" }}>
          Waiting for sensor data…
        </div>
      )}
      {entries.map((e, i) => {
        const m = getRiskMeta(e.score);
        return (
          <div key={i} className="gs-tl-entry" style={{ borderLeftColor: m.color }}>
            <span className="gs-tl-icon">{getTlIcon(e.score)}</span>
            <div className="gs-tl-body">
              <span className="gs-tl-loc">{e.location.replace("Zone ", "Z").replace(" - ", " – ")}</span>
              <span className="gs-tl-time">{e.time}</span>
            </div>
            <span className="gs-tl-badge" style={{ color: m.color }}>{m.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/* ─────────────────────────── SVG Map View ─────────────────────────── */
const SVG_ZONE_POSITIONS = {
  "Zone A - Deep Shaft":   { x: 50, y: 52, label: "ZA" },
  "Zone B - Main Tunnel":  { x: 28, y: 38, label: "ZB" },
  "Zone C - North Entry":  { x: 68, y: 24, label: "ZC" },
  "Zone D - Lower Level":  { x: 62, y: 64, label: "ZD" }
};

function SvgMapView({ latestByZone, selectedZone, setSelectedZone }) {
  return (
    <div className="svg-map-root">
      <svg viewBox="0 0 100 100" className="svg-map-svg" preserveAspectRatio="xMidYMid meet">
        <defs>
          <radialGradient id="mapBg" cx="50%" cy="50%">
            <stop offset="0%"   stopColor="#0c1a2e" />
            <stop offset="100%" stopColor="#050a14" />
          </radialGradient>
          <pattern id="grid" x="0" y="0" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="rgba(0,229,255,0.07)" strokeWidth="0.3"/>
          </pattern>
        </defs>
        <rect width="100" height="100" fill="url(#mapBg)" />
        <rect width="100" height="100" fill="url(#grid)" />
        <ellipse cx="50" cy="50" rx="40" ry="35" fill="none" stroke="rgba(0,229,255,0.14)" strokeWidth="0.5" strokeDasharray="2 2"/>
        {[34, 28, 22, 16, 10, 5].map((r, i) => (
          <ellipse key={r} cx="50" cy="52" rx={r} ry={r * 0.78}
            fill="none" stroke={`rgba(0,229,255,${0.07 + i * 0.03})`} strokeWidth="0.4" />
        ))}
        <path d="M50,52 Q34,45 28,38" fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="0.8"/>
        <path d="M50,52 Q62,40 68,24" fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="0.8"/>
        <path d="M50,52 Q58,60 62,64" fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="0.8"/>

        {Object.entries(SVG_ZONE_POSITIONS).map(([name, pos]) => {
          const zd    = latestByZone[name] || {};
          const score = zd.riskScore || 0;
          const m     = getRiskMeta(score);
          return (
            <g key={name}>
              {score > 15 && (
                <ellipse cx={pos.x} cy={pos.y} rx={6 + score / 20} ry={(6 + score / 20) * 0.78}
                  fill={`${m.color}18`} stroke={`${m.color}45`} strokeWidth="0.4" />
              )}
              <circle
                cx={pos.x} cy={pos.y}
                r={name === selectedZone ? 3.8 : 2.8}
                fill={m.color}
                stroke={name === selectedZone ? "#ffffff" : m.color + "88"}
                strokeWidth={name === selectedZone ? 0.9 : 0.4}
                style={{ cursor: "pointer", filter: `drop-shadow(0 0 4px ${m.color})` }}
                onClick={() => setSelectedZone(name)}
              />
              <text x={pos.x + 4} y={pos.y - 3}
                fill={m.color} fontSize="3.5" fontFamily="'Orbitron', sans-serif" fontWeight="bold">
                {pos.label} {score > 0 ? score : ""}
              </text>
            </g>
          );
        })}
        <text x="92" y="8" fill="rgba(239,68,68,0.8)" fontSize="4" fontFamily="'Orbitron', sans-serif" fontWeight="bold">N</text>
        <line x1="93" y1="10" x2="93" y2="18" stroke="rgba(0,229,255,0.3)" strokeWidth="0.5"/>
        <polygon points="93,9 91.5,13 93,12 94.5,13" fill="rgba(239,68,68,0.8)"/>
      </svg>
      <div className="svg-map-legend">
        {Object.entries(SVG_ZONE_POSITIONS).map(([name, pos]) => {
          const zd    = latestByZone[name] || {};
          const score = zd.riskScore || 0;
          const m     = getRiskMeta(score);
          const isSel = name === selectedZone;
          return (
            <div key={name} onClick={() => setSelectedZone(name)}
              className={`svg-map-zone-row ${isSel ? "selected" : ""}`}
              style={{ borderLeftColor: m.color }}>
              <span style={{ color: m.color, fontWeight: 700 }}>{pos.label}</span>
              <span style={{ color: "#94a3b8", fontSize: 10 }}>{name.replace("Zone ", "")}</span>
              <span style={{ color: m.color, fontSize: 10 }}>{m.label} · {score}/100</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─────────────────────────── Dashboard ─────────────────────────── */
function Dashboard() {
  const [data, setData]                 = useState([]);
  const [selectedZone, setSelectedZone] = useState(locations[0]);
  const [isMuted, setIsMuted]           = useState(false);
  const [showGeoIntel, setShowGeoIntel] = useState(false);
  const [isFeedActive, setIsFeedActive] = useState(true);
  const [sysTime, setSysTime]           = useState("");
  const [viewMode, setViewMode]         = useState("3d");
  const [layerMode, setLayerMode]       = useState("satellite");
  const [sidebarOpen, setSidebarOpen]   = useState(false);
  const [backendOk, setBackendOk]       = useState(false);
  const [aiOk, setAiOk]                 = useState(false);
  const [sensorOk, setSensorOk]         = useState(false);
  const [uptime, setUptime]             = useState("00:00:00");
  const [timeline, setTimeline]         = useState([]);

  const audioRef    = useRef(new Audio("https://actions.google.com/sounds/v1/alarms/alarm_clock.ogg"));
  const startRef    = useRef(Date.now());
  const tlCapRef    = useRef(40); // max timeline entries

  /* ── Clock & Uptime ── */
  useEffect(() => {
    const tick = () => {
      const n = new Date();
      let h = n.getHours() % 12 || 12;
      const m  = String(n.getMinutes()).padStart(2, "0");
      const s  = String(n.getSeconds()).padStart(2, "0");
      const ap = n.getHours() >= 12 ? "pm" : "am";
      setSysTime(`${h}:${m}:${s} ${ap}`);

      const elapsed = Math.floor((Date.now() - startRef.current) / 1000);
      const uh = String(Math.floor(elapsed / 3600)).padStart(2, "0");
      const um = String(Math.floor((elapsed % 3600) / 60)).padStart(2, "0");
      const us = String(elapsed % 60).padStart(2, "0");
      setUptime(`${uh}:${um}:${us}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  /* ── Data fetch ── */
  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [sensor, status] = await Promise.all([
          axios.get("http://localhost:5000/api/sensor"),
          axios.get("http://localhost:5000/api/status")
        ]);
        if (Array.isArray(sensor.data)) {
          setData(sensor.data);
          setSensorOk(sensor.data.length > 0);
          // Update timeline with new entries
          setTimeline(prev => {
            const newEntries = sensor.data.slice(0, 6).map(d => ({
              time:     d.createdAt ? new Date(d.createdAt).toLocaleTimeString() : "--",
              location: d.location,
              score:    d.riskScore || 0,
            }));
            const merged = [...newEntries, ...prev].slice(0, tlCapRef.current);
            return merged;
          });
        }
        setIsFeedActive(status.data.active);
        setBackendOk(true);
      } catch {
        setBackendOk(false);
        setSensorOk(false);
      }

      // Health check AI model
      try {
        await axios.get("http://localhost:8000/", { timeout: 2000 });
        setAiOk(true);
      } catch { setAiOk(false); }
    };
    fetchAll();
    const id = setInterval(fetchAll, 4000);
    return () => clearInterval(id);
  }, []);

  /* ── Toggle feed ── */
  const toggleFeedRef = useRef(false);
  const toggleFeed = async () => {
    if (toggleFeedRef.current) return;
    toggleFeedRef.current = true;
    const next = !isFeedActive;
    setIsFeedActive(next);
    try { await axios.post("http://localhost:5000/api/status", { active: next }); }
    catch { setIsFeedActive(!next); }
    finally { toggleFeedRef.current = false; }
  };

  /* ── Derived ── */
  const latestByZone = locations.reduce((acc, loc) => {
    const found = data.find(d => d.location === loc);
    if (found) acc[loc] = found;
    return acc;
  }, {});

  const selectedData   = data.filter(d => d.location === selectedZone);
  const latestSelected = selectedData[0] || null;
  const score          = latestSelected?.riskScore || 0;
  const meta           = getRiskMeta(score);

  const maxScore   = Math.max(...Object.values(latestByZone).map(z => z.riskScore || 0), 0);
  const globalMeta = getRiskMeta(maxScore);
  const globalText = maxScore >= 76 ? "CRITICAL HAZARD" : maxScore >= 51 ? "REGIONAL WARNING" : maxScore >= 26 ? "ELEVATED RISK" : "ALL SYSTEMS NOMINAL";

  const activeAlarm = Object.values(latestByZone).find(z => z.riskScore >= 76);

  // Alarm
  useEffect(() => {
    if (activeAlarm && !isMuted) {
      audioRef.current.loop = true;
      audioRef.current.play().catch(() => {});
    } else {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [activeAlarm, isMuted]);

  const getHistory = (metric) =>
    [...selectedData].reverse().slice(-15).map(d => d[metric] || 0);

  const health   = latestSelected ? Math.max(0, 100 - score) : 0;

  // Recent alerts for footer ticker
  const recentAlerts = data.slice(0, 8).map(d => ({
    time:     d.createdAt ? new Date(d.createdAt).toLocaleTimeString() : "--",
    location: d.location.replace("Zone ", "Z").replace(" - ", " "),
    score:    d.riskScore,
    ...getRiskMeta(d.riskScore)
  }));

  const criticalCount = Object.values(latestByZone).filter(z => z.riskScore >= 76).length;

  /* ─────────── RENDER ─────────── */
  if (showGeoIntel) {
    return <GeoIntelCenter onBack={() => setShowGeoIntel(false)} />;
  }

  return (
    <div className="gs-root">
      <ParticleCanvas />

      {/* ===== HEADER ===== */}
      <header className="gs-header">
        <div className="gs-logo">
          <svg className="gs-logo-shield" viewBox="0 0 40 46" fill="none">
            <path d="M20 2L4 9v14c0 10 7 19 16 21 9-2 16-11 16-21V9L20 2z" fill="url(#shieldGrad)" stroke="#00e5ff" strokeWidth="1.5"/>
            <defs>
              <linearGradient id="shieldGrad" x1="20" y1="2" x2="20" y2="44" gradientUnits="userSpaceOnUse">
                <stop stopColor="#0ea5e9"/>
                <stop offset="1" stopColor="#0b1f3a"/>
              </linearGradient>
            </defs>
            <text x="50%" y="58%" dominantBaseline="middle" textAnchor="middle" fill="#00e5ff" fontSize="14" fontWeight="900" fontFamily="monospace">⛰</text>
          </svg>
          <div>
            <h1 className="gs-brand-title">GEOSHIELD</h1>
            <p className="gs-brand-sub">ROCKFALL AI COMMAND CENTER</p>
          </div>
        </div>

        <div className="gs-status-pill" style={{ borderColor: globalMeta.color + "55" }}>
          <span className="gs-status-dot" style={{ background: globalMeta.color, boxShadow: `0 0 12px ${globalMeta.color}` }} />
          <span className="gs-status-text" style={{ color: globalMeta.color }}>{globalText}</span>
        </div>

        <div className="gs-header-right">
          <div className="gs-clock">
            <span className="gs-clock-icon">📡</span>
            <span className="gs-clock-text">{sysTime}</span>
          </div>

          {/* 🛰️ Geospatial Intelligence Center button */}
          <button
            id="btn-geo-intel"
            onClick={() => setShowGeoIntel(true)}
            className="gs-hdr-btn"
            style={{
              background: "linear-gradient(135deg, rgba(139,92,246,0.15), rgba(0,229,255,0.1))",
              border: "1px solid rgba(139,92,246,0.4)",
              color: "#a78bfa",
              boxShadow: "0 0 14px rgba(139,92,246,0.2)",
              fontFamily: "'Orbitron', sans-serif",
              fontSize: "0.62rem",
              letterSpacing: "0.8px",
            }}
          >
            <span>🛰️</span>
            <span>GEO INTEL</span>
          </button>

          {/* Alarm toggle */}
          <div style={{ position: "relative" }}>
            <button id="alarm-toggle-btn"
              onClick={() => setIsMuted(m => !m)}
              className={`gs-hdr-btn ${isMuted ? "btn-muted" : "btn-alarm"}`}>
              <span>{isMuted ? "🔕" : "🔔"}</span>
              <span>{isMuted ? "ALARM OFF" : "ALARM ON"}</span>
            </button>
            {criticalCount > 0 && !isMuted && (
              <div className="gs-alert-badge">{criticalCount}</div>
            )}
          </div>

          {/* Feed toggle */}
          <button id="feed-toggle-btn" onClick={toggleFeed}
            className={`gs-hdr-btn ${isFeedActive ? "btn-stop" : "btn-start"}`}>
            <span>{isFeedActive ? "⏹" : "▶"}</span>
            <span>{isFeedActive ? "STOP FEED" : "START FEED"}</span>
          </button>

          {/* Hamburger (mobile) */}
          <button className="gs-hamburger" onClick={() => setSidebarOpen(s => !s)} id="hamburger-btn">
            <span /><span /><span />
          </button>
        </div>
      </header>

      {/* ===== SYSTEM HEALTH BAR ===== */}
      <HealthBar backendOk={backendOk} aiOk={aiOk} sensorOk={sensorOk} uptime={uptime} />

      {/* Mobile sidebar overlay */}
      <div className={`gs-sidebar-overlay ${sidebarOpen ? "show" : ""}`} onClick={() => setSidebarOpen(false)} />

      {/* ===== BODY GRID ===== */}
      <div className="gs-body">

        {/* ===== LEFT SIDEBAR ===== */}
        <aside className={`gs-sidebar ${sidebarOpen ? "open" : ""}`}>
          <div className="gs-sidebar-header">
            <span className="gs-sidebar-icon">🏔️</span>
            <span className="gs-section-title">SECTOR STATUS</span>
          </div>

          {/* Zone cards */}
          <div className="gs-zone-list">
            {locations.map(loc => {
              const zd    = latestByZone[loc] || {};
              const sc    = zd.riskScore || 0;
              const m     = getRiskMeta(sc);
              const isSel = loc === selectedZone;
              const short = loc.replace("Zone ", "Z").replace(" - ", " – ");
              return (
                <div key={loc}
                  id={`zone-${loc.replace(/\W+/g, "-").toLowerCase()}`}
                  className={`gs-zone-card ${isSel ? "selected" : ""}`}
                  style={{ "--zone-color": m.color }}
                  onClick={() => { setSelectedZone(loc); setSidebarOpen(false); }}>
                  <div className="gz-row1">
                    <span className={`gz-dot ${m.dotClass}`} />
                    <span className="gz-name">{short}</span>
                    <span className="gz-status-badge" style={{ color: m.color }}>{m.label}</span>
                  </div>
                  <div className="gz-row2">
                    <span className="gz-score" style={{ color: m.color }}>
                      {sc}<small>/100</small>
                    </span>
                    <div className="gz-bar-wrap">
                      <div className="gz-bar-track">
                        <div className="gz-bar-fill" style={{ width: `${sc}%`, background: m.color }} />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Gauge */}
          <div className="gs-gauge-card">
            <p className="gs-section-title" style={{ marginBottom: 10 }}>
              {selectedZone.replace("Zone ", "Z").replace(" - ", " · ").toUpperCase()} OVERVIEW
            </p>
            <div className="gs-gauge-wrap">
              <svg viewBox="0 0 120 70" className="gs-arc-svg">
                <defs>
                  <linearGradient id="arcTrack" x1="0" y1="0" x2="1" y2="0">
                    <stop stopColor={meta.color + "33"} />
                    <stop offset="1" stopColor={meta.color + "11"} />
                  </linearGradient>
                </defs>
                <path d="M10 65 A50 50 0 0 1 110 65" fill="none" stroke="#1e293b" strokeWidth="12" strokeLinecap="round" />
                <path d="M10 65 A50 50 0 0 1 110 65" fill="none" stroke={meta.color} strokeWidth="12" strokeLinecap="round"
                  strokeDasharray={`${(score / 100) * 157} 157`}
                  style={{
                    transition: "stroke-dasharray 0.7s cubic-bezier(0.4,0,0.2,1), stroke 0.3s",
                    filter: `drop-shadow(0 0 6px ${meta.color}88)`
                  }}
                />
              </svg>
              <div className="gs-gauge-center">
                <span className="gs-gauge-num" style={{ color: meta.color, textShadow: `0 0 20px ${meta.color}88` }}>
                  {score}
                </span>
                <span className="gs-gauge-lbl">RISK SCORE<br />/100</span>
              </div>
            </div>
            <div className="gs-gauge-footer">
              <div><span className="gf-lbl">HEALTH</span><span className="gf-val" style={{ color: "#10b981" }}>{health}%</span></div>
              <div><span className="gf-lbl">RISK</span><span className="gf-val" style={{ color: meta.color }}>{meta.label}</span></div>
            </div>
            <div className="gs-trend-row">
              <span style={{ color: "#64748b", fontSize: 11 }}>Trend:</span>
              <span style={{ color: latestSelected?.trendAlert ? "#ef4444" : "#10b981", fontWeight: 700, fontSize: 12 }}>
                {latestSelected?.trendAlert ? "🔺 ELEVATING" : "🟢 STABLE"}
              </span>
            </div>
          </div>

          {/* Timeline */}
          <div className="gs-timeline-card">
            <div className="gs-timeline-header">
              <p className="gs-section-title">EVENT TIMELINE</p>
              <span className="gs-tl-live">● LIVE</span>
            </div>
            <TimelineList entries={timeline} />
          </div>
        </aside>

        {/* ===== CENTER ===== */}
        <main className="gs-center">
          {/* Critical Banner */}
          {activeAlarm && (
            <div className="gs-alarm-banner">
              <span className="gs-alarm-icon">⚠️</span>
              <div>
                <h2>CRITICAL EVACUATION ORDER</h2>
                <p>IMMEDIATE ROCKFALL PROBABILITY IN {activeAlarm.location?.toUpperCase()} — RISK SCORE {activeAlarm.riskScore}/100</p>
              </div>
              <span className="gs-alarm-icon">⚠️</span>
            </div>
          )}

          {/* View switcher */}
          <div className="gs-view-header">
            <div className="gs-view-tabs">
              <button id="btn-3d-view"    className={`gs-tab ${viewMode === "3d"    ? "active" : ""}`} onClick={() => setViewMode("3d")}>📹 3D VIEW</button>
              <button id="btn-map-view"   className={`gs-tab ${viewMode === "map"   ? "active" : ""}`} onClick={() => setViewMode("map")}>🗺️ MAP</button>
              <button id="btn-split-view" className={`gs-tab ${viewMode === "split" ? "active" : ""}`} onClick={() => setViewMode("split")}>🔲 SPLIT</button>
            </div>
            {viewMode !== "map" && (
              <div className="gs-layer-tabs">
                <button id="btn-layer-sat"       className={`gs-layer-btn ${layerMode === "satellite" ? "active" : ""}`} onClick={() => setLayerMode("satellite")}>📡 SATELLITE</button>
                <button id="btn-layer-dem"       className={`gs-layer-btn ${layerMode === "dem"       ? "active" : ""}`} onClick={() => setLayerMode("dem")}>⛰️ DEM</button>
                <button id="btn-layer-slope"     className={`gs-layer-btn ${layerMode === "slope"     ? "active" : ""}`} onClick={() => setLayerMode("slope")}>📐 SLOPE</button>
                <button id="btn-layer-wireframe" className={`gs-layer-btn ${layerMode === "wireframe" ? "active" : ""}`} onClick={() => setLayerMode("wireframe")}>🕸️ MESH</button>
              </div>
            )}
          </div>

          {/* Map / View area */}
          <div className="gs-map-box">
            {viewMode === "3d" && (
              <MineCanvas latestByZone={latestByZone} selectedLocation={selectedZone} setSelectedLocation={setSelectedZone} layerMode={layerMode} />
            )}
            {viewMode === "map" && (
              <SvgMapView latestByZone={latestByZone} selectedZone={selectedZone} setSelectedZone={setSelectedZone} />
            )}
            {viewMode === "split" && (
              <div className="gs-split-grid">
                <MineCanvas latestByZone={latestByZone} selectedLocation={selectedZone} setSelectedLocation={setSelectedZone} layerMode={layerMode} />
                <SvgMapView latestByZone={latestByZone} selectedZone={selectedZone} setSelectedZone={setSelectedZone} />
              </div>
            )}

            {/* Risk legend */}
            <div className="gs-legend">
              <p className="gsl-title">RISK LEVEL</p>
              {[
                { color: "#ef4444", label: "CRITICAL ≥76" },
                { color: "#f97316", label: "HIGH 51–75" },
                { color: "#eab308", label: "MODERATE 26–50" },
                { color: "#10b981", label: "SAFE 0–25" }
              ].map(r => (
                <div key={r.label} className="gsl-row">
                  <span className="gsl-dot" style={{ background: r.color }} />
                  <span>{r.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom Stats Row */}
          <div className="gs-stats-row">
            {[
              { label: "VIBRATION",   value: latestSelected?.vibration   || 0, unit: "mm/s", color: "#00e5ff", max: 2,  data: getHistory("vibration"),   icon: "〰️" },
              { label: "SLOPE ANGLE", value: latestSelected?.slopeAngle  || 0, unit: "°",    color: "#f59e0b", max: 60, data: getHistory("slopeAngle"),  icon: "📐" },
              { label: "RAINFALL",    value: latestSelected?.rainfall    || 0, unit: "mm",   color: "#3b82f6", max: 20, data: getHistory("rainfall"),    icon: "🌧️" },
              { label: "TEMPERATURE", value: latestSelected?.temperature || 0, unit: "°C",   color: "#ef4444", max: 45, data: getHistory("temperature"), icon: "🌡️" },
              { label: "HUMIDITY",    value: 68,                               unit: "%",    color: "#14b8a6", max: 100,data: [64,65,67,66,68,67,69,68,68,68,68,68], icon: "💧" },
            ].map(m => (
              <div key={m.label} className="gs-stat-card" style={{ "--card-accent": m.color }}>
                <div className="gsc-header">
                  <span className="gsc-icon">{m.icon}</span>
                  <span className="gsc-label">{m.label}</span>
                </div>
                <div className="gsc-body">
                  <div>
                    <span className="gsc-value" style={{ color: m.color }}>
                      {typeof m.value === "number" ? m.value.toFixed(m.unit === "mm/s" ? 2 : 0) : m.value}
                    </span>
                    <div style={{ fontSize: "0.6rem", color: "#64748b", marginTop: 2 }}>{m.unit}</div>
                  </div>
                  <ProgressRing value={m.value} max={m.max} color={m.color} />
                </div>
              </div>
            ))}
          </div>
        </main>

        {/* ===== RIGHT PANEL ===== */}
        <aside className="gs-right">
          <div className="gs-right-title">
            <p className="gs-section-title">
              TELEMETRY · {selectedZone.replace("Zone ", "Z").replace(" - ", "")}
            </p>
            <span style={{ fontSize: "0.6rem", color: "#10b981", fontWeight: 700 }}>● LIVE</span>
          </div>

          {/* Charts */}
          {[
            { label: "VIBRATION SIGNATURE",        dataKey: "vibration",   color: "#00e5ff", gradId: "gv" },
            { label: "SLOPE DEVIATION",             dataKey: "slopeAngle",  color: "#f59e0b", gradId: "gs" },
            { label: "ENVIRONMENTAL STRESS (RAIN)", dataKey: "rainfall",    color: "#3b82f6", gradId: "gr" },
            { label: "TEMPERATURE TREND",           dataKey: "temperature", color: "#ef4444", gradId: "gt" },
          ].map(ch => {
            const latest = selectedData[0]?.[ch.dataKey];
            return (
              <div key={ch.label} className="gs-chart-block">
                <div className="gcb-header">
                  <span className="gcb-label">{ch.label}</span>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {latest !== undefined && (
                      <span className="gcb-val" style={{ color: ch.color }}>
                        {typeof latest === "number" ? latest.toFixed(1) : latest}
                      </span>
                    )}
                    <span className="gcb-live">● LIVE</span>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={72}>
                  <AreaChart data={[...selectedData].reverse().slice(-15)} margin={{ top: 4, right: 0, left: -28, bottom: 0 }}>
                    <defs>
                      <linearGradient id={ch.gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor={ch.color} stopOpacity={0.45} />
                        <stop offset="95%" stopColor={ch.color} stopOpacity={0}    />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="createdAt" hide />
                    <YAxis stroke="#1e293b" tick={{ fill: "#475569", fontSize: 9 }} />
                    <RechartsTooltip content={<CustomTooltip />} />
                    <Area
                      type="monotone"
                      dataKey={ch.dataKey}
                      name={ch.label}
                      stroke={ch.color}
                      strokeWidth={1.8}
                      fill={`url(#${ch.gradId})`}
                      isAnimationActive={false}
                      dot={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            );
          })}

          {/* Quick metrics */}
          <div className="gs-quick-card">
            <div className="gq-stat">
              <span className="gq-lbl">ZONE HEALTH</span>
              <span className="gq-val" style={{ color: "#10b981" }}>{health}%</span>
            </div>
            <div className="gq-stat">
              <span className="gq-lbl">AI CONFIDENCE</span>
              <span className="gq-val" style={{ color: "#00e5ff" }}>92%</span>
            </div>
            <div className="gq-stat">
              <span className="gq-lbl">ACTIVE ALERTS</span>
              <span className="gq-val" style={{ color: criticalCount > 0 ? "#ef4444" : "#10b981" }}>{criticalCount}</span>
            </div>
            <div className="gq-stat">
              <span className="gq-lbl">DATA POINTS</span>
              <span className="gq-val" style={{ color: "#94a3b8" }}>{data.length}</span>
            </div>
          </div>

          {/* AI Prediction */}
          <div className="gs-ai-card">
            <p className="gs-section-title" style={{ marginBottom: 10 }}>🤖 AI PREDICTION</p>
            <div className="gs-ai-stats">
              <div className="gs-ai-stat">
                <span className="gai-lbl">Rockfall Probability</span>
                <span className="gai-val" style={{ color: meta.color }}>{score}%</span>
                <div className="gai-bar-track">
                  <div className="gai-bar-fill" style={{
                    width: `${score}%`,
                    background: `linear-gradient(90deg, ${meta.color}88, ${meta.color})`
                  }} />
                </div>
                <span className="gai-sub" style={{ color: meta.color }}>{meta.label}</span>
              </div>
              <div className="gs-ai-stat">
                <span className="gai-lbl">Model Confidence</span>
                <span className="gai-val" style={{ color: "#10b981" }}>92%</span>
                <div className="gai-bar-track">
                  <div className="gai-bar-fill" style={{
                    width: "92%",
                    background: "linear-gradient(90deg, #10b98188, #10b981)"
                  }} />
                </div>
                <span className="gai-sub" style={{ color: "#10b981" }}>High Accuracy</span>
              </div>
            </div>
            <div id="btn-view-all" className="gai-view-all">FULL REPORT →</div>
          </div>
        </aside>
      </div>

      {/* ===== FOOTER TICKER ===== */}
      <footer className="gs-footer">
        <div className="gs-footer-label">ALERTS</div>
        <div className="gs-ticker-wrap">
          <div className="gs-ticker-track">
            {[...recentAlerts, ...recentAlerts].map((a, i) => (
              <span key={i} className="gs-ticker-item" style={{ color: a.color }}>
                <span className="gti-dot" style={{ background: a.color }} />
                {a.time} — <strong>{a.location}</strong>: Risk {a.label} ({a.score}/100)
              </span>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return <ErrorBoundary><Dashboard /></ErrorBoundary>;
}