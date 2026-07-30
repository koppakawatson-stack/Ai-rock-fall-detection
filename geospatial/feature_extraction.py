"""
feature_extraction.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – Feature Extraction Module

Converts all terrain raster layers into a per-pixel tabular feature dataset.

Each pixel in the AOI becomes one row with columns:
  Latitude, Longitude, Elevation, Slope, Aspect, Curvature, Hillshade,
  TRI, TPI, FlowAccumulation, NDVI, Rainfall, Temperature, Humidity,
  WindSpeed, Pressure, LandCover

Exports to:
  ● CSV     → datasets/rockfall_dataset.csv
  ● GeoJSON → datasets/rockfall_dataset.geojson
  ● Shapefile → datasets/rockfall_dataset.shp  (via geopandas)

Usage
-----
    from feature_extraction import extract_features
    result = extract_features()
"""

import logging
from pathlib import Path
from typing import Any, Callable, Dict, Optional

import numpy as np
import pandas as pd

from utils import TERRAIN_DIR, DEM_DIR, DATASET_DIR, BASE_DIR

logger = logging.getLogger("geoshield.features")

# ── Layer registry ────────────────────────────────────────────────────────────
TERRAIN_LAYERS = [
    ("elevation",  "Elevation",        TERRAIN_DIR / "elevation.tif"),
    ("slope",      "Slope",            TERRAIN_DIR / "slope.tif"),
    ("aspect",     "Aspect",           TERRAIN_DIR / "aspect.tif"),
    ("curvature",  "Curvature",        TERRAIN_DIR / "curvature.tif"),
    ("hillshade",  "Hillshade",        TERRAIN_DIR / "hillshade.tif"),
    ("tri",        "TRI",              TERRAIN_DIR / "tri.tif"),
    ("tpi",        "TPI",              TERRAIN_DIR / "tpi.tif"),
    ("flow_acc",   "FlowAccumulation", TERRAIN_DIR / "flow_acc.tif"),
    ("ndvi",       "NDVI",             TERRAIN_DIR / "ndvi.tif"),
]

CSV_COLUMNS = [
    "Latitude", "Longitude",
    "Elevation", "Slope", "Aspect", "Curvature", "Hillshade",
    "TRI", "TPI", "FlowAccumulation", "NDVI",
    "Rainfall", "Temperature", "Humidity", "WindSpeed", "Pressure",
    "LandCover",
    "RiskLabel",
]


# ── Risk labelling ────────────────────────────────────────────────────────────
def _assign_risk(slope: float, curvature: float, tri: float) -> str:
    """
    Rule-based risk label for initial dataset.
    HIGH   : steep slope or high curvature
    MODERATE: moderate slope
    LOW    : gentle terrain
    """
    if slope > 35.0 or abs(curvature) > 0.5 or tri > 40.0:
        return "HIGH"
    elif slope > 20.0 or abs(curvature) > 0.2 or tri > 20.0:
        return "MODERATE"
    return "LOW"


def _assign_land_cover(ndvi: float) -> int:
    """
    Rough land cover classification from NDVI.
    1=Bare rock/soil, 2=Sparse veg, 3=Grassland, 4=Scrub, 5=Dense veg
    """
    if np.isnan(ndvi) or ndvi < -0.1:
        return 1
    elif ndvi < 0.1:
        return 2
    elif ndvi < 0.3:
        return 3
    elif ndvi < 0.5:
        return 4
    return 5


# ── Read single raster band as flat array with lat/lon ───────────────────────
def _read_raster_flat(tif_path: Path, max_pixels: int = 500_000):
    """
    Read a GeoTIFF and return (lat_array, lon_array, values_array).
    Sub-samples if pixel count exceeds max_pixels.
    """
    import rasterio
    from rasterio.enums import Resampling

    with rasterio.open(tif_path) as src:
        total = src.width * src.height
        scale = min(1.0, (max_pixels / total) ** 0.5)
        out_h = max(1, int(src.height * scale))
        out_w = max(1, int(src.width  * scale))

        data = src.read(
            1,
            out_shape=(1, out_h, out_w),
            resampling=Resampling.bilinear,
        )[0].astype(np.float64)

        nodata = src.nodata
        if nodata is not None:
            data[data == nodata] = np.nan

        # Build lat/lon coordinate arrays from transform
        transform = src.transform
        # Scale transform for the resampled grid
        scale_x = src.width  / out_w
        scale_y = src.height / out_h

        col_idx = np.arange(out_w)
        row_idx = np.arange(out_h)
        cols, rows = np.meshgrid(col_idx, row_idx)

        lons = transform.c + (cols * scale_x + 0.5) * transform.a
        lats = transform.f + (rows * scale_y + 0.5) * transform.e

    return lats.ravel(), lons.ravel(), data.ravel()


# ── Main extraction function ─────────────────────────────────────────────────
def extract_features(
    weather_summary: Optional[Dict[str, Any]] = None,
    max_pixels:      int   = 100_000,
    progress_cb:     Optional[Callable[[str, int], None]] = None,
) -> Dict[str, Any]:
    """
    Build per-pixel feature table from all terrain layers + weather.

    Parameters
    ----------
    weather_summary : Output from weather.fetch_weather_data()['summary']
                      Used to broadcast scalar weather values to all pixels.
    max_pixels      : Maximum pixels to include (subsampled if larger).
    progress_cb     : Optional callback(message, percent)

    Returns
    -------
    dict with keys:
      success    : bool
      csv_path   : str
      geojson_path : str
      shp_path   : str
      shape      : [rows, cols]
      columns    : list
      preview    : list of first 20 rows as dicts
      stats      : per-column statistics
      error      : str | None
    """

    def _progress(msg: str, pct: int):
        logger.info("[%d%%] %s", pct, msg)
        if progress_cb:
            progress_cb(msg, pct)

    result: Dict[str, Any] = {
        "success":      False,
        "csv_path":     None,
        "geojson_path": None,
        "shp_path":     None,
        "shape":        [],
        "columns":      CSV_COLUMNS,
        "preview":      [],
        "stats":        {},
        "error":        None,
    }

    try:
        _progress("Checking available terrain layers…", 3)

        # ── 1. Find the reference (elevation) raster ─────────────────────────
        elev_path = TERRAIN_DIR / "elevation.tif"
        if not elev_path.exists():
            raise FileNotFoundError(
                "elevation.tif not found. Run terrain_processing.run_terrain_pipeline() first."
            )

        _progress("Reading elevation reference grid…", 8)
        ref_lats, ref_lons, elev_vals = _read_raster_flat(elev_path, max_pixels)
        n = len(ref_lats)
        _progress(f"Grid size: {n:,} pixels", 12)

        # ── 2. Stack all raster layers ────────────────────────────────────────
        layer_arrays: Dict[str, np.ndarray] = {"elevation": elev_vals}

        for layer_id, col_name, tif_path in TERRAIN_LAYERS[1:]:   # skip elevation
            pct = 15 + int(TERRAIN_LAYERS.index((layer_id, col_name, tif_path)) / len(TERRAIN_LAYERS) * 40)
            _progress(f"Reading {col_name}…", pct)

            if not tif_path.exists():
                logger.warning("Layer missing: %s — filling with NaN", tif_path)
                layer_arrays[layer_id] = np.full(n, np.nan)
                continue

            _, _, vals = _read_raster_flat(tif_path, max_pixels)
            # Resize to match reference grid if needed
            if len(vals) != n:
                from scipy.interpolate import RegularGridInterpolator
                logger.warning("Resizing %s from %d to %d pixels", layer_id, len(vals), n)
                # Fallback: simple nearest-size truncation / pad
                if len(vals) > n:
                    vals = vals[:n]
                else:
                    vals = np.concatenate([vals, np.full(n - len(vals), np.nan)])

            layer_arrays[layer_id] = vals

        _progress("All raster layers loaded", 58)

        # ── 3. Broadcast weather values (scalar → all pixels) ─────────────────
        _progress("Adding weather data…", 62)
        w = weather_summary or {}
        rainfall    = w.get("PRECTOTCORR", {}).get("mean", 0.0) or 0.0
        temperature = w.get("T2M",         {}).get("mean", 0.0) or 0.0
        humidity    = w.get("RH2M",        {}).get("mean", 0.0) or 0.0
        wind_speed  = w.get("WS2M",        {}).get("mean", 0.0) or 0.0
        pressure    = w.get("PS",          {}).get("mean", 0.0) or 0.0

        # ── 4. Compute NDVI-based land cover ──────────────────────────────────
        ndvi_arr = layer_arrays.get("ndvi", np.full(n, np.nan))
        lc_arr   = np.array([_assign_land_cover(v) for v in ndvi_arr])

        # ── 5. Risk labels ───────────────────────────────────────────────────
        _progress("Computing risk labels…", 68)
        slope_arr = layer_arrays.get("slope", np.zeros(n))
        curv_arr  = layer_arrays.get("curvature", np.zeros(n))
        tri_arr   = layer_arrays.get("tri", np.zeros(n))

        risk_labels = [
            _assign_risk(
                float(slope_arr[i]) if not np.isnan(slope_arr[i]) else 0.0,
                float(curv_arr[i])  if not np.isnan(curv_arr[i])  else 0.0,
                float(tri_arr[i])   if not np.isnan(tri_arr[i])   else 0.0,
            )
            for i in range(n)
        ]

        # ── 6. Build DataFrame ────────────────────────────────────────────────
        _progress("Assembling feature table…", 74)
        df = pd.DataFrame({
            "Latitude":         np.round(ref_lats, 6),
            "Longitude":        np.round(ref_lons, 6),
            "Elevation":        np.round(layer_arrays["elevation"],  2),
            "Slope":            np.round(slope_arr, 4),
            "Aspect":           np.round(layer_arrays.get("aspect",   np.full(n, np.nan)), 2),
            "Curvature":        np.round(curv_arr,  6),
            "Hillshade":        np.round(layer_arrays.get("hillshade", np.full(n, np.nan)), 2),
            "TRI":              np.round(tri_arr,   4),
            "TPI":              np.round(layer_arrays.get("tpi",      np.full(n, np.nan)), 4),
            "FlowAccumulation": np.round(layer_arrays.get("flow_acc", np.full(n, np.nan)), 4),
            "NDVI":             np.round(ndvi_arr,  4),
            "Rainfall":         round(rainfall,    2),
            "Temperature":      round(temperature, 2),
            "Humidity":         round(humidity,    2),
            "WindSpeed":        round(wind_speed,  2),
            "Pressure":         round(pressure,    2),
            "LandCover":        lc_arr.astype(int),
            "RiskLabel":        risk_labels,
        })

        # Drop rows where all key terrain values are NaN
        key_cols = ["Elevation", "Slope", "Aspect"]
        df.dropna(subset=key_cols, how="all", inplace=True)
        df.reset_index(drop=True, inplace=True)

        _progress(f"Dataset assembled: {len(df):,} rows × {len(df.columns)} columns", 80)

        # ── 7. Export CSV ─────────────────────────────────────────────────────
        _progress("Exporting CSV…", 84)
        csv_path = DATASET_DIR / "rockfall_dataset.csv"
        df.to_csv(csv_path, index=False, float_format="%.4f")
        _progress(f"CSV saved: {csv_path.name} ({csv_path.stat().st_size // 1024} KB)", 88)

        # ── 8. Export GeoJSON ─────────────────────────────────────────────────
        _progress("Exporting GeoJSON…", 90)
        geojson_path = _export_geojson(df, DATASET_DIR / "rockfall_dataset.geojson")

        # ── 9. Export Shapefile ───────────────────────────────────────────────
        _progress("Exporting Shapefile…", 94)
        shp_path = _export_shapefile(df, DATASET_DIR / "rockfall_dataset.shp")

        # ── 10. Statistics ────────────────────────────────────────────────────
        numeric_cols = df.select_dtypes(include=[np.number]).columns
        stats = {
            col: {
                "min":  round(float(df[col].min()),  4),
                "max":  round(float(df[col].max()),  4),
                "mean": round(float(df[col].mean()), 4),
                "std":  round(float(df[col].std()),  4),
            }
            for col in numeric_cols
        }
        risk_counts = df["RiskLabel"].value_counts().to_dict()
        stats["risk_distribution"] = risk_counts

        result.update({
            "success":      True,
            "csv_path":     str(csv_path),
            "geojson_path": str(geojson_path) if geojson_path else None,
            "shp_path":     str(shp_path)     if shp_path     else None,
            "shape":        list(df.shape),
            "columns":      list(df.columns),
            "preview":      df.head(20).to_dict(orient="records"),
            "stats":        stats,
        })

        _progress("✓ Feature extraction complete!", 100)

    except FileNotFoundError as exc:
        result["error"] = str(exc)
        logger.error(str(exc))
    except Exception as exc:
        logger.exception("Feature extraction failed")
        result["error"] = str(exc)

    return result


# ── Export helpers ────────────────────────────────────────────────────────────
def _export_geojson(df: pd.DataFrame, out_path: Path) -> Optional[Path]:
    """Export DataFrame to GeoJSON FeatureCollection."""
    try:
        features = []
        for _, row in df.iterrows():
            feat = {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [float(row["Longitude"]), float(row["Latitude"])],
                },
                "properties": {},
            }
            for col in df.columns:
                if col in ("Latitude", "Longitude"):
                    continue
                val = row[col]
                # Replace NaN/inf with None to ensure valid JSON (allow_nan=False)
                if isinstance(val, float) and (pd.isna(val) or not np.isfinite(val)):
                    feat["properties"][col] = None
                else:
                    feat["properties"][col] = val
            features.append(feat)

        import json
        geojson = {"type": "FeatureCollection", "features": features}
        out_path.write_text(json.dumps(geojson, allow_nan=False), encoding="utf-8")
        logger.info("GeoJSON saved: %s (%d features)", out_path.name, len(features))
        return out_path
    except Exception as exc:
        logger.warning("GeoJSON export failed: %s", exc)
        return None


def _export_shapefile(df: pd.DataFrame, out_path: Path) -> Optional[Path]:
    """Export DataFrame to ESRI Shapefile using geopandas."""
    try:
        import geopandas as gpd
        from shapely.geometry import Point

        geometry = [Point(row["Longitude"], row["Latitude"]) for _, row in df.iterrows()]
        gdf      = gpd.GeoDataFrame(df, geometry=geometry, crs="EPSG:4326")
        gdf.to_file(out_path, driver="ESRI Shapefile")
        logger.info("Shapefile saved: %s", out_path.name)
        return out_path
    except Exception as exc:
        logger.warning("Shapefile export failed (geopandas may not be installed): %s", exc)
        return None


# ── CLI helper ────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import json

    def _cb(msg, pct):
        print(f"  [{pct:3d}%] {msg}")

    r = extract_features(progress_cb=_cb)
    print(json.dumps(
        {k: v for k, v in r.items() if k not in ("preview",)},
        indent=2, default=str
    ))
