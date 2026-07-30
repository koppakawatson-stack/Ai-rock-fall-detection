"""
dataset_generator.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – Full Pipeline Orchestrator

Runs the complete data acquisition and processing pipeline in sequence:
  Step 1 → GEE Authentication
  Step 2 → Sentinel-2 Download
  Step 3 → SRTM DEM Download
  Step 4 → Terrain Processing (all derivatives)
  Step 5 → NDVI Computation
  Step 6 → Weather Data (NASA POWER)
  Step 7 → Feature Extraction → CSV / GeoJSON / Shapefile
  Step 8 → Save datasets/rockfall_dataset.csv

Usage
-----
    from dataset_generator import run_full_pipeline
    result = run_full_pipeline(project_id="my-gee-project")
"""

import logging
import json
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, Optional

from utils import DATASET_DIR, BASE_DIR

logger = logging.getLogger("geoshield.pipeline")

# ── Pipeline configuration ─────────────────────────────────────────────────────
DEFAULT_LAT       = 22.3385
DEFAULT_LON       = 82.6743
DEFAULT_RADIUS_KM = 5.0
GEE_PROJECT       = "geoshield-ai-platform"

# Pipeline step definitions
STEPS = [
    {"id": "auth",      "label": "GEE Authentication",       "weight": 5},
    {"id": "sentinel2", "label": "Sentinel-2 Download",      "weight": 20},
    {"id": "dem",       "label": "SRTM DEM Download",        "weight": 15},
    {"id": "terrain",   "label": "Terrain Processing",       "weight": 30},
    {"id": "weather",   "label": "Weather Data (NASA POWER)","weight": 10},
    {"id": "features",  "label": "Feature Extraction",       "weight": 15},
    {"id": "export",    "label": "Dataset Export",           "weight": 5},
]


def _step_pct(step_id: str, sub_pct: float) -> int:
    """Convert a sub-step percentage to the global pipeline percentage."""
    cumulative = 0
    total_weight = sum(s["weight"] for s in STEPS)
    for step in STEPS:
        if step["id"] == step_id:
            return int((cumulative + step["weight"] * sub_pct / 100.0) / total_weight * 100)
        cumulative += step["weight"]
    return 0


def run_full_pipeline(
    lat:         float = DEFAULT_LAT,
    lon:         float = DEFAULT_LON,
    radius_km:   float = DEFAULT_RADIUS_KM,
    date_from:   Optional[str] = None,
    date_to:     Optional[str] = None,
    cloud_max:   float = 10.0,
    project_id:  str   = GEE_PROJECT,
    service_key: Optional[str] = None,
    max_pixels:  int   = 100_000,
    progress_cb: Optional[Callable[[str, int, str], None]] = None,
) -> Dict[str, Any]:
    """
    Execute the full GeoShield data acquisition pipeline.

    Parameters
    ----------
    lat, lon      : Mine centre coordinates
    radius_km     : AOI radius
    date_from/to  : Sentinel-2 search date range (defaults: last 6 months)
    cloud_max     : Max cloud cover % for Sentinel-2 (default: 10%)
    project_id    : Google Earth Engine project ID
    service_key   : Optional path to GEE service account JSON key
    max_pixels    : Max pixels for feature extraction
    progress_cb   : callback(message: str, percent: int, step_id: str)

    Returns
    -------
    dict with keys:
      success         : bool
      steps           : dict[step_id → {success, result, duration_s}]
      total_duration_s: float
      outputs         : dict of all output file paths
      error           : str | None
    """

    def _progress(msg: str, pct: int, step_id: str = ""):
        logger.info("[%3d%%][%s] %s", pct, step_id, msg)
        if progress_cb:
            progress_cb(msg, pct, step_id)

    pipeline_result: Dict[str, Any] = {
        "success":          False,
        "steps":            {s["id"]: {"success": False, "result": None, "duration_s": 0} for s in STEPS},
        "total_duration_s": 0.0,
        "outputs":          {},
        "error":            None,
        "started_at":       datetime.utcnow().isoformat(),
    }

    t_start = time.time()

    try:
        # ════════════════════════════════════════════════════════════════════
        # STEP 1 — GEE Authentication
        # ════════════════════════════════════════════════════════════════════
        _progress("Authenticating with Google Earth Engine…", 0, "auth")
        t0 = time.time()

        from authenticate import authenticate_gee
        auth_result = authenticate_gee(
            project_id=project_id,
            service_account_key=service_key,
        )

        pipeline_result["steps"]["auth"] = {
            "success":    auth_result["authenticated"],
            "result":     auth_result,
            "duration_s": round(time.time() - t0, 2),
        }

        if not auth_result["authenticated"]:
            raise RuntimeError(f"GEE Authentication failed: {auth_result['message']}")

        _progress(f"✓ {auth_result['message']}", 5, "auth")

        # ════════════════════════════════════════════════════════════════════
        # STEP 2 — Sentinel-2 Download
        # ════════════════════════════════════════════════════════════════════
        _progress("Starting Sentinel-2 download…", 5, "sentinel2")
        t0 = time.time()

        from download_satellite import download_sentinel2

        def s2_cb(msg, pct):
            global_pct = _step_pct("sentinel2", pct)
            _progress(msg, global_pct, "sentinel2")

        s2_result = download_sentinel2(
            lat=lat, lon=lon, radius_km=radius_km,
            date_from=date_from, date_to=date_to,
            cloud_max=cloud_max, project_id=project_id,
            progress_cb=s2_cb,
        )

        pipeline_result["steps"]["sentinel2"] = {
            "success":    s2_result["success"],
            "result":     s2_result.get("metadata", {}),
            "duration_s": round(time.time() - t0, 2),
        }

        if s2_result["success"]:
            pipeline_result["outputs"]["sentinel2_tif"] = s2_result["file"]
            pipeline_result["outputs"]["sentinel2_preview"] = s2_result["preview_png"]
            _progress(f"✓ Sentinel-2 downloaded: {s2_result['metadata'].get('acquisition_date','')}", 25, "sentinel2")
        else:
            logger.warning("Sentinel-2 download failed: %s", s2_result.get("error"))
            _progress(f"⚠ Sentinel-2 skipped: {s2_result.get('error','')}", 25, "sentinel2")

        # ════════════════════════════════════════════════════════════════════
        # STEP 3 — SRTM DEM Download
        # ════════════════════════════════════════════════════════════════════
        _progress("Starting SRTM DEM download…", 25, "dem")
        t0 = time.time()

        from download_dem import download_srtm_dem

        def dem_cb(msg, pct):
            global_pct = _step_pct("dem", pct)
            _progress(msg, global_pct, "dem")

        dem_result = download_srtm_dem(
            lat=lat, lon=lon, radius_km=radius_km,
            project_id=project_id, progress_cb=dem_cb,
        )

        pipeline_result["steps"]["dem"] = {
            "success":    dem_result["success"],
            "result":     {**dem_result.get("stats", {}), **dem_result.get("metadata", {})},
            "duration_s": round(time.time() - t0, 2),
        }

        if dem_result["success"]:
            pipeline_result["outputs"]["dem_tif"]     = dem_result["file"]
            pipeline_result["outputs"]["dem_preview"] = dem_result["preview_png"]
            _progress("✓ SRTM DEM downloaded", 40, "dem")
        else:
            raise RuntimeError(f"DEM download failed: {dem_result.get('error')}")

        # ════════════════════════════════════════════════════════════════════
        # STEP 4 — Terrain Processing
        # ════════════════════════════════════════════════════════════════════
        _progress("Running terrain processing pipeline…", 40, "terrain")
        t0 = time.time()

        from terrain_processing import run_terrain_pipeline

        def terrain_cb(msg, pct):
            global_pct = _step_pct("terrain", pct)
            _progress(msg, global_pct, "terrain")

        terrain_result = run_terrain_pipeline(progress_cb=terrain_cb)

        pipeline_result["steps"]["terrain"] = {
            "success":    terrain_result["success"],
            "result":     {k: v.get("stats", {}) for k, v in terrain_result.get("layers", {}).items()},
            "duration_s": round(time.time() - t0, 2),
        }

        if terrain_result["success"]:
            for layer_id, layer_info in terrain_result.get("layers", {}).items():
                pipeline_result["outputs"][f"terrain_{layer_id}_tif"]  = layer_info.get("file")
                pipeline_result["outputs"][f"terrain_{layer_id}_preview"] = layer_info.get("preview")
            _progress("✓ All terrain layers generated", 70, "terrain")
        else:
            raise RuntimeError(f"Terrain processing failed: {terrain_result.get('error')}")

        # ════════════════════════════════════════════════════════════════════
        # STEP 5 — Weather Data
        # ════════════════════════════════════════════════════════════════════
        _progress("Fetching weather data from NASA POWER…", 70, "weather")
        t0 = time.time()

        from weather import fetch_weather_data

        def wx_cb(msg, pct):
            global_pct = _step_pct("weather", pct)
            _progress(msg, global_pct, "weather")

        wx_result = fetch_weather_data(lat=lat, lon=lon, days=365, progress_cb=wx_cb)

        pipeline_result["steps"]["weather"] = {
            "success":    wx_result["success"],
            "result":     wx_result.get("summary", {}),
            "duration_s": round(time.time() - t0, 2),
        }

        weather_summary = wx_result.get("summary", {}) if wx_result["success"] else {}
        _progress("✓ Weather data acquired", 80, "weather")

        # ════════════════════════════════════════════════════════════════════
        # STEP 6 — Feature Extraction
        # ════════════════════════════════════════════════════════════════════
        _progress("Extracting features from all layers…", 80, "features")
        t0 = time.time()

        from feature_extraction import extract_features

        def feat_cb(msg, pct):
            global_pct = _step_pct("features", pct)
            _progress(msg, global_pct, "features")

        feat_result = extract_features(
            weather_summary=weather_summary,
            max_pixels=max_pixels,
            progress_cb=feat_cb,
        )

        pipeline_result["steps"]["features"] = {
            "success":    feat_result["success"],
            "result":     {
                "shape":   feat_result.get("shape"),
                "columns": feat_result.get("columns"),
                "stats":   feat_result.get("stats"),
            },
            "duration_s": round(time.time() - t0, 2),
        }

        if feat_result["success"]:
            pipeline_result["outputs"]["csv_path"]     = feat_result["csv_path"]
            pipeline_result["outputs"]["geojson_path"] = feat_result["geojson_path"]
            pipeline_result["outputs"]["shp_path"]     = feat_result["shp_path"]
            _progress("✓ Feature extraction complete", 95, "features")

            # Save pipeline manifest
            _progress("Saving pipeline manifest…", 97, "export")
            manifest_path = DATASET_DIR / "pipeline_manifest.json"
            manifest = {
                "generated_at":  datetime.utcnow().isoformat(),
                "mine":          "Gevra Open Cast Mine",
                "location":      {"lat": lat, "lon": lon, "radius_km": radius_km},
                "gee_project":   project_id,
                "dataset_shape": feat_result.get("shape"),
                "outputs":       pipeline_result["outputs"],
                "weather":       weather_summary,
                "risk_distribution": feat_result.get("stats", {}).get("risk_distribution", {}),
            }
            manifest_path.write_text(json.dumps(manifest, indent=2, default=str))
            pipeline_result["outputs"]["manifest"] = str(manifest_path)
        else:
            raise RuntimeError(f"Feature extraction failed: {feat_result.get('error')}")

        # ════════════════════════════════════════════════════════════════════
        # Done!
        # ════════════════════════════════════════════════════════════════════
        pipeline_result["success"]          = True
        pipeline_result["total_duration_s"] = round(time.time() - t_start, 2)
        pipeline_result["dataset_preview"]  = feat_result.get("preview", [])
        pipeline_result["dataset_stats"]    = feat_result.get("stats", {})

        _progress(
            f"✓ Full pipeline complete in {pipeline_result['total_duration_s']}s | "
            f"Dataset: {feat_result.get('shape', [0,0])[0]:,} rows",
            100, "export"
        )

    except Exception as exc:
        logger.exception("Pipeline failed")
        pipeline_result["error"]          = str(exc)
        pipeline_result["total_duration_s"] = round(time.time() - t_start, 2)

    return pipeline_result


# ── CLI helper ────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import sys

    project = sys.argv[1] if len(sys.argv) > 1 else GEE_PROJECT

    def _cb(msg, pct, step):
        print(f"  [{pct:3d}%][{step:10s}] {msg}")

    r = run_full_pipeline(project_id=project, progress_cb=_cb)
    print("\n" + "=" * 60)
    print(f"Pipeline {'SUCCESS' if r['success'] else 'FAILED'}")
    print(f"Duration: {r['total_duration_s']}s")
    if r.get("error"):
        print(f"Error: {r['error']}")
    print("Outputs:")
    for k, v in r.get("outputs", {}).items():
        print(f"  {k}: {v}")
