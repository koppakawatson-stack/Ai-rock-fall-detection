"""
weather.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – Weather Data Download Module (NASA POWER API)

Uses the NASA POWER (Prediction Of Worldwide Energy Resources) API to fetch
meteorological data for the Gevra Open Cast Mine location.

NASA POWER API is FREE and requires NO authentication.
Documentation: https://power.larc.nasa.gov/

Parameters fetched
------------------
  PRECTOTCORR  – Precipitation corrected (mm/day)
  T2M          – Temperature at 2m (°C)
  RH2M         – Relative humidity at 2m (%)
  WS2M         – Wind speed at 2m (m/s)
  PS           – Surface pressure (kPa)

Usage
-----
    from weather import fetch_weather_data
    result = fetch_weather_data(lat=22.3385, lon=82.6743)
"""

import logging
from datetime import datetime, timedelta
from typing import Any, Callable, Dict, List, Optional

import requests
import numpy as np

logger = logging.getLogger("geoshield.weather")

# ── Constants ─────────────────────────────────────────────────────────────────
NASA_POWER_URL  = "https://power.larc.nasa.gov/api/temporal/daily/point"
DEFAULT_LAT     = 22.3385
DEFAULT_LON     = 82.6743
REQUEST_TIMEOUT = 90  # seconds — NASA POWER can be slow for 365-day queries

PARAMETERS = {
    "PRECTOTCORR": "Rainfall (mm/day)",
    "T2M":         "Temperature at 2m (°C)",
    "RH2M":        "Relative Humidity at 2m (%)",
    "WS2M":        "Wind Speed at 2m (m/s)",
    "PS":          "Surface Pressure (kPa)",
}


def _nasa_power_request(
    lat: float,
    lon: float,
    date_from: str,
    date_to: str,
    params: List[str],
) -> Dict[str, Any]:
    """
    Call the NASA POWER API for a single point and return the JSON response.
    """
    payload = {
        "parameters":  ",".join(params),
        "community":   "RE",
        "longitude":   lon,
        "latitude":    lat,
        "start":       date_from.replace("-", ""),  # YYYYMMDD
        "end":         date_to.replace("-", ""),
        "format":      "JSON",
    }

    logger.info("Calling NASA POWER API: lat=%s lon=%s %s→%s", lat, lon, date_from, date_to)
    resp = requests.get(NASA_POWER_URL, params=payload, timeout=REQUEST_TIMEOUT)
    resp.raise_for_status()
    return resp.json()


def _summarise_series(values: List[float]) -> Dict[str, float]:
    """Compute descriptive statistics for a time series."""
    arr = np.array([v for v in values if v is not None and v != -999.0])
    if len(arr) == 0:
        return {"min": None, "max": None, "mean": None, "std": None, "sum": None}
    return {
        "min":  round(float(np.nanmin(arr)),  3),
        "max":  round(float(np.nanmax(arr)),  3),
        "mean": round(float(np.nanmean(arr)), 3),
        "std":  round(float(np.nanstd(arr)),  3),
        "sum":  round(float(np.nansum(arr)),  3),
    }


def fetch_weather_data(
    lat:         float = DEFAULT_LAT,
    lon:         float = DEFAULT_LON,
    days:        int   = 365,          # last N days of daily data
    progress_cb: Optional[Callable[[str, int], None]] = None,
) -> Dict[str, Any]:
    """
    Fetch weather data from NASA POWER API for the mine location.

    Parameters
    ----------
    lat, lon    : Coordinates of the mine
    days        : How many days of history to fetch (default: 365)
    progress_cb : Optional callback(message, percent)

    Returns
    -------
    dict with keys:
      success       : bool
      daily         : dict[parameter → {dates, values}]
      monthly_avg   : dict[parameter → monthly mean values]
      summary       : dict[parameter → {min, max, mean, std}]
      metadata      : dict
      error         : str | None
    """

    def _progress(msg: str, pct: int):
        logger.info("[%d%%] %s", pct, msg)
        if progress_cb:
            progress_cb(msg, pct)

    result: Dict[str, Any] = {
        "success":     False,
        "daily":       {},
        "monthly_avg": {},
        "summary":     {},
        "metadata":    {},
        "error":       None,
    }

    try:
        today     = datetime.utcnow()
        date_to   = today.strftime("%Y-%m-%d")
        date_from = (today - timedelta(days=days)).strftime("%Y-%m-%d")

        _progress(f"Connecting to NASA POWER API ({date_from} → {date_to})…", 5)

        # ── Fetch all parameters in one request ──────────────────────────────
        _progress("Downloading meteorological data…", 20)
        raw = _nasa_power_request(
            lat=lat, lon=lon,
            date_from=date_from, date_to=date_to,
            params=list(PARAMETERS.keys()),
        )

        _progress("Parsing response data…", 55)

        param_data = raw.get("properties", {}).get("parameter", {})

        daily       = {}
        monthly_avg = {}
        summary     = {}

        for param_key, param_label in PARAMETERS.items():
            if param_key not in param_data:
                continue

            # NASA POWER returns {YYYYMMDD: value, ...}
            ts = param_data[param_key]
            dates  = sorted(ts.keys())
            values = [ts[d] for d in dates]

            # Replace NASA fill value (-999) with NaN
            values_clean = [
                None if v == -999.0 else round(float(v), 4)
                for v in values
            ]

            daily[param_key] = {
                "label":  param_label,
                "unit":   _unit_for(param_key),
                "dates":  dates,
                "values": values_clean,
            }

            # Monthly averages
            monthly = {}
            for date_str, val in zip(dates, values_clean):
                if val is None:
                    continue
                month_key = date_str[:6]   # YYYYMM
                monthly.setdefault(month_key, []).append(val)
            monthly_avg[param_key] = {
                mo: round(float(np.mean(vals)), 3)
                for mo, vals in monthly.items()
            }

            # Overall statistics
            summary[param_key] = {
                "label": param_label,
                **_summarise_series([v for v in values_clean if v is not None]),
            }

        _progress("Computing weather summaries…", 80)

        metadata = {
            "source":     "NASA POWER API (MERRA-2 reanalysis)",
            "url":        NASA_POWER_URL,
            "location":   {"lat": lat, "lon": lon},
            "date_range": {"from": date_from, "to": date_to},
            "days":       days,
            "parameters": PARAMETERS,
        }

        result.update({
            "success":     True,
            "daily":       daily,
            "monthly_avg": monthly_avg,
            "summary":     summary,
            "metadata":    metadata,
        })

        _progress("✓ Weather data fetched successfully!", 100)

    except requests.HTTPError as exc:
        result["error"] = f"NASA POWER API HTTP error: {exc}"
        logger.error(result["error"])
    except requests.Timeout:
        result["error"] = "NASA POWER API request timed out"
        logger.error(result["error"])
    except Exception as exc:
        logger.exception("Weather fetch failed")
        result["error"] = str(exc)

    return result


def _unit_for(param: str) -> str:
    units = {
        "PRECTOTCORR": "mm/day",
        "T2M":         "°C",
        "RH2M":        "%",
        "WS2M":        "m/s",
        "PS":          "kPa",
    }
    return units.get(param, "")


def get_weather_for_date(
    lat: float,
    lon: float,
    target_date: str,
) -> Dict[str, Any]:
    """
    Get weather for a specific date (for feature labelling).
    Returns {PRECTOTCORR, T2M, RH2M, WS2M, PS} or empty dict.
    """
    try:
        raw = _nasa_power_request(
            lat=lat, lon=lon,
            date_from=target_date,
            date_to=target_date,
            params=list(PARAMETERS.keys()),
        )
        pd = raw.get("properties", {}).get("parameter", {})
        date_key = target_date.replace("-", "")
        return {
            p: float(pd.get(p, {}).get(date_key, 0.0) or 0.0)
            for p in PARAMETERS
        }
    except Exception as exc:
        logger.warning("get_weather_for_date failed: %s", exc)
        return {p: 0.0 for p in PARAMETERS}


# ── CLI helper ────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import json

    def _cb(msg, pct):
        print(f"  [{pct:3d}%] {msg}")

    r = fetch_weather_data(lat=DEFAULT_LAT, lon=DEFAULT_LON, days=90, progress_cb=_cb)
    # Print summary only (daily data is large)
    print(json.dumps(
        {"success": r["success"], "summary": r["summary"], "metadata": r["metadata"]},
        indent=2, default=str
    ))
