"""
utils.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – Shared Utility Functions

Provides:
  - AOI bounding box / GEE geometry builder
  - GeoTIFF metadata reader
  - PNG preview image generator from raster
  - Progress message formatting
  - Directory management helpers
"""

import io
import logging
import math
from pathlib import Path
from typing import Dict, Any, Tuple, Optional

import numpy as np

logger = logging.getLogger("geoshield.utils")

# ── Project root paths ───────────────────────────────────────────────────────
BASE_DIR     = Path(__file__).parent.parent
SATELLITE_DIR = BASE_DIR / "satellite"
DEM_DIR      = BASE_DIR / "dem"
TERRAIN_DIR  = BASE_DIR / "terrain"
DATASET_DIR  = BASE_DIR / "datasets"
PREVIEW_DIR  = BASE_DIR / "geospatial" / "previews"

for _d in [SATELLITE_DIR, DEM_DIR, TERRAIN_DIR, DATASET_DIR, PREVIEW_DIR]:
    _d.mkdir(parents=True, exist_ok=True)


# ── AOI Helpers ──────────────────────────────────────────────────────────────
def km_to_degrees(km: float, lat: float = 22.3385) -> float:
    """Convert kilometres to approximate decimal degrees at given latitude."""
    lat_deg  = km / 111.0
    lon_deg  = km / (111.0 * math.cos(math.radians(lat)))
    return max(lat_deg, lon_deg)


def build_bbox(lat: float, lon: float, radius_km: float = 5.0) -> Dict[str, float]:
    """Return bounding box dict for a circular AOI."""
    delta_lat = radius_km / 111.0
    delta_lon = radius_km / (111.0 * math.cos(math.radians(lat)))
    return {
        "min_lat": lat - delta_lat,
        "max_lat": lat + delta_lat,
        "min_lon": lon - delta_lon,
        "max_lon": lon + delta_lon,
    }


def build_ee_geometry(lat: float, lon: float, radius_km: float = 5.0):
    """Build a GEE ee.Geometry.Rectangle for the AOI."""
    import ee
    bbox = build_bbox(lat, lon, radius_km)
    return ee.Geometry.Rectangle(
        [bbox["min_lon"], bbox["min_lat"], bbox["max_lon"], bbox["max_lat"]],
        proj="EPSG:4326",
        evenOdd=True,
    )


# ── Raster Metadata ──────────────────────────────────────────────────────────
def read_raster_metadata(tif_path: str) -> Dict[str, Any]:
    """Read metadata from a GeoTIFF file using rasterio."""
    import rasterio
    path = Path(tif_path)
    if not path.exists():
        return {"error": f"File not found: {tif_path}"}
    with rasterio.open(path) as src:
        arr = src.read(1, masked=True)
        valid = arr.compressed() if hasattr(arr, "compressed") else arr.flatten()
        valid = valid[np.isfinite(valid)]
        return {
            "file":        path.name,
            "width":       src.width,
            "height":      src.height,
            "bands":       src.count,
            "crs":         str(src.crs),
            "transform":   list(src.transform),
            "bounds":      list(src.bounds),
            "dtype":       str(src.dtypes[0]),
            "nodata":      src.nodata,
            "min":         float(np.nanmin(valid)) if len(valid) > 0 else None,
            "max":         float(np.nanmax(valid)) if len(valid) > 0 else None,
            "mean":        float(np.nanmean(valid)) if len(valid) > 0 else None,
            "std":         float(np.nanstd(valid)) if len(valid) > 0 else None,
            "size_mb":     round(path.stat().st_size / 1_048_576, 2),
        }


# ── PNG Preview Generator ────────────────────────────────────────────────────
COLORMAPS = {
    "rgb":        None,          # handled separately
    "elevation":  "terrain",
    "slope":      "RdYlGn_r",
    "aspect":     "hsv",
    "curvature":  "bwr",
    "hillshade":  "gray",
    "tri":        "hot",
    "tpi":        "RdBu",
    "flow_dir":   "tab10",
    "flow_acc":   "Blues",
    "ndvi":       "RdYlGn",
    "dem":        "terrain",
}


def raster_to_png(
    tif_path: str,
    output_name: str,
    layer_type: str = "elevation",
    width_px: int = 400,
) -> Optional[str]:
    """
    Convert a GeoTIFF band to a coloured PNG preview.

    Parameters
    ----------
    tif_path    : str  – Path to the source GeoTIFF
    output_name : str  – Filename for the PNG (without extension)
    layer_type  : str  – Key in COLORMAPS dict
    width_px    : int  – Output pixel width (height proportional)

    Returns
    -------
    str  – Absolute path to the generated PNG, or None on error
    """
    try:
        import rasterio
        from rasterio.enums import Resampling
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        import matplotlib.colors as mcolors
        from PIL import Image

        path = Path(tif_path)
        if not path.exists():
            logger.warning("raster_to_png: file not found %s", tif_path)
            return None

        nodata_val  = None
        band_count  = 0
        with rasterio.open(path) as src:
            # Downsample for preview
            scale  = width_px / src.width
            h_px   = int(src.height * scale)
            data   = src.read(
                out_shape=(src.count, h_px, width_px),
                resampling=Resampling.bilinear,
            )
            nodata_val = src.nodata   # cache before closing
            band_count = src.count    # cache before closing

        if band_count >= 3 and layer_type == "rgb":
            # True-colour composite
            rgb = np.stack([data[0], data[1], data[2]], axis=-1)
            rgb = rgb.astype(float)
            p2, p98 = np.percentile(rgb[rgb > 0], (2, 98))
            rgb = np.clip((rgb - p2) / (p98 - p2 + 1e-9), 0, 1)
            img_arr = (rgb * 255).astype(np.uint8)
        else:
            band = data[0].astype(float)
            ndata = nodata_val if nodata_val is not None else -9999
            band[band == ndata] = np.nan

            # Normalise to [0, 1]
            vmin = np.nanpercentile(band, 2)
            vmax = np.nanpercentile(band, 98)
            norm_band = np.clip((band - vmin) / (vmax - vmin + 1e-9), 0, 1)

            cmap_name = COLORMAPS.get(layer_type, "viridis")
            cmap = plt.get_cmap(cmap_name)
            rgba = cmap(norm_band)  # H×W×4
            rgba[np.isnan(band)] = [0.1, 0.1, 0.15, 1.0]  # dark bg for nodata
            img_arr = (rgba[:, :, :3] * 255).astype(np.uint8)

        out_path = PREVIEW_DIR / f"{output_name}.png"
        Image.fromarray(img_arr).save(out_path)
        logger.info("Preview saved: %s", out_path)
        return str(out_path)

    except Exception as exc:
        logger.exception("raster_to_png failed for %s: %s", tif_path, exc)
        return None


# ── Download Helper ──────────────────────────────────────────────────────────
def download_url_to_file(url: str, dest_path: str, chunk_size: int = 1024 * 1024) -> int:
    """
    Stream-download a URL to a local file.

    Returns
    -------
    int  – Total bytes written
    """
    import requests
    dest = Path(dest_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    total = 0
    with requests.get(url, stream=True, timeout=300) as resp:
        resp.raise_for_status()
        with open(dest, "wb") as f:
            for chunk in resp.iter_content(chunk_size=chunk_size):
                if chunk:
                    f.write(chunk)
                    total += len(chunk)
    logger.info("Downloaded %d bytes → %s", total, dest_path)
    return total


# ── Coordinate helpers ───────────────────────────────────────────────────────
def latlon_grid(
    lat_center: float,
    lon_center: float,
    radius_km: float,
    step_meters: float = 10.0,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Generate a grid of lat/lon coordinates within the AOI.
    Used as fallback when pixel coordinates cannot be inferred from transform.
    """
    delta_lat = radius_km / 111.0
    delta_lon = radius_km / (111.0 * math.cos(math.radians(lat_center)))
    step_lat  = step_meters / 111_000.0
    step_lon  = step_meters / (111_000.0 * math.cos(math.radians(lat_center)))
    lats = np.arange(lat_center - delta_lat, lat_center + delta_lat, step_lat)
    lons = np.arange(lon_center - delta_lon, lon_center + delta_lon, step_lon)
    return np.meshgrid(lons, lats)


# ── Misc ─────────────────────────────────────────────────────────────────────
def human_size(n_bytes: int) -> str:
    """Convert bytes to human-readable string."""
    for unit in ["B", "KB", "MB", "GB"]:
        if n_bytes < 1024:
            return f"{n_bytes:.1f} {unit}"
        n_bytes /= 1024
    return f"{n_bytes:.1f} TB"
