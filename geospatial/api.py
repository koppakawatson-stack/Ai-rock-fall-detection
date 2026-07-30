"""
api.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – FastAPI Backend Server

Endpoints
---------
  GET  /                          Health check
  GET  /api/status                System / GEE status
  POST /api/authenticate          GEE authentication
  POST /api/satellite             Download Sentinel-2
  POST /api/dem                   Download SRTM DEM
  POST /api/terrain               Run terrain processing pipeline
  GET  /api/weather               Fetch NASA POWER weather data
  POST /api/features              Extract features from rasters
  POST /api/dataset               Run FULL pipeline (all steps)
  GET  /api/dataset/download      Download CSV file
  GET  /api/images/{layer_type}   Serve PNG preview image
  GET  /api/stream                Server-Sent Events progress stream

Start with:
    uvicorn api:app --reload --port 8000

CORS is configured for localhost:5173 (Vite), localhost:3000, and localhost:5000.
"""

import asyncio
import json
import logging
import os
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import uvicorn
from fastapi import BackgroundTasks, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import (
    FileResponse,
    JSONResponse,
    StreamingResponse,
)
from pydantic import BaseModel, Field

# ── Logging ───────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)-7s] %(name)s — %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("geoshield.api")

# ── Ensure geospatial/ is on sys.path ─────────────────────────────────────────
API_DIR = Path(__file__).parent
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from utils import (
    SATELLITE_DIR, DEM_DIR, TERRAIN_DIR, DATASET_DIR, PREVIEW_DIR,
    BASE_DIR,
)

# ── FastAPI app ────────────────────────────────────────────────────────────────
app = FastAPI(
    title="GeoShield Geospatial Intelligence API",
    description="Real satellite data pipeline for Gevra Open Cast Mine AI training",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:3000",
        "http://localhost:5000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:5000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── SSE Progress Queue ─────────────────────────────────────────────────────────
# Maps session_id → asyncio.Queue of progress messages
_progress_queues: Dict[str, asyncio.Queue] = {}
_pipeline_status: Dict[str, Any] = {
    "running":  False,
    "step":     None,
    "percent":  0,
    "message":  "Idle",
    "last_result": None,
}


def _emit_progress(msg: str, pct: int, step: str = ""):
    """Thread-safe: put progress into all active SSE queues."""
    _pipeline_status.update(
        running=(pct < 100 and pct > 0),
        step=step or _pipeline_status.get("step"),
        percent=pct,
        message=msg,
    )
    for q in list(_progress_queues.values()):
        try:
            q.put_nowait({"msg": msg, "pct": pct, "step": step})
        except asyncio.QueueFull:
            pass


# ════════════════════════════════════════════════════════════════════════════
# Request / Response Models
# ════════════════════════════════════════════════════════════════════════════
class AuthRequest(BaseModel):
    project_id:   str = Field("geoshield-ai-platform", description="GEE Cloud Project ID")
    service_key:  Optional[str] = Field(None, description="Path to service account JSON key")

class SatelliteRequest(BaseModel):
    lat:        float = Field(22.3385, description="AOI centre latitude")
    lon:        float = Field(82.6743, description="AOI centre longitude")
    radius_km:  float = Field(5.0,    description="AOI radius in km")
    date_from:  Optional[str] = Field(None, description="Start date YYYY-MM-DD")
    date_to:    Optional[str] = Field(None, description="End date YYYY-MM-DD")
    cloud_max:  float = Field(10.0,  description="Max cloud cover %")
    project_id: str   = Field("geoshield-ai-platform")

class DemRequest(BaseModel):
    lat:        float = Field(22.3385)
    lon:        float = Field(82.6743)
    radius_km:  float = Field(5.0)
    project_id: str   = Field("geoshield-ai-platform")

class TerrainRequest(BaseModel):
    pass  # uses existing DEM on disk

class WeatherRequest(BaseModel):
    lat:  float = Field(22.3385)
    lon:  float = Field(82.6743)
    days: int   = Field(365, description="Days of history")

class FeatureRequest(BaseModel):
    max_pixels: int = Field(100_000, description="Max pixels to extract")

class FullPipelineRequest(BaseModel):
    lat:         float = Field(22.3385)
    lon:         float = Field(82.6743)
    radius_km:   float = Field(5.0)
    date_from:   Optional[str] = None
    date_to:     Optional[str] = None
    cloud_max:   float = Field(10.0)
    project_id:  str   = Field("geoshield-ai-platform")
    service_key: Optional[str] = None
    max_pixels:  int   = Field(100_000)


# ════════════════════════════════════════════════════════════════════════════
# Routes
# ════════════════════════════════════════════════════════════════════════════

@app.get("/", tags=["System"])
async def root():
    return {
        "service":  "GeoShield Geospatial Intelligence API",
        "version":  "1.0.0",
        "status":   "online",
        "docs":     "/docs",
        "mine":     "Gevra Open Cast Mine, Korba, Chhattisgarh, India",
        "coords":   {"lat": 22.3385, "lon": 82.6743},
    }


@app.get("/api/status", tags=["System"])
async def get_status():
    """Return server health + GEE auth status + pipeline state."""
    gee_status = {"authenticated": False, "project": None}
    try:
        from authenticate import get_auth_status
        gee_status = get_auth_status()
    except Exception:
        pass

    available_files = {
        "sentinel2": bool(list(SATELLITE_DIR.glob("*.tif"))),
        "dem":       (DEM_DIR / "srtm_gevra.tif").exists(),
        "terrain":   bool(list(TERRAIN_DIR.glob("*.tif"))),
        "dataset":   (DATASET_DIR / "rockfall_dataset.csv").exists(),
    }

    return {
        "status":    "online",
        "timestamp": datetime.utcnow().isoformat(),
        "gee":       gee_status,
        "pipeline":  _pipeline_status,
        "files":     available_files,
    }


# ── Authentication ──────────────────────────────────────────────────────────
@app.post("/api/authenticate", tags=["Authentication"])
async def authenticate(body: AuthRequest):
    """Authenticate with Google Earth Engine."""
    logger.info("Auth request: project=%s", body.project_id)
    try:
        from authenticate import authenticate_gee
        result = authenticate_gee(
            project_id=body.project_id,
            service_account_key=body.service_key,
        )
        status_code = 200 if result["authenticated"] else 401
        return JSONResponse(content=result, status_code=status_code)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


# ── Satellite Download ──────────────────────────────────────────────────────
@app.post("/api/satellite", tags=["Data Acquisition"])
async def download_satellite(body: SatelliteRequest, background_tasks: BackgroundTasks):
    """
    Download Sentinel-2 imagery for the mine AOI.
    Runs synchronously (may take 2-5 minutes for first run).
    Monitor progress via GET /api/stream
    """
    logger.info("Satellite download request: lat=%s lon=%s", body.lat, body.lon)
    if _pipeline_status["running"]:
        raise HTTPException(status_code=409, detail="Pipeline already running")

    try:
        from download_satellite import download_sentinel2

        def _cb(msg, pct):
            _emit_progress(msg, pct, "sentinel2")

        result = download_sentinel2(
            lat=body.lat, lon=body.lon, radius_km=body.radius_km,
            date_from=body.date_from, date_to=body.date_to,
            cloud_max=body.cloud_max, project_id=body.project_id,
            progress_cb=_cb,
        )

        if result["success"]:
            _emit_progress("✓ Sentinel-2 download complete", 100, "sentinel2")
            return JSONResponse(content=_serialise(result))
        else:
            raise HTTPException(status_code=500, detail=result.get("error", "Unknown error"))

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Satellite download failed")
        raise HTTPException(status_code=500, detail=str(exc))


# ── DEM Download ────────────────────────────────────────────────────────────
@app.post("/api/dem", tags=["Data Acquisition"])
async def download_dem(body: DemRequest):
    """Download SRTM DEM for the mine AOI."""
    logger.info("DEM download request")
    try:
        from download_dem import download_srtm_dem

        def _cb(msg, pct):
            _emit_progress(msg, pct, "dem")

        result = download_srtm_dem(
            lat=body.lat, lon=body.lon, radius_km=body.radius_km,
            project_id=body.project_id, progress_cb=_cb,
        )

        if result["success"]:
            _emit_progress("✓ DEM download complete", 100, "dem")
            return JSONResponse(content=_serialise(result))
        else:
            raise HTTPException(status_code=500, detail=result.get("error", "DEM download failed"))

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("DEM download failed")
        raise HTTPException(status_code=500, detail=str(exc))


# ── Terrain Processing ──────────────────────────────────────────────────────
@app.post("/api/terrain", tags=["Processing"])
async def run_terrain(body: TerrainRequest):
    """
    Run terrain derivative pipeline on the downloaded DEM.
    Requires DEM to be downloaded first.
    """
    logger.info("Terrain processing request")
    try:
        from terrain_processing import run_terrain_pipeline

        def _cb(msg, pct):
            _emit_progress(msg, pct, "terrain")

        result = run_terrain_pipeline(progress_cb=_cb)

        if result["success"]:
            _emit_progress("✓ Terrain processing complete", 100, "terrain")
            # Build serialisable response (remove large arrays)
            layers_summary = {
                k: {
                    "name":    v.get("name"),
                    "stats":   v.get("stats"),
                    "has_file": v.get("file") is not None,
                    "has_preview": v.get("preview") is not None,
                }
                for k, v in result.get("layers", {}).items()
            }
            return JSONResponse(content={
                "success": True,
                "layers": layers_summary,
                "layer_count": len(layers_summary),
            })
        else:
            raise HTTPException(status_code=500, detail=result.get("error", "Terrain failed"))

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Terrain processing failed")
        raise HTTPException(status_code=500, detail=str(exc))


# ── Weather Data ────────────────────────────────────────────────────────────
@app.get("/api/weather", tags=["Data Acquisition"])
@app.post("/api/weather", tags=["Data Acquisition"])
async def get_weather(
    lat:  float = Query(22.3385, description="Latitude"),
    lon:  float = Query(82.6743, description="Longitude"),
    days: int   = Query(365,     description="Days of history"),
):
    """Fetch meteorological data from NASA POWER API (no auth required)."""
    logger.info("Weather request: lat=%s lon=%s days=%d", lat, lon, days)
    try:
        from weather import fetch_weather_data

        def _cb(msg, pct):
            _emit_progress(msg, pct, "weather")

        result = fetch_weather_data(lat=lat, lon=lon, days=days, progress_cb=_cb)

        if result["success"]:
            _emit_progress("✓ Weather data ready", 100, "weather")
            # Return only summary and monthly (not full daily timeseries)
            return JSONResponse(content={
                "success":     True,
                "summary":     result["summary"],
                "monthly_avg": result["monthly_avg"],
                "metadata":    result["metadata"],
            })
        else:
            raise HTTPException(status_code=500, detail=result.get("error", "Weather fetch failed"))

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Weather fetch failed")
        raise HTTPException(status_code=500, detail=str(exc))


# ── Feature Extraction ──────────────────────────────────────────────────────
@app.post("/api/features", tags=["Processing"])
async def extract_features_endpoint(body: FeatureRequest):
    """
    Extract per-pixel features from all terrain rasters.
    Requires terrain processing to have run first.
    """
    logger.info("Feature extraction request: max_pixels=%d", body.max_pixels)
    try:
        from feature_extraction import extract_features

        def _cb(msg, pct):
            _emit_progress(msg, pct, "features")

        result = extract_features(max_pixels=body.max_pixels, progress_cb=_cb)

        if result["success"]:
            _emit_progress("✓ Feature extraction complete", 100, "features")
            return JSONResponse(content=_serialise({
                "success":  True,
                "shape":    result["shape"],
                "columns":  result["columns"],
                "preview":  result["preview"][:20],
                "stats":    result["stats"],
                "csv_path": result["csv_path"],
            }))
        else:
            raise HTTPException(status_code=500, detail=result.get("error", "Feature extraction failed"))

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Feature extraction failed")
        raise HTTPException(status_code=500, detail=str(exc))


# ── Full Pipeline ───────────────────────────────────────────────────────────
@app.post("/api/dataset", tags=["Pipeline"])
async def run_full_pipeline(body: FullPipelineRequest):
    """
    Run the COMPLETE data acquisition and processing pipeline.
    This is the main endpoint triggered by "Fetch Satellite Data".

    Steps: GEE Auth → Sentinel-2 → DEM → Terrain → Weather → Features → Export
    Monitor progress via GET /api/stream
    """
    logger.info("Full pipeline request: project=%s", body.project_id)

    if _pipeline_status["running"]:
        raise HTTPException(status_code=409, detail="Pipeline already running. Wait for it to complete.")

    _pipeline_status["running"] = True

    try:
        from dataset_generator import run_full_pipeline as _run_pipeline

        def _cb(msg, pct, step):
            _emit_progress(msg, pct, step)

        result = _run_pipeline(
            lat=body.lat,
            lon=body.lon,
            radius_km=body.radius_km,
            date_from=body.date_from,
            date_to=body.date_to,
            cloud_max=body.cloud_max,
            project_id=body.project_id,
            service_key=body.service_key,
            max_pixels=body.max_pixels,
            progress_cb=_cb,
        )

        _pipeline_status["running"] = False
        _pipeline_status["last_result"] = result.get("success")

        if result["success"]:
            _emit_progress("✓ Full pipeline complete!", 100, "export")
            return JSONResponse(content=_serialise({
                "success":          True,
                "total_duration_s": result["total_duration_s"],
                "outputs":          result["outputs"],
                "dataset_preview":  result.get("dataset_preview", [])[:20],
                "dataset_stats":    result.get("dataset_stats", {}),
                "steps":            {k: {"success": v["success"], "duration_s": v["duration_s"]}
                                     for k, v in result.get("steps", {}).items()},
            }))
        else:
            raise HTTPException(status_code=500, detail=result.get("error", "Pipeline failed"))

    except HTTPException:
        _pipeline_status["running"] = False
        raise
    except Exception as exc:
        _pipeline_status["running"] = False
        logger.exception("Full pipeline failed")
        raise HTTPException(status_code=500, detail=str(exc))


# ── Dataset Download ────────────────────────────────────────────────────────
@app.get("/api/dataset/download", tags=["Dataset"])
async def download_dataset():
    """Download the generated rockfall_dataset.csv file."""
    csv_path = DATASET_DIR / "rockfall_dataset.csv"
    if not csv_path.exists():
        raise HTTPException(
            status_code=404,
            detail="Dataset not found. Run the full pipeline first."
        )
    return FileResponse(
        path=str(csv_path),
        media_type="text/csv",
        filename="rockfall_dataset.csv",
    )


@app.get("/api/dataset/preview", tags=["Dataset"])
async def dataset_preview(rows: int = Query(50, le=500)):
    """Return first N rows of the dataset as JSON."""
    csv_path = DATASET_DIR / "rockfall_dataset.csv"
    if not csv_path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")
    try:
        import pandas as pd
        df = pd.read_csv(csv_path, nrows=rows)
        return JSONResponse(content={
            "success":  True,
            "rows":     rows,
            "total":    len(pd.read_csv(csv_path, usecols=[0])),
            "columns":  list(df.columns),
            "data":     df.to_dict(orient="records"),
        })
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


# ── Image Preview Serving ───────────────────────────────────────────────────
@app.get("/api/images/{layer_type}", tags=["Preview"])
async def get_image(layer_type: str):
    """
    Serve a PNG preview image for a terrain layer.
    layer_type: sentinel2 | dem | elevation | slope | aspect | curvature |
                hillshade | tri | tpi | flow_dir | flow_acc | ndvi
    """
    # Map to actual preview filenames
    name_map = {
        "satellite":  "sentinel2_preview",
        "sentinel2":  "sentinel2_preview",
        "dem":        "dem_preview",
        "elevation":  "elevation_preview",
        "slope":      "slope_preview",
        "aspect":     "aspect_preview",
        "curvature":  "curvature_preview",
        "hillshade":  "hillshade_preview",
        "tri":        "tri_preview",
        "tpi":        "tpi_preview",
        "flow_dir":   "flow_dir_preview",
        "flow_acc":   "flow_acc_preview",
        "ndvi":       "ndvi_preview",
    }

    filename = name_map.get(layer_type.lower())
    if not filename:
        raise HTTPException(status_code=400, detail=f"Unknown layer: {layer_type}")

    png_path = PREVIEW_DIR / f"{filename}.png"
    if not png_path.exists():
        raise HTTPException(
            status_code=404,
            detail=f"Preview for '{layer_type}' not found. Run the pipeline first."
        )

    return FileResponse(path=str(png_path), media_type="image/png")


@app.get("/api/images", tags=["Preview"])
async def list_images():
    """List all available preview images."""
    images = []
    for png in PREVIEW_DIR.glob("*.png"):
        images.append({
            "filename": png.name,
            "layer":    png.stem.replace("_preview", ""),
            "size_kb":  round(png.stat().st_size / 1024, 1),
            "url":      f"/api/images/{png.stem.replace('_preview', '')}",
        })
    return {"success": True, "images": images}


# ── SSE Progress Stream ─────────────────────────────────────────────────────
@app.get("/api/stream", tags=["Realtime"])
async def sse_stream(request: Request):
    """
    Server-Sent Events endpoint for real-time pipeline progress.

    Usage (frontend):
        const es = new EventSource('http://localhost:8000/api/stream');
        es.onmessage = (e) => {
            const data = JSON.parse(e.data);
            console.log(data.msg, data.pct, data.step);
        };
    """
    session_id = str(id(request))
    queue: asyncio.Queue = asyncio.Queue(maxsize=200)
    _progress_queues[session_id] = queue

    async def event_generator():
        try:
            # Send current status immediately on connect
            yield _sse_format({
                "msg":  _pipeline_status["message"],
                "pct":  _pipeline_status["percent"],
                "step": _pipeline_status["step"] or "",
                "running": _pipeline_status["running"],
            })

            while True:
                if await request.is_disconnected():
                    break
                try:
                    data = await asyncio.wait_for(queue.get(), timeout=25.0)
                    yield _sse_format(data)
                    if data.get("pct", 0) >= 100:
                        # Keep connection open but send heartbeats
                        pass
                except asyncio.TimeoutError:
                    # Heartbeat every 25 s to keep connection alive
                    yield "data: {\"heartbeat\": true}\n\n"

        except asyncio.CancelledError:
            pass
        finally:
            _progress_queues.pop(session_id, None)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control":   "no-cache",
            "X-Accel-Buffering": "no",
            "Connection":      "keep-alive",
        },
    )


def _sse_format(data: dict) -> str:
    return f"data: {json.dumps(data)}\n\n"


def _serialise(obj: Any) -> Any:
    """Recursively make an object JSON-serialisable."""
    if obj is None or isinstance(obj, (bool, int, float, str)):
        return obj
    if isinstance(obj, dict):
        return {k: _serialise(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_serialise(i) for i in obj]
    try:
        import numpy as np
        if isinstance(obj, np.integer): return int(obj)
        if isinstance(obj, np.floating): return float(obj)
        if isinstance(obj, np.ndarray): return obj.tolist()
    except ImportError:
        pass
    return str(obj)


# ════════════════════════════════════════════════════════════════════════════
# Startup / Shutdown
# ════════════════════════════════════════════════════════════════════════════
@app.on_event("startup")
async def startup_event():
    logger.info("=" * 60)
    logger.info("GeoShield Geospatial API  v1.0.0")
    logger.info("Mine: Gevra Open Cast Mine, Korba, India")
    logger.info("Coords: 22.3385°N  82.6743°E  |  AOI: 5 km radius")
    logger.info("Docs: http://localhost:8000/docs")
    logger.info("=" * 60)

    # Ensure output directories exist
    for d in [SATELLITE_DIR, DEM_DIR, TERRAIN_DIR, DATASET_DIR, PREVIEW_DIR]:
        d.mkdir(parents=True, exist_ok=True)

    # Reset pipeline state (in case server restarted mid-run)
    _pipeline_status["running"] = False
    _pipeline_status["percent"] = 0
    _pipeline_status["message"] = "Idle — server started"
    _pipeline_status["step"]    = None


@app.on_event("shutdown")
async def shutdown_event():
    logger.info("GeoShield API shutting down")
    _progress_queues.clear()


# ════════════════════════════════════════════════════════════════════════════
# Entry point
# ════════════════════════════════════════════════════════════════════════════
if __name__ == "__main__":
    uvicorn.run(
        "api:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        log_level="info",
    )
