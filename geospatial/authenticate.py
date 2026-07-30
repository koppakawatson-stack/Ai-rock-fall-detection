"""
authenticate.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – Google Earth Engine Authentication Module

Handles GEE authentication using:
  1. Interactive browser-based OAuth (default for first run)
  2. Service account JSON key (for server/CI environments)

Usage:
    from authenticate import authenticate_gee, get_auth_status
"""

import os
import json
import logging
from datetime import datetime
from pathlib import Path
from typing import Optional, Dict, Any

import ee

logger = logging.getLogger("geoshield.auth")

# ── Paths ────────────────────────────────────────────────────────────────────
BASE_DIR    = Path(__file__).parent.parent
CREDS_DIR   = BASE_DIR / ".gee_credentials"
STATUS_FILE = CREDS_DIR / "auth_status.json"


def _save_status(status: Dict[str, Any]) -> None:
    """Persist authentication status to disk for UI polling."""
    CREDS_DIR.mkdir(parents=True, exist_ok=True)
    STATUS_FILE.write_text(json.dumps(status, indent=2))


def _load_status() -> Dict[str, Any]:
    """Load last known authentication status."""
    if STATUS_FILE.exists():
        try:
            return json.loads(STATUS_FILE.read_text())
        except Exception:
            pass
    return {"authenticated": False, "project": None, "timestamp": None}


def authenticate_gee(
    project_id: str = "geoshield-ai-platform",
    service_account_key: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Authenticate with Google Earth Engine.

    Parameters
    ----------
    project_id : str
        Your Google Cloud / GEE project ID.
    service_account_key : str, optional
        Path to service account JSON key file. If None, uses OAuth flow.

    Returns
    -------
    dict with keys: authenticated, project, method, timestamp, message
    """
    result = {
        "authenticated": False,
        "project": project_id,
        "method": None,
        "timestamp": datetime.utcnow().isoformat(),
        "message": "",
    }

    try:
        if service_account_key and Path(service_account_key).exists():
            # ── Service account authentication ──────────────────────────────
            logger.info("Authenticating via service account key: %s", service_account_key)
            credentials = ee.ServiceAccountCredentials(
                email=None,  # extracted from JSON key
                key_file=service_account_key,
            )
            ee.Initialize(credentials=credentials, project=project_id)
            result["method"] = "service_account"
        else:
            # ── OAuth / Application Default Credentials ──────────────────────
            logger.info("Authenticating via OAuth (Application Default Credentials)…")
            try:
                # Try to initialize with existing credentials first
                ee.Initialize(project=project_id)
                result["method"] = "oauth_cached"
            except Exception:
                # First time: run interactive authentication
                ee.Authenticate(auth_mode="localhost")
                ee.Initialize(project=project_id)
                result["method"] = "oauth_interactive"

        # ── Verify connection by running a trivial EE call ──────────────────
        _ = ee.Number(1).add(1).getInfo()

        result["authenticated"] = True
        result["message"] = (
            f"✓ GEE authenticated successfully | Project: {project_id} | "
            f"Method: {result['method']}"
        )
        logger.info(result["message"])

    except ee.EEException as exc:
        result["message"] = f"GEE authentication failed: {str(exc)}"
        logger.error(result["message"])
    except Exception as exc:
        result["message"] = f"Unexpected error during authentication: {str(exc)}"
        logger.exception("Auth error")

    _save_status(result)
    return result


def get_auth_status() -> Dict[str, Any]:
    """
    Return current GEE authentication status.
    Tries to verify live connection; falls back to cached status.
    """
    cached = _load_status()
    try:
        # Re-initialize using the cached project ID if available
        project = cached.get("project") or "geoshield-ai-platform"
        ee.Initialize(project=project)
        _ = ee.Number(1).getInfo()
        cached["authenticated"] = True
        cached["live_check"]    = True
        return cached
    except Exception:
        cached["live_check"] = False
        return cached


def require_gee(project_id: str = "geoshield-ai-platform") -> None:
    """
    Ensure GEE is initialized. Call this at the top of any module
    that uses the Earth Engine API.
    Raises RuntimeError if authentication fails.
    """
    try:
        ee.Initialize(project=project_id)
    except Exception as exc:
        raise RuntimeError(
            f"GEE not authenticated. Run authenticate_gee() first. Error: {exc}"
        ) from exc


# ── CLI helper ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import sys
    proj = sys.argv[1] if len(sys.argv) > 1 else "geoshield-ai-platform"
    result = authenticate_gee(project_id=proj)
    print(json.dumps(result, indent=2))
