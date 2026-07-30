"""
GeoShield – Google Earth Engine Authentication Setup Guide
==========================================================

This file guides you through setting up GEE authentication.
Run this script ONCE before starting the API server.

REQUIREMENTS:
-------------
1. A Google Account
2. Register for Google Earth Engine: https://earthengine.google.com/signup/
3. Create a Google Cloud Project: https://console.cloud.google.com/
4. Enable the Earth Engine API in your project:
   https://console.cloud.google.com/apis/library/earthengine.googleapis.com

STEP 1: Install earthengine-api
--------------------------------
    pip install earthengine-api

STEP 2: Authenticate (run this once)
--------------------------------------
"""

import sys

print("\n" + "="*60)
print("GeoShield – GEE Authentication Setup")
print("="*60)

# Check if earthengine-api is installed
try:
    import ee
    print("✓ earthengine-api is installed")
except ImportError:
    print("✗ earthengine-api not found")
    print("  Install with: pip install earthengine-api")
    sys.exit(1)

project_id = input(
    "\nEnter your GEE Project ID\n"
    "(e.g., 'geoshield-rockfall' or press Enter for 'geoshield-ai-platform'): "
).strip()

if not project_id:
    project_id = "geoshield-ai-platform"

print(f"\nAuthenticating with project: {project_id}")
print("This will open a browser window for Google login...")
print()

try:
    # Run interactive authentication
    ee.Authenticate()
    ee.Initialize(project=project_id)

    # Verify
    result = ee.Number(1).add(1).getInfo()
    assert result == 2

    print(f"\n✓ SUCCESS! GEE authenticated with project: {project_id}")
    print("\nYou can now start the API server:")
    print("  python -m uvicorn api:app --port 8000 --reload")
    print("\nOr update the project_id in api.py:")
    print(f"  GEE_PROJECT = '{project_id}'")

    # Save project_id for the API
    config_path = __import__("pathlib").Path(__file__).parent / ".gee_config"
    config_path.write_text(project_id)
    print(f"\n✓ Project ID saved to {config_path}")

except Exception as exc:
    print(f"\n✗ Authentication failed: {exc}")
    print("\nTroubleshooting:")
    print("1. Make sure you're registered at: https://earthengine.google.com/")
    print("2. Ensure the Earth Engine API is enabled in your Google Cloud project")
    print("3. Check that your Google account has access to the project")
    sys.exit(1)
