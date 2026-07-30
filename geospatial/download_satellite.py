"""
download_satellite.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – Sentinel-2 Satellite Data Download Module

Downloads the latest Sentinel-2 SR (Surface Reflectance) imagery for the
Gevra Open Cast Mine AOI via Google Earth Engine.

Workflow
--------
1. Filter COPERNICUS/S2_SR_HARMONIZED by date range, cloud cover, and AOI
2. Select least-cloudy image
3. Export bands: B2 (Blue), B3 (Green), B4 (Red), B8 (NIR), B11, B12 (SWIR)
4. Download via getDownloadURL() → local GeoTIFF
5. Generate RGB preview PNG
6. Return full metadata

Usage
-----
    from download_satellite import download_sentinel2
    result = download_sentinel2(lat=22.3385, lon=82.6743, radius_km=5)
"""

import logging
import re
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Dict, Optional

import ee

from utils import (
    BASE_DIR, SATELLITE_DIR, PREVIEW_DIR,
    build_ee_geometry, build_bbox,
    download_url_to_file, raster_to_png,
    human_size,
)

logger = logging.getLogger("geoshield.satellite")

# ── Study area constants ─────────────────────────────────────────────────────
DEFAULT_LAT       = 22.3385
DEFAULT_LON       = 82.6743
DEFAULT_RADIUS_KM = 5.0
GEE_PROJECT       = "geoshield-ai-platform"

# Sentinel-2 bands to download
S2_BANDS = {
    "B2":  "Blue (490 nm)",
    "B3":  "Green (560 nm)",
    "B4":  "Red (665 nm)",
    "B8":  "NIR (842 nm)",
    "B11": "SWIR1 (1610 nm)",
    "B12": "SWIR2 (2190 nm)",
}


# ── Main function ─────────────────────────────────────────────────────────────
def download_sentinel2(
    lat:        float = DEFAULT_LAT,
    lon:        float = DEFAULT_LON,
    radius_km:  float = DEFAULT_RADIUS_KM,
    date_from:  Optional[str] = None,
    date_to:    Optional[str] = None,
    cloud_max:  float = 10.0,
    project_id: str   = GEE_PROJECT,
    progress_cb: Optional[Callable[[str, int], None]] = None,
) -> Dict[str, Any]:
    """
    Download latest Sentinel-2 imagery for the AOI.

    Parameters
    ----------
    lat, lon      : AOI centre coordinates
    radius_km     : Half-width of square AOI in km
    date_from     : ISO date string, e.g. "2024-01-01" (default: 6 months ago)
    date_to       : ISO date string, e.g. "2024-06-30" (default: today)
    cloud_max     : Maximum cloud cover percentage (default: 10%)
    project_id    : GEE project ID
    progress_cb   : Optional callback(message: str, percent: int)

    Returns
    -------
    dict with keys: success, file, metadata, preview_png, error
    """

    def _progress(msg: str, pct: int):
        logger.info("[%d%%] %s", pct, msg)
        if progress_cb:
            progress_cb(msg, pct)

    result: Dict[str, Any] = {
        "success":     False,
        "file":        None,
        "preview_png": None,
        "metadata":    {},
        "error":       None,
    }

    try:
        # ── 1. Initialise GEE ────────────────────────────────────────────────
        _progress("Initialising Google Earth Engine…", 2)
        try:
            ee.Initialize(project=project_id)
        except Exception:
            ee.Authenticate(auth_mode="localhost")
            ee.Initialize(project=project_id)

        # ── 2. Build date range ──────────────────────────────────────────────
        today = datetime.utcnow()
        if date_to is None:
            date_to = today.strftime("%Y-%m-%d")
        if date_from is None:
            date_from = (today - timedelta(days=180)).strftime("%Y-%m-%d")

        _progress(f"Searching Sentinel-2 archive ({date_from} → {date_to}, cloud < {cloud_max}%)…", 8)

        # ── 3. Query image collection ────────────────────────────────────────
        aoi = build_ee_geometry(lat, lon, radius_km)

        collection = (
            ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
            .filterBounds(aoi)
            .filterDate(date_from, date_to)
            .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", cloud_max))
            .select(list(S2_BANDS.keys()))
            .sort("CLOUDY_PIXEL_PERCENTAGE")  # least cloudy first
        )

        size = collection.size().getInfo()
        _progress(f"Found {size} qualifying Sentinel-2 scenes", 15)

        if size == 0:
            # Relax cloud cover and try again
            _progress(f"No scenes with < {cloud_max}% cloud. Relaxing to 30%…", 16)
            collection = (
                ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
                .filterBounds(aoi)
                .filterDate(date_from, date_to)
                .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 30.0))
                .select(list(S2_BANDS.keys()))
                .sort("CLOUDY_PIXEL_PERCENTAGE")
            )
            size = collection.size().getInfo()
            if size == 0:
                raise RuntimeError(
                    "No Sentinel-2 imagery found for this AOI and date range. "
                    "Try extending the date range or increasing cloud cover limit."
                )

        # ── 4. Select best image ─────────────────────────────────────────────
        image = collection.first()

        # Extract image metadata
        props      = image.toDictionary().getInfo()
        acq_date   = props.get("DATATAKE_IDENTIFIER", "")[:8]  # YYYYMMDD
        cloud_pct  = round(props.get("CLOUDY_PIXEL_PERCENTAGE", 0.0), 2)
        satellite  = props.get("SPACECRAFT_NAME", "Sentinel-2")
        product_id = props.get("PRODUCT_ID", "S2_unknown")
        mgrs_tile  = props.get("MGRS_TILE", "")

        # Format date nicely
        try:
            acq_dt  = datetime.strptime(acq_date, "%Y%m%d")
            acq_str = acq_dt.strftime("%Y-%m-%d")
        except Exception:
            acq_str = acq_date or "Unknown"

        _progress(f"Selected image: {product_id} | Date: {acq_str} | Cloud: {cloud_pct}%", 25)

        # ── 5. Clip and prepare for download ─────────────────────────────────
        clipped = image.clip(aoi)
        bbox    = build_bbox(lat, lon, radius_km)

        _progress("Generating signed download URL from GEE…", 40)

        # Scale Sentinel-2 reflectance (0-10000) to 0-65535 uint16
        download_image = clipped.toUint16()

        url = download_image.getDownloadURL({
            "name":   f"sentinel2_gevra_{acq_date}",
            "bands":  list(S2_BANDS.keys()),
            "region": aoi,
            "scale":  10,           # 10 m native resolution
            "crs":    "EPSG:4326",
            "format": "GEO_TIFF",
        })

        _progress("Downloading Sentinel-2 GeoTIFF…", 50)

        # ── 6. Download file ─────────────────────────────────────────────────
        out_filename = f"sentinel2_gevra_{acq_date}.tif"
        out_path     = SATELLITE_DIR / out_filename
        bytes_written = download_url_to_file(str(url), str(out_path))

        _progress(f"Saved {human_size(bytes_written)} → {out_filename}", 80)

        # ── 7. Generate RGB preview ──────────────────────────────────────────
        _progress("Generating preview image…", 88)
        preview_path = raster_to_png(
            tif_path=str(out_path),
            output_name="sentinel2_preview",
            layer_type="rgb",
            width_px=512,
        )

        # ── 8. Build metadata response ───────────────────────────────────────
        _progress("Extracting metadata…", 95)

        metadata = {
            "satellite":        satellite,
            "product_id":       product_id,
            "acquisition_date": acq_str,
            "cloud_coverage":   f"{cloud_pct}%",
            "mgrs_tile":        mgrs_tile,
            "bands":            list(S2_BANDS.keys()),
            "band_descriptions": S2_BANDS,
            "resolution":       "10 m",
            "projection":       "EPSG:4326",
            "aoi": {
                "lat_center": lat,
                "lon_center": lon,
                "radius_km":  radius_km,
                **bbox,
            },
            "file_name":        out_filename,
            "file_size":        human_size(bytes_written),
            "file_path":        str(out_path),
        }

        result.update({
            "success":     True,
            "file":        str(out_path),
            "preview_png": preview_path,
            "metadata":    metadata,
        })

        _progress("✓ Sentinel-2 download complete!", 100)

    except ee.EEException as exc:
        msg = f"Earth Engine error: {exc}"
        logger.error(msg)
        result["error"] = msg
    except Exception as exc:
        logger.exception("Sentinel-2 download failed")
        result["error"] = str(exc)

    return result


# ── CLI helper ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import json, sys
    proj = sys.argv[1] if len(sys.argv) > 1 else GEE_PROJECT

    def _cb(msg, pct):
        print(f"  [{pct:3d}%] {msg}")

    r = download_sentinel2(project_id=proj, progress_cb=_cb)
    print(json.dumps(
        {k: v for k, v in r.items() if k != "preview_png"},
        indent=2, default=str
    ))
