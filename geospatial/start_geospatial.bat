@echo off
title GeoShield - Geospatial Intelligence Backend
color 0A

echo.
echo  ╔══════════════════════════════════════════════════════════════╗
echo  ║      GeoShield – Geospatial Intelligence Backend v1.0       ║
echo  ║      Mine: Gevra Open Cast Mine, Korba, India               ║
echo  ║      Coords: 22.3385°N  82.6743°E                           ║
echo  ╚══════════════════════════════════════════════════════════════╝
echo.

:: Navigate to the geospatial directory
cd /d "%~dp0"

:: Check Python
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python not found. Install Python 3.9+ from https://python.org
    pause
    exit /b 1
)

echo [1/5] Python found:
python --version

:: Install core minimal packages that always work via pip (no GDAL dependency)
echo.
echo [2/5] Installing core dependencies (FastAPI, numpy, pandas, etc.)...
pip install fastapi "uvicorn[standard]" requests numpy pandas Pillow matplotlib sse-starlette scipy scikit-image scikit-learn aiofiles earthengine-api --quiet
if %errorlevel% neq 0 (
    echo [WARNING] Some core packages may have failed.
)

:: Attempt rasterio install (may fail on Windows without binary wheel)
echo.
echo [3/5] Attempting rasterio install...
pip install rasterio --quiet 2>nul
if %errorlevel% neq 0 (
    echo [WARNING] rasterio not installed via pip.
    echo           Try:  pip install rasterio --find-links https://github.com/cgohlke/geospatial-wheels/releases
    echo           Or:   conda install -c conda-forge rasterio
    echo           The server will still start but terrain/DEM features will be limited.
)

:: Attempt geopandas (optional – shapefile export)
echo.
echo [4/5] Attempting geopandas install (optional)...
pip install geopandas shapely fiona --quiet 2>nul
if %errorlevel% neq 0 (
    echo [INFO] geopandas not installed. Shapefile export will be skipped.
    echo        GeoJSON and CSV exports will still work.
)

:: Verify critical imports
python -c "import fastapi, uvicorn, numpy, pandas, requests, scipy, sklearn" 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Critical packages missing. Install manually:
    echo         pip install fastapi uvicorn numpy pandas requests scipy scikit-learn
    pause
    exit /b 1
)

echo.
echo [5/5] Starting GeoShield FastAPI server on port 8000...
echo.
echo  ┌─────────────────────────────────────────────────────────────┐
echo  │  API Docs:  http://localhost:8000/docs                      │
echo  │  Status:    http://localhost:8000/api/status                │
echo  │  Stream:    http://localhost:8000/api/stream                │
echo  │  Frontend:  http://localhost:5173  (Vite React)             │
echo  └─────────────────────────────────────────────────────────────┘
echo.
echo  IMPORTANT: Run setup_gee_auth.py FIRST to authenticate with
echo             Google Earth Engine before fetching satellite data.
echo             python setup_gee_auth.py
echo.
echo  Press Ctrl+C to stop.
echo.

python -m uvicorn api:app --host 0.0.0.0 --port 8000 --reload --log-level info

pause
