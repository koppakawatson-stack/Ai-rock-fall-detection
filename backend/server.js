const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");

const sensorRoutes = require("./routes/sensorRoutes");

// ── Geospatial proxy to Python FastAPI on port 8000 ──────────────────────────
let createProxyMiddleware;
try {
  createProxyMiddleware = require("http-proxy-middleware").createProxyMiddleware;
} catch (e) {
  console.warn("http-proxy-middleware not found – geospatial proxy disabled");
}

const app = express();

app.use(cors({
  origin: ["http://localhost:5173", "http://localhost:3000", "http://127.0.0.1:5173"],
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));
app.use(express.json());

// ══════════════════════════════════════════════════════════════════════════════
// Geospatial API Proxies → Python FastAPI (port 8000)
// These match the exact paths the React frontend's API object calls on :5000
// ══════════════════════════════════════════════════════════════════════════════
if (createProxyMiddleware) {
  const GEO_TARGET = "http://localhost:8000";

  const geoProxyOptions = (pathRewrite = {}) => ({
    target: GEO_TARGET,
    changeOrigin: true,
    pathRewrite,
    on: {
      error: (err, req, res) => {
        console.error("[GeoProxy Error]", err.message);
        // Don't crash if headers already sent (SSE streams)
        if (!res.headersSent) {
          res.status(502).json({
            error: "Geospatial API unavailable",
            detail: "Start geospatial/start_geospatial.bat to enable this feature",
            hint:   "python -m uvicorn api:app --port 8000 (inside geospatial/)",
            original: err.message,
          });
        }
      },
    },
  });

  // ── Direct-path proxies for the React frontend's API.* endpoints ─────────────
  // Frontend calls: POST http://localhost:5000/api/satellite
  //                 POST http://localhost:5000/api/dem
  //                 POST http://localhost:5000/api/terrain
  //                 POST http://localhost:5000/api/features
  //                 POST http://localhost:5000/api/dataset
  //                 GET  http://localhost:5000/api/dataset/download
  //                 GET  http://localhost:5000/api/dataset/preview
  //                 POST http://localhost:5000/api/authenticate
  //                 GET  http://localhost:5000/api/weather
  //                 GET  http://localhost:5000/api/images/:layer
  //                 GET  http://localhost:5000/api/images
  //                 GET  http://localhost:5000/api/stream

  const geoPaths = [
    "/api/satellite",
    "/api/dem",
    "/api/terrain",
    "/api/features",
    "/api/dataset",
    "/api/authenticate",
    "/api/weather",
    "/api/images",
    "/api/stream",
    "/api/status",
  ];

  for (const path of geoPaths) {
    app.use(path, createProxyMiddleware(geoProxyOptions()));
    console.log(`✓ Proxy: ${path} → ${GEO_TARGET}${path}`);
  }

  // ── Legacy /api/geo/* route (kept for backward compat) ──────────────────────
  app.use(
    "/api/geo",
    createProxyMiddleware(geoProxyOptions({ "^/api/geo": "/api" }))
  );

  console.log(`\n✓ All geospatial routes proxied → ${GEO_TARGET}`);
}

// ── Existing sensor routes ────────────────────────────────────────────────────
app.use("/api", sensorRoutes);

// ── MongoDB ───────────────────────────────────────────────────────────────────
mongoose
  .connect("mongodb://127.0.0.1:27017/rockfallDB")
  .then(() => console.log("✓ MongoDB Connected"))
  .catch((err) => console.log("⚠ MongoDB:", err.message, "(sensor data may be unavailable)"));

app.listen(5000, () => {
  console.log("\n" + "=".repeat(60));
  console.log("  GeoShield Node Backend — port 5000");
  console.log("=".repeat(60));
  console.log("  Sensor API:        http://localhost:5000/api/sensor");
  console.log("  Geospatial proxy:  http://localhost:5000/api/* → :8000/api/*");
  console.log("  AI Model:          http://localhost:8001 (separate server)");
  console.log("=".repeat(60) + "\n");
});