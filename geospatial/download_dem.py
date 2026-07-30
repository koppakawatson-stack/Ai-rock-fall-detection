"""
download_dem.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – SRTM Digital Elevation Model Download Module

Downloads the SRTM 30m DEM from Google Earth Engine (USGS/SRTMGL1_003)
for the Gevra Open Cast Mine AOI.

Workflow
--------
1. Load SRTM DEM from GEE collection USGS/SRTMGL1_003
2. Clip to AOI bounding box
3. Download as GeoTIFF via getDownloadURL()
4. Compute elevation statistics (min, max, mean, std)
5. Generate coloured preview PNG
6. Return metadata

Usage
-----
    from download_dem import download_srtm_dem
    result = download_srtm_dem(lat=22.3385, lon=82.6743, radius_km=5)
"""

import logging
from pathlib import Path
from typing import Any, Callable, Dict, Optional

import numpy as np
import ee

from utils import (
    DEM_DIR, PREVIEW_DIR,
    build_ee_geometry, build_bbox,
    download_url_to_file, raster_to_png,
    human_size,
)

logger = logging.getLogger("geoshield.dem")

# ── Constants ─────────────────────────────────────────────────────────────────
DEFAULT_LAT       = 22.3385
DEFAULT_LON       = 82.6743
DEFAULT_RADIUS_KM = 5.0
GEE_PROJECT       = "geoshield-ai-platform"
SRTM_COLLECTION   = "USGS/SRTMGL1_003"      # 30 m SRTM v3


def download_srtm_dem(
    lat:         float = DEFAULT_LAT,
    lon:         float = DEFAULT_LON,
    radius_km:   float = DEFAULT_RADIUS_KM,
    project_id:  str   = GEE_PROJECT,
    progress_cb: Optional[Callable[[str, int], None]] = None,
) -> Dict[str, Any]:
    """
    Download SRTM DEM clipped to AOI.

    Parameters
    ----------
    lat, lon      : AOI centre (decimal degrees)
    radius_km     : AOI half-width (default 5 km)
    project_id    : GEE Cloud project ID
    progress_cb   : Optional callback(message, percent)

    Returns
    -------
    dict with keys: success, file, preview_png, stats, metadata, error
    """

    def _progress(msg: str, pct: int):
        logger.info("[%d%%] %s", pct, msg)
        if progress_cb:
            progress_cb(msg, pct)

    result: Dict[str, Any] = {
        "success":     False,
        "file":        None,
        "preview_png": None,
        "stats":       {},
        "metadata":    {},
        "error":       None,
    }

    try:
        # ── 1. Initialise GEE ────────────────────────────────────────────────
        _progress("Connecting to Google Earth Engine…", 5)
        try:
            ee.Initialize(project=project_id)
        except Exception:
            ee.Authenticate(auth_mode="localhost")
            ee.Initialize(project=project_id)

        # ── 2. Load SRTM ─────────────────────────────────────────────────────
        _progress("Loading SRTM DEM (USGS/SRTMGL1_003) from GEE catalogue…", 15)
        aoi  = build_ee_geometry(lat, lon, radius_km)
        bbox = build_bbox(lat, lon, radius_km)

        srtm     = ee.Image(SRTM_COLLECTION)
        dem_clip = srtm.clip(aoi).select("elevation")

        # ── 3. Compute stats directly in GEE (fast) ──────────────────────────
        _progress("Computing elevation statistics on server…", 30)
        stats_dict = dem_clip.reduceRegion(
            reducer=ee.Reducer.minMax().combine(
                ee.Reducer.mean(), sharedInputs=True
            ).combine(
                ee.Reducer.stdDev(), sharedInputs=True
            ),
            geometry=aoi,
            scale=30,
            maxPixels=1e9,
        ).getInfo()

        elev_min  = round(stats_dict.get("elevation_min",  0.0), 2)
        elev_max  = round(stats_dict.get("elevation_max",  0.0), 2)
        elev_mean = round(stats_dict.get("elevation_mean", 0.0), 2)
        elev_std  = round(stats_dict.get("elevation_stdDev", 0.0), 2)

        _progress(
            f"Elevation stats → min: {elev_min} m | max: {elev_max} m | "
            f"mean: {elev_mean} m | std: {elev_std} m",
            45,
        )

        # ── 4. Get download URL ──────────────────────────────────────────────
        _progress("Generating GEE download URL for DEM…", 55)
        url = dem_clip.toInt16().getDownloadURL({
            "name":   "srtm_gevra_dem",
            "bands":  ["elevation"],
            "region": aoi,
            "scale":  30,          # 30 m native SRTM resolution
            "crs":    "EPSG:4326",
            "format": "GEO_TIFF",
        })

        # ── 5. Download ──────────────────────────────────────────────────────
        _progress("Downloading SRTM DEM GeoTIFF…", 65)
        out_path      = DEM_DIR / "srtm_gevra.tif"
        bytes_written = download_url_to_file(str(url), str(out_path))

        _progress(f"Saved {human_size(bytes_written)} → srtm_gevra.tif", 82)

        # ── 6. Generate preview ──────────────────────────────────────────────
        _progress("Generating DEM preview image…", 90)
        preview_path = raster_to_png(
            tif_path=str(out_path),
            output_name="dem_preview",
            layer_type="dem",
            width_px=512,
        )

        # ── 7. Verify downloaded file stats ──────────────────────────────────
        try:
            import rasterio
            with rasterio.open(out_path) as src:
                arr = src.read(1).astype(float)
                if src.nodata is not None:
                    arr[arr == src.nodata] = np.nan
                local_min  = float(np.nanmin(arr))
                local_max  = float(np.nanmax(arr))
                local_mean = float(np.nanmean(arr))
                crs_str    = str(src.crs)
                transform  = list(src.transform)
        except Exception:
            local_min, local_max, local_mean = elev_min, elev_max, elev_mean
            crs_str, transform = "EPSG:4326", []

        stats = {
            "min_elevation_m":  local_min,
            "max_elevation_m":  local_max,
            "mean_elevation_m": local_mean,
            "std_elevation_m":  elev_std,
            "range_m":          round(local_max - local_min, 2),
        }

        metadata = {
            "source":     "USGS SRTM GL1 v3 (30m)",
            "collection": SRTM_COLLECTION,
            "resolution": "30 m",
            "projection": crs_str,
            "file_name":  "srtm_gevra.tif",
            "file_size":  human_size(bytes_written),
            "file_path":  str(out_path),
            "aoi": {
                "lat_center": lat,
                "lon_center": lon,
                "radius_km":  radius_km,
                **bbox,
            },
        }

        result.update({
            "success":     True,
            "file":        str(out_path),
            "preview_png": preview_path,
            "stats":       stats,
            "metadata":    metadata,
        })

        _progress("✓ SRTM DEM download complete!", 100)

    except ee.EEException as exc:
        msg = f"Earth Engine error: {exc}"
        logger.error(msg)
        result["error"] = msg
    except Exception as exc:
        logger.exception("DEM download failed")
        result["error"] = str(exc)

    return result


# ── CLI helper ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import json, sys
    proj = sys.argv[1] if len(sys.argv) > 1 else GEE_PROJECT

    def _cb(msg, pct):
        print(f"  [{pct:3d}%] {msg}")

    r = download_srtm_dem(project_id=proj, progress_cb=_cb)
    print(json.dumps(r, indent=2, default=str))
