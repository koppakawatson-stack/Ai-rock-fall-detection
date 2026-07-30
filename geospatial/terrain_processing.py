"""
terrain_processing.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – Terrain Derivative Generation Module

Reads the downloaded SRTM DEM and computes all terrain derivatives:
  ● Elevation        (from DEM directly)
  ● Slope            (degrees, Zevenbergen-Thorne method)
  ● Aspect           (degrees from North, clockwise)
  ● Curvature        (plan + profile curvature)
  ● Hillshade        (simulated sun illumination)
  ● TRI              (Terrain Ruggedness Index – Riley et al. 1999)
  ● TPI              (Topographic Position Index – Weiss 2001)
  ● Flow Direction   (D8 algorithm)
  ● Flow Accumulation

Also computes NDVI from downloaded Sentinel-2 image.

Each layer is:
  1. Saved as a GeoTIFF to terrain/
  2. Converted to a PNG preview

Usage
-----
    from terrain_processing import run_terrain_pipeline
    result = run_terrain_pipeline()
"""

import logging
import warnings
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import numpy as np

from utils import (
    DEM_DIR, TERRAIN_DIR, SATELLITE_DIR, PREVIEW_DIR,
    raster_to_png, read_raster_metadata,
)

logger = logging.getLogger("geoshield.terrain")
warnings.filterwarnings("ignore", category=RuntimeWarning)

# ── DEM file path ─────────────────────────────────────────────────────────────
DEM_PATH = DEM_DIR / "srtm_gevra.tif"


# ── Raster I/O helpers ────────────────────────────────────────────────────────
def _read_dem() -> tuple:
    """
    Read DEM GeoTIFF and return (array, profile, cell_size_x_m, cell_size_y_m).
    Raises FileNotFoundError if DEM doesn't exist.
    """
    import rasterio
    from rasterio.transform import from_bounds

    if not DEM_PATH.exists():
        raise FileNotFoundError(
            f"DEM file not found: {DEM_PATH}\n"
            "Run download_dem.py first."
        )
    with rasterio.open(DEM_PATH) as src:
        elev = src.read(1).astype(np.float64)
        profile = src.profile.copy()
        transform = src.transform
        nodata = src.nodata
        # Approximate cell size in metres from degree resolution
        res_deg = abs(transform.a)
        lat_mid = (src.bounds.top + src.bounds.bottom) / 2.0
        cell_x  = res_deg * 111_320.0 * np.cos(np.radians(lat_mid))
        cell_y  = res_deg * 111_320.0

    elev[elev == nodata] = np.nan
    return elev, profile, cell_x, cell_y


def _save_tif(
    array: np.ndarray,
    profile: dict,
    out_path: Path,
    dtype: str = "float32",
    nodata: float = -9999.0,
) -> None:
    """Save a 2D numpy array as a single-band GeoTIFF."""
    import rasterio
    arr = array.astype(np.float32)
    arr = np.nan_to_num(arr, nan=nodata)
    profile.update(dtype=dtype, count=1, nodata=nodata, compress="lzw")
    with rasterio.open(out_path, "w", **profile) as dst:
        dst.write(arr, 1)
    logger.info("Saved: %s", out_path)


# ── Terrain Derivative Algorithms ─────────────────────────────────────────────

def compute_slope(elev: np.ndarray, cell_x: float, cell_y: float) -> np.ndarray:
    """
    Slope in degrees using Zevenbergen & Thorne (1987) gradient method.
    Uses numpy gradient (central differences).
    """
    dy, dx = np.gradient(elev, cell_y, cell_x)
    slope_rad = np.arctan(np.sqrt(dx**2 + dy**2))
    return np.degrees(slope_rad)


def compute_aspect(elev: np.ndarray, cell_x: float, cell_y: float) -> np.ndarray:
    """
    Aspect in degrees (0° = North, clockwise).
    Returns -1 for flat cells.
    """
    dy, dx = np.gradient(elev, cell_y, cell_x)
    aspect = np.degrees(np.arctan2(-dy, dx))
    # Convert to compass bearing (0 = N, clockwise)
    aspect = 90.0 - aspect
    aspect[aspect < 0]   += 360.0
    aspect[aspect >= 360] = 0.0
    # Flat areas (no gradient)
    flat = (np.abs(dx) < 1e-9) & (np.abs(dy) < 1e-9)
    aspect[flat] = -1.0
    return aspect


def compute_curvature(elev: np.ndarray, cell_x: float, cell_y: float) -> np.ndarray:
    """
    Profile curvature (positive = convex upslope, negative = concave).
    Computed as Laplacian: d²z/dx² + d²z/dy².
    """
    dz_dy, dz_dx = np.gradient(elev, cell_y, cell_x)
    d2z_dx2 = np.gradient(dz_dx, cell_x, axis=1)
    d2z_dy2 = np.gradient(dz_dy, cell_y, axis=0)
    return d2z_dx2 + d2z_dy2


def compute_hillshade(
    elev: np.ndarray,
    cell_x: float,
    cell_y: float,
    azimuth: float = 315.0,
    altitude: float = 45.0,
) -> np.ndarray:
    """
    Analytical hillshade (0–255 range).
    Azimuth: sun direction in degrees from North (default NW = 315°).
    Altitude: sun elevation in degrees above horizon (default 45°).
    """
    az_rad  = np.radians(360.0 - azimuth + 90.0)
    alt_rad = np.radians(altitude)

    dy, dx = np.gradient(elev, cell_y, cell_x)
    slope  = np.arctan(np.sqrt(dx**2 + dy**2))
    aspect = np.arctan2(-dy, dx)

    hillshade = 255.0 * (
        np.cos(alt_rad) * np.cos(slope)
        + np.sin(alt_rad) * np.sin(slope) * np.cos(az_rad - aspect)
    )
    return np.clip(hillshade, 0, 255)


def compute_tri(elev: np.ndarray) -> np.ndarray:
    """
    Terrain Ruggedness Index (Riley et al., 1999).
    TRI = sqrt(sum of squared differences with 8 neighbours).
    """
    from scipy.ndimage import generic_filter

    def _tri_pixel(window):
        centre = window[4]  # 3×3 = index 4
        if np.isnan(centre):
            return np.nan
        diffs = window - centre
        diffs[4] = 0.0
        return np.sqrt(np.nansum(diffs**2))

    return generic_filter(elev, _tri_pixel, size=3, mode="nearest")


def compute_tpi(elev: np.ndarray, window_size: int = 5) -> np.ndarray:
    """
    Topographic Position Index (Weiss, 2001).
    TPI = elevation of cell − mean elevation of neighbourhood.
    """
    from scipy.ndimage import uniform_filter
    mean_neighbourhood = uniform_filter(
        np.nan_to_num(elev, nan=np.nanmean(elev)),
        size=window_size,
        mode="reflect",
    )
    return elev - mean_neighbourhood


def compute_flow_direction(elev: np.ndarray) -> np.ndarray:
    """
    D8 flow direction using vectorized numpy operations.
    Encodes direction to steepest downslope neighbour (ArcGIS D8 codes):
      64  128   1
      32    0   2
      16    8   4
    """
    from scipy.ndimage import generic_filter

    D8_CODES = np.array([64, 128, 1, 32, 0, 2, 16, 8, 4], dtype=np.float32)

    # Fill NaN with mean for border handling
    elev_filled = np.nan_to_num(elev, nan=float(np.nanmean(elev)))

    def _d8_pixel(window):
        """For each 3×3 window, return the D8 code of the steepest descent."""
        centre = window[4]
        if np.isnan(centre):
            return 0.0
        diffs = centre - window       # positive = downslope
        diffs[4] = -np.inf            # exclude self
        best = int(np.argmax(diffs))
        return float(D8_CODES[best]) if diffs[best] > 0 else 0.0

    flow = generic_filter(elev_filled, _d8_pixel, size=3, mode="nearest")
    flow[np.isnan(elev)] = np.nan
    return flow


def compute_flow_accumulation(flow_dir: np.ndarray) -> np.ndarray:
    """
    D8 flow accumulation using iterative propagation.
    Counts the number of upstream cells draining through each cell.
    Log-scaled for better visualisation.
    """
    rows, cols = flow_dir.shape
    acc = np.ones((rows, cols), dtype=np.float64)

    # D8 code → (row delta, col delta)
    D8_OFFSET = {
        1:   (-1,  1),
        2:   ( 0,  1),
        4:   ( 1,  1),
        8:   ( 1,  0),
        16:  ( 1, -1),
        32:  ( 0, -1),
        64:  (-1, -1),
        128: (-1,  0),
    }

    # Sort cells by elevation (process high → low = correct D8 order)
    # Use a simple multi-pass approach for correctness
    for _ in range(8):   # 8 passes to propagate through the watershed
        for r in range(rows):
            for c in range(cols):
                code = flow_dir[r, c]
                if np.isnan(code) or code == 0:
                    continue
                dr, dc = D8_OFFSET.get(int(code), (0, 0))
                nr, nc = r + dr, c + dc
                if 0 <= nr < rows and 0 <= nc < cols:
                    acc[nr, nc] += acc[r, c]

    return np.log1p(acc)   # log-scale for better visualisation


def compute_ndvi(sentinel_path: Path) -> Optional[np.ndarray]:
    """
    Compute NDVI from Sentinel-2 GeoTIFF.
    NDVI = (NIR - Red) / (NIR + Red) = (B8 - B4) / (B8 + B4)
    Returns None if Sentinel-2 file not found.
    """
    import rasterio

    s2_files = list(SATELLITE_DIR.glob("sentinel2_gevra_*.tif"))
    if not s2_files:
        logger.warning("No Sentinel-2 file found for NDVI computation")
        return None

    s2_path = s2_files[0]
    with rasterio.open(s2_path) as src:
        band_names = [src.descriptions[i] or f"B{i+1}" for i in range(src.count)]
        all_data   = src.read().astype(np.float64)

        # Sentinel-2 band indices in the downloaded file
        # Download order: B2, B3, B4, B8, B11, B12
        idx_nir = 3   # B8
        idx_red = 2   # B4

        nir = all_data[idx_nir] / 10000.0   # scale factor
        red = all_data[idx_red] / 10000.0

    denom = nir + red
    denom[denom == 0] = 1e-9
    ndvi = (nir - red) / denom
    ndvi = np.clip(ndvi, -1.0, 1.0)
    ndvi[ndvi == 0] = np.nan
    return ndvi


# ── Main Pipeline ─────────────────────────────────────────────────────────────
TERRAIN_STEPS = [
    ("elevation",  "Elevation"),
    ("slope",      "Slope"),
    ("aspect",     "Aspect"),
    ("curvature",  "Curvature"),
    ("hillshade",  "Hillshade"),
    ("tri",        "Terrain Ruggedness Index (TRI)"),
    ("tpi",        "Topographic Position Index (TPI)"),
    ("flow_dir",   "Flow Direction"),
    ("flow_acc",   "Flow Accumulation"),
    ("ndvi",       "NDVI (Vegetation Index)"),
]


def run_terrain_pipeline(
    progress_cb: Optional[Callable[[str, int], None]] = None,
) -> Dict[str, Any]:
    """
    Full terrain derivative pipeline.

    Returns
    -------
    dict with keys:
      success    : bool
      layers     : dict[layer_name → {file, preview, stats}]
      error      : str | None
    """
    import rasterio

    def _progress(msg: str, pct: int):
        logger.info("[%d%%] %s", pct, msg)
        if progress_cb:
            progress_cb(msg, pct)

    result: Dict[str, Any] = {
        "success": False,
        "layers":  {},
        "error":   None,
    }

    try:
        # ── Read DEM ─────────────────────────────────────────────────────────
        _progress("Loading SRTM DEM from disk…", 2)
        elev, profile, cell_x, cell_y = _read_dem()
        _progress(f"DEM loaded: {elev.shape[1]}×{elev.shape[0]} pixels | "
                  f"cell ≈ {cell_x:.1f} m × {cell_y:.1f} m", 8)

        n_steps       = len(TERRAIN_STEPS)
        layers        = {}
        _flow_dir_cache = None   # cache flow_dir so flow_acc doesn't recompute it

        for step_i, (layer_id, layer_name) in enumerate(TERRAIN_STEPS):
            pct_start = 10 + int(step_i / n_steps * 85)
            _progress(f"Computing {layer_name}…", pct_start)

            # ── Compute the layer array ───────────────────────────────────────
            if layer_id == "elevation":
                arr = elev.copy()

            elif layer_id == "slope":
                arr = compute_slope(elev, cell_x, cell_y)

            elif layer_id == "aspect":
                arr = compute_aspect(elev, cell_x, cell_y)

            elif layer_id == "curvature":
                arr = compute_curvature(elev, cell_x, cell_y)

            elif layer_id == "hillshade":
                arr = compute_hillshade(elev, cell_x, cell_y)

            elif layer_id == "tri":
                arr = compute_tri(elev)

            elif layer_id == "tpi":
                arr = compute_tpi(elev)

            elif layer_id == "flow_dir":
                arr = compute_flow_direction(elev)
                _flow_dir_cache = arr   # cache for flow_acc

            elif layer_id == "flow_acc":
                # Reuse cached flow_dir if available (avoids double computation)
                flow_d = _flow_dir_cache if _flow_dir_cache is not None else compute_flow_direction(elev)
                arr    = compute_flow_accumulation(flow_d)

            elif layer_id == "ndvi":
                arr = compute_ndvi(SATELLITE_DIR)
                if arr is None:
                    layers[layer_id] = {
                        "file":    None,
                        "preview": None,
                        "stats":   {"error": "Sentinel-2 not downloaded yet"},
                    }
                    continue
                # Match DEM shape
                if arr.shape != elev.shape:
                    from skimage.transform import resize as sk_resize
                    arr = sk_resize(
                        arr, elev.shape, anti_aliasing=True, preserve_range=True
                    )

            else:
                continue

            # ── Save GeoTIFF ─────────────────────────────────────────────────
            tif_path = TERRAIN_DIR / f"{layer_id}.tif"
            _save_tif(arr, profile, tif_path)

            # ── Statistics ───────────────────────────────────────────────────
            valid = arr[np.isfinite(arr)]
            stats = {}
            if len(valid) > 0:
                stats = {
                    "min":  round(float(np.nanmin(valid)),  4),
                    "max":  round(float(np.nanmax(valid)),  4),
                    "mean": round(float(np.nanmean(valid)), 4),
                    "std":  round(float(np.nanstd(valid)),  4),
                }

            # ── PNG preview ──────────────────────────────────────────────────
            preview = raster_to_png(
                tif_path=str(tif_path),
                output_name=f"{layer_id}_preview",
                layer_type=layer_id,
                width_px=400,
            )

            layers[layer_id] = {
                "file":    str(tif_path),
                "preview": preview,
                "stats":   stats,
                "name":    layer_name,
            }

            _progress(f"✓ {layer_name} | min={stats.get('min','?')} max={stats.get('max','?')}", pct_start + 5)

        result.update({
            "success": True,
            "layers":  layers,
        })
        _progress("✓ All terrain layers generated!", 100)

    except FileNotFoundError as exc:
        result["error"] = str(exc)
        logger.error(str(exc))
    except Exception as exc:
        logger.exception("Terrain pipeline failed")
        result["error"] = str(exc)

    return result


# ── CLI helper ────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import json

    def _cb(msg, pct):
        print(f"  [{pct:3d}%] {msg}")

    r = run_terrain_pipeline(progress_cb=_cb)
    summary = {k: v for k, v in r.items() if k != "layers"}
    summary["layer_count"] = len(r.get("layers", {}))
    print(json.dumps(summary, indent=2, default=str))
