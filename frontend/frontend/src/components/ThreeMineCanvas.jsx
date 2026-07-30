import React, { useRef, useEffect, useState, useCallback } from "react";

// Zone marker positions (percentage on mine image)
const ZONE_POSITIONS = {
  "Zone A - Deep Shaft":   { x: 50, y: 62 },
  "Zone B - Main Tunnel":  { x: 37, y: 41 },
  "Zone C - North Entry":  { x: 63, y: 30 },
  "Zone D - Lower Level":  { x: 56, y: 51 }
};

// Heatmap zone ellipses
const HEATMAP_ZONES = {
  "Zone A - Deep Shaft":   { cx: 50, cy: 62, rx: 9,  ry: 7  },
  "Zone B - Main Tunnel":  { cx: 37, cy: 41, rx: 11, ry: 8  },
  "Zone C - North Entry":  { cx: 63, cy: 30, rx: 12, ry: 9  },
  "Zone D - Lower Level":  { cx: 56, cy: 51, rx: 10, ry: 8  }
};

const PIT_CENTER = { x: 50, y: 57 };
const PIT_RINGS  = [4, 8, 13, 19, 25, 32, 39, 47];

// getRiskColor is a stable module-level export
export function getRiskColor(score) {
  if (score >= 76) return { hex: "#ef4444", label: "HIGH RISK", badge: "critical" };
  if (score >= 51) return { hex: "#f97316", label: "DANGER",    badge: "danger"   };
  if (score >= 26) return { hex: "#eab308", label: "MODERATE",  badge: "warning"  };
  return                  { hex: "#10b981", label: "SAFE",      badge: "safe"     };
}

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1,3), 16);
  const g = parseInt(hex.slice(3,5), 16);
  const b = parseInt(hex.slice(5,7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export default function MineCanvas({
  latestByZone     = {},
  selectedLocation = "",
  setSelectedLocation,
  layerMode        = "satellite"
}) {
  const containerRef = useRef(null);
  const canvasRef    = useRef(null);
  const animRef      = useRef(null);
  const timeRef      = useRef(0);

  const [hoveredZone, setHoveredZone]   = useState(null);
  const [tooltipPos, setTooltipPos]     = useState({ x: 0, y: 0 });

  /* ── Canvas sizing ── */
  useEffect(() => {
    const resize = () => {
      const c = canvasRef.current, ct = containerRef.current;
      if (!c || !ct) return;
      c.width  = ct.clientWidth;
      c.height = ct.clientHeight;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  /* ── Main draw loop ── */
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ct     = containerRef.current;
    if (!canvas || !ct) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    timeRef.current  += 0.018;
    const t  = timeRef.current;

    const cx0 = (PIT_CENTER.x / 100) * W;
    const cy0 = (PIT_CENTER.y / 100) * H;

    /* ─────────── DEM Layer ─────────── */
    if (layerMode === "dem") {
      const maxR = (PIT_RINGS[PIT_RINGS.length - 1] / 100) * W * 1.2;
      const outerGrad = ctx.createRadialGradient(cx0, cy0, maxR * 0.9, cx0, cy0, Math.max(W, H));
      outerGrad.addColorStop(0, "rgba(76,0,130,0.9)");
      outerGrad.addColorStop(1, "rgba(30,0,60,0.95)");
      ctx.fillStyle = outerGrad;
      ctx.fillRect(0, 0, W, H);

      const demColors = ["#1a0a4a","#1f2a8f","#1a65c8","#0fa3b1","#22c55e","#84cc16","#facc15","#f97316","#ef4444"];
      for (let i = PIT_RINGS.length - 1; i >= 0; i--) {
        const r   = (PIT_RINGS[i] / 100) * W;
        const grad = ctx.createRadialGradient(cx0, cy0, 0, cx0, cy0, r);
        const col      = demColors[i + 1] || demColors[i];
        const colInner = demColors[Math.max(i - 1, 0)];
        grad.addColorStop(0,   hexToRgba(colInner, 1));
        grad.addColorStop(0.6, hexToRgba(col, 0.95));
        grad.addColorStop(1,   hexToRgba(col, 1));
        ctx.beginPath();
        ctx.ellipse(cx0, cy0, r, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
      }
      const floorR = (PIT_RINGS[0] / 100) * W;
      ctx.beginPath();
      ctx.ellipse(cx0, cy0, floorR, floorR * 0.65, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#05020d";
      ctx.fill();
      PIT_RINGS.forEach((rPct, i) => {
        const r = (rPct / 100) * W;
        ctx.beginPath();
        ctx.ellipse(cx0, cy0, r, r * 0.72, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${i % 2 === 0 ? 0.45 : 0.2})`;
        ctx.lineWidth   = i % 2 === 0 ? 1.5 : 0.8;
        ctx.stroke();
      });
      drawElevationBar(ctx, W, H);
    }

    /* ─────────── Slope Layer ─────────── */
    else if (layerMode === "slope") {
      ctx.fillStyle = "rgba(5,8,18,0.97)";
      ctx.fillRect(0, 0, W, H);
      for (let i = PIT_RINGS.length - 1; i >= 0; i--) {
        const rOuter = i < PIT_RINGS.length - 1
          ? (PIT_RINGS[i + 1] / 100) * W
          : (PIT_RINGS[i] / 100) * W * 1.5;
        const rInner    = (PIT_RINGS[i] / 100) * W;
        const slopeNorm = 1 - (i / PIT_RINGS.length);
        const slopeCol  = slopeLerp(slopeNorm);
        const grad      = ctx.createRadialGradient(cx0, cy0, rInner, cx0, cy0, rOuter);
        grad.addColorStop(0,   hexToRgba(slopeCol.light, 0.0));
        grad.addColorStop(0.3, hexToRgba(slopeCol.mid, 0.75));
        grad.addColorStop(0.6, hexToRgba(slopeCol.dark, 0.85));
        grad.addColorStop(1,   hexToRgba(slopeCol.dark, 0.15));
        ctx.beginPath();
        ctx.ellipse(cx0, cy0, rOuter, rOuter * 0.72, 0, 0, Math.PI * 2);
        ctx.ellipse(cx0, cy0, rInner, rInner * 0.65, 0, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill("evenodd");
      }
      const floorR2   = (PIT_RINGS[0] / 100) * W;
      const floorGrad = ctx.createRadialGradient(cx0, cy0, 0, cx0, cy0, floorR2);
      floorGrad.addColorStop(0,   "rgba(16,185,129,0.9)");
      floorGrad.addColorStop(0.7, "rgba(16,185,129,0.5)");
      floorGrad.addColorStop(1,   "rgba(16,185,129,0)");
      ctx.beginPath();
      ctx.ellipse(cx0, cy0, floorR2, floorR2 * 0.65, 0, 0, Math.PI * 2);
      ctx.fillStyle = floorGrad;
      ctx.fill();
      drawSlopeLegend(ctx, W, H);
    }

    /* ─────────── Wireframe Layer ─────────── */
    else if (layerMode === "wireframe") {
      ctx.fillStyle = "rgba(4,8,16,0.98)";
      ctx.fillRect(0, 0, W, H);
      PIT_RINGS.forEach((rPct, i) => {
        const r     = (rPct / 100) * W;
        const pulse = 1 + Math.sin(t * 2 + i * 0.5) * 0.015;
        ctx.beginPath();
        ctx.ellipse(cx0, cy0, r * pulse, r * 0.70 * pulse, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(0,229,255,${0.2 + (i / PIT_RINGS.length) * 0.5})`;
        ctx.lineWidth   = i % 3 === 0 ? 1.5 : 0.7;
        ctx.stroke();
        if (i === PIT_RINGS.length - 1) {
          for (let angle = 0; angle < 360; angle += 30) {
            const rad = (angle * Math.PI) / 180;
            const x1 = cx0 + Math.cos(rad) * (PIT_RINGS[0] / 100) * W;
            const y1 = cy0 + Math.sin(rad) * (PIT_RINGS[0] / 100) * H * 0.68;
            const x2 = cx0 + Math.cos(rad) * r * 1.1;
            const y2 = cy0 + Math.sin(rad) * r * 0.68 * 1.1;
            ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
            ctx.strokeStyle = "rgba(0,229,255,0.12)"; ctx.lineWidth = 0.6; ctx.stroke();
          }
        }
      });
      const outerR   = (PIT_RINGS[PIT_RINGS.length - 1] / 100) * W * 1.8;
      const pulseOut = 1 + Math.sin(t) * 0.01;
      for (let r = outerR; r > 0; r -= outerR / 12) {
        ctx.beginPath();
        ctx.ellipse(cx0, cy0, r * pulseOut, r * 0.55 * pulseOut, 0, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(0,229,255,0.04)"; ctx.lineWidth = 0.5; ctx.stroke();
      }
      const centerR = (PIT_RINGS[0] / 100) * W * 0.3;
      const glow    = ctx.createRadialGradient(cx0, cy0, 0, cx0, cy0, centerR * 2);
      glow.addColorStop(0,   "rgba(0,229,255,0.6)");
      glow.addColorStop(0.5, "rgba(0,229,255,0.12)");
      glow.addColorStop(1,   "rgba(0,229,255,0)");
      ctx.beginPath();
      ctx.ellipse(cx0, cy0, centerR * 2, centerR * 2 * 0.65, 0, 0, Math.PI * 2);
      ctx.fillStyle = glow; ctx.fill();
      ctx.font = "bold 9px 'Orbitron', sans-serif";
      ctx.fillStyle = "rgba(0,229,255,0.45)";
      ctx.textAlign = "center";
      ctx.fillText("TERRAIN MESH ANALYSIS", W / 2, 22);
    }

    /* ─────────── Satellite / Heatmap (default) ─────────── */
    else {
      Object.entries(HEATMAP_ZONES).forEach(([zoneName, zone]) => {
        const zd    = latestByZone[zoneName] || {};
        const score = zd.riskScore || 0;
        if (score < 5) return;
        const color = getRiskColor(score);
        const pcx   = (zone.cx / 100) * W;
        const pcy   = (zone.cy / 100) * H;
        const rx    = (zone.rx / 100) * W;
        const ry    = (zone.ry / 100) * H;
        const pulse = 1 + Math.sin(t * 3) * 0.07 * (score / 100);
        const grad  = ctx.createRadialGradient(pcx, pcy, 0, pcx, pcy, rx * pulse * 1.8);
        grad.addColorStop(0,    hexToRgba(color.hex, 0.62));
        grad.addColorStop(0.35, hexToRgba(color.hex, 0.32));
        grad.addColorStop(0.75, hexToRgba(color.hex, 0.10));
        grad.addColorStop(1,    hexToRgba(color.hex, 0));
        ctx.save();
        ctx.scale(1, ry / rx);
        const sy = rx / ry;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(pcx, pcy * sy, rx * pulse * 1.8, rx * pulse * 1.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    /* ─────────── Heatmap overlay on non-satellite modes ─────────── */
    if (layerMode !== "satellite") {
      Object.entries(HEATMAP_ZONES).forEach(([zoneName, zone]) => {
        const zd    = latestByZone[zoneName] || {};
        const score = zd.riskScore || 0;
        if (score < 26) return;
        const color = getRiskColor(score);
        const pcx   = (zone.cx / 100) * W;
        const pcy   = (zone.cy / 100) * H;
        const rx    = (zone.rx / 100) * W * 0.8;
        const ry    = (zone.ry / 100) * H * 0.8;
        const pulse = 1 + Math.sin(t * 4) * 0.1;
        ctx.save();
        ctx.scale(1, ry / rx);
        const sy = rx / ry;
        const g2  = ctx.createRadialGradient(pcx, pcy * sy, 0, pcx, pcy * sy, rx * pulse);
        g2.addColorStop(0,   hexToRgba(color.hex, 0.75));
        g2.addColorStop(0.5, hexToRgba(color.hex, 0.30));
        g2.addColorStop(1,   hexToRgba(color.hex, 0));
        ctx.fillStyle = g2;
        ctx.beginPath();
        ctx.ellipse(pcx, pcy * sy, rx * pulse, rx * pulse, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    animRef.current = requestAnimationFrame(draw);
  }, [latestByZone, layerMode]);

  useEffect(() => {
    if (animRef.current) cancelAnimationFrame(animRef.current);
    animRef.current = requestAnimationFrame(draw);
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current); };
  }, [draw]);

  /* ── Mouse hover for tooltip ── */
  const handleMouseMove = useCallback((e) => {
    const ct = containerRef.current;
    if (!ct) return;
    const rect = ct.getBoundingClientRect();
    const mx   = ((e.clientX - rect.left) / rect.width)  * 100;
    const my   = ((e.clientY - rect.top)  / rect.height) * 100;

    let found = null;
    for (const [name, pos] of Object.entries(ZONE_POSITIONS)) {
      const dx = mx - pos.x, dy = my - pos.y;
      if (Math.sqrt(dx * dx + dy * dy) < 7) { found = name; break; }
    }
    setHoveredZone(found);
    if (found) setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, []);

  const handleMouseLeave = () => setHoveredZone(null);

  /* ── Tooltip data ── */
  const hovData = hoveredZone ? latestByZone[hoveredZone] : null;
  const hovColor = hovData ? getRiskColor(hovData.riskScore || 0) : null;

  return (
    <div ref={containerRef} className="mine-canvas-root"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}>

      {/* Satellite photo */}
      <img src="/mine_bg.png" className="mine-bg-img" alt="mine aerial view" draggable={false}
        style={{ opacity: layerMode === "satellite" ? 1 : 0 }} />

      {layerMode === "satellite" && <div className="mine-dark-overlay" />}

      {/* Main canvas */}
      <canvas ref={canvasRef} className="heatmap-canvas"
        style={{ mixBlendMode: layerMode === "satellite" ? "screen" : "normal" }} />

      {/* ─── Floating Zone Markers ─── */}
      {Object.entries(ZONE_POSITIONS).map(([zoneName, pos]) => {
        const zd     = latestByZone[zoneName] || {};
        const score  = zd.riskScore || 0;
        const color  = getRiskColor(score);
        const isSel  = selectedLocation === zoneName;
        const short  = zoneName.replace("Zone ", "Z").replace(" - ", "·");
        const isCrit = score >= 76;
        const isHigh = score >= 51;

        return (
          <div key={zoneName}
            className={`mine-marker ${color.badge} ${isSel ? "selected" : ""}`}
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            onClick={() => setSelectedLocation(zoneName)}>

            {/* Pulse rings for high/critical zones */}
            {(isCrit || isHigh) && (
              <>
                <div className="mine-pulse-ring" style={{
                  width:  isCrit ? 40 : 28,
                  height: isCrit ? 40 : 28,
                  top:    isCrit ? -20 : -14,
                  left:   isCrit ? -20 : -14,
                  borderColor: color.hex,
                  animationDelay: "0s",
                  animationDuration: isCrit ? "1.5s" : "2s"
                }} />
                <div className="mine-pulse-ring" style={{
                  width:  isCrit ? 40 : 28,
                  height: isCrit ? 40 : 28,
                  top:    isCrit ? -20 : -14,
                  left:   isCrit ? -20 : -14,
                  borderColor: color.hex,
                  animationDelay: "0.6s",
                  animationDuration: isCrit ? "1.5s" : "2s"
                }} />
              </>
            )}

            <div className="mine-marker-bubble"
              style={{ borderColor: color.hex, boxShadow: `0 0 20px ${color.hex}66` }}>
              <span className="mine-marker-score" style={{ color: color.hex }}>{score}</span>
              {score >= 26 && <span className="mine-marker-sublabel">{short}</span>}
            </div>
            <div className="mine-marker-stem" style={{ background: color.hex }} />
            <div className="mine-marker-dot" style={{
              background: color.hex,
              boxShadow: `0 0 ${isCrit ? 14 : 8}px ${color.hex}`,
              width: isSel ? 10 : 8,
              height: isSel ? 10 : 8,
            }} />
          </div>
        );
      })}

      {/* ─── Floating Zone Tooltip ─── */}
      {hoveredZone && hovData && (
        <div className="mine-zone-tooltip" style={{
          left: Math.min(tooltipPos.x + 12, 9999),
          top:  tooltipPos.y - 70,
        }}>
          <div className="mzt-title" style={{ color: hovColor?.hex }}>
            {hoveredZone.replace("Zone ", "Z·").replace(" - ", " ")}
          </div>
          <div className="mzt-row"><span>Risk Score</span><span style={{ color: hovColor?.hex }}>{hovData.riskScore}/100</span></div>
          <div className="mzt-row"><span>Vibration</span><span>{hovData.vibration?.toFixed(2)} mm/s</span></div>
          <div className="mzt-row"><span>Slope</span><span>{hovData.slopeAngle}°</span></div>
          <div className="mzt-row"><span>Rainfall</span><span>{hovData.rainfall} mm</span></div>
          <div className="mzt-row"><span>Temp</span><span>{hovData.temperature}°C</span></div>
        </div>
      )}

      {/* Compass */}
      <div className="mine-compass">
        <svg width="52" height="52" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="45" stroke="rgba(0,229,255,0.3)" strokeWidth="3" fill="rgba(5,10,20,0.75)" />
          <line x1="50" y1="8" x2="50" y2="92" stroke="rgba(0,229,255,0.15)" strokeWidth="1" />
          <line x1="8" y1="50" x2="92" y2="50" stroke="rgba(0,229,255,0.15)" strokeWidth="1" />
          <polygon points="50,12 44,50 50,44" fill="#ef4444" />
          <polygon points="50,12 56,50 50,44" fill="#b91c1c" />
          <polygon points="50,88 44,50 50,44" fill="#e2e8f0" />
          <polygon points="50,88 56,50 50,44" fill="#94a3b8" />
          <circle cx="50" cy="50" r="4" fill="#00e5ff" />
        </svg>
        <span className="compass-label-n">N</span>
        <span className="compass-label-s">S</span>
        <span className="compass-label-e">E</span>
        <span className="compass-label-w">W</span>
      </div>

      {/* Coordinates */}
      <div className="mine-coord-panel">
        <div>LAT  <span className="coord-val">17.2346° N</span></div>
        <div>LON  <span className="coord-val">82.3457° E</span></div>
        <div>ELEV <span className="coord-val">632 m</span></div>
        <div>TILT <span className="coord-val">45°</span></div>
        <div>DIST <span className="coord-val">340 m</span></div>
      </div>
    </div>
  );
}


/* ── Slope color interpolation ── */
function slopeLerp(t) {
  if (t < 0.33) return { light: "#10b981", mid: "#22c55e", dark: "#16a34a" };
  if (t < 0.55) return { light: "#facc15", mid: "#eab308", dark: "#ca8a04" };
  if (t < 0.75) return { light: "#fb923c", mid: "#f97316", dark: "#ea580c" };
  return               { light: "#f87171", mid: "#ef4444", dark: "#dc2626" };
}

/* ── Elevation bar ── */
function drawElevationBar(ctx, W, H) {
  const bw = 18, bh = 100, bx = W - 36, by = H / 2 - bh / 2;
  const grad = ctx.createLinearGradient(bx, by + bh, bx, by);
  grad.addColorStop(0,    "#1a0a4a");
  grad.addColorStop(0.2,  "#1a65c8");
  grad.addColorStop(0.4,  "#0fa3b1");
  grad.addColorStop(0.55, "#22c55e");
  grad.addColorStop(0.7,  "#facc15");
  grad.addColorStop(0.85, "#f97316");
  grad.addColorStop(1,    "#ef4444");
  ctx.fillStyle = grad;
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = "rgba(0,229,255,0.3)"; ctx.lineWidth = 1;
  ctx.strokeRect(bx, by, bw, bh);
  ctx.fillStyle = "rgba(0,229,255,0.7)";
  ctx.font = "8px 'Inter', sans-serif"; ctx.textAlign = "left";
  ctx.fillText("HIGH", bx + bw + 4, by + 8);
  ctx.fillText("MED",  bx + bw + 4, by + bh / 2 + 4);
  ctx.fillText("LOW",  bx + bw + 4, by + bh - 2);
  ctx.fillStyle = "rgba(0,229,255,0.4)";
  ctx.font = "7px 'Orbitron', sans-serif";
  ctx.fillText("ELEV", bx + 2, by - 4);
}

/* ── Slope legend ── */
function drawSlopeLegend(ctx, W, H) {
  const items = [
    { color: "#10b981", label: "FLAT  0-15°"  },
    { color: "#eab308", label: "MOD  15-35°"  },
    { color: "#f97316", label: "STEEP 35-55°" },
    { color: "#ef4444", label: "CLIFF  >55°"  }
  ];
  const bx = W - 110, by = H - 20 - items.length * 16;
  items.forEach((item, i) => {
    const y = by + i * 16;
    ctx.fillStyle = item.color;
    ctx.fillRect(bx, y, 10, 10);
    ctx.fillStyle = "rgba(226,232,240,0.85)";
    ctx.font = "9px 'Inter', sans-serif"; ctx.textAlign = "left";
    ctx.fillText(item.label, bx + 14, y + 9);
  });
}
