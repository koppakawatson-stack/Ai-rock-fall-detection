@echo off
echo.
echo  ╔══════════════════════════════════════════════════════════╗
echo  ║          GeoShield – Full System Launcher               ║
echo  ╚══════════════════════════════════════════════════════════╝
echo.
echo Starting all GeoShield servers...
echo.

echo [1/5] Starting AI Model API (port 8001)...
start "AI API (8001)" cmd /k "cd /d %~dp0ai-model && call ..\.venv\Scripts\activate.bat && python predict_api.py"

echo [2/5] Starting Geospatial Intelligence API (port 8000)...
start "GeoSpatial API (8000)" cmd /k "cd /d %~dp0geospatial && call start_geospatial.bat"

echo [3/5] Starting Node Backend (port 5000)...
TIMEOUT /T 5 /NOBREAK >nul
start "Backend (5000)" cmd /k "cd /d %~dp0backend && node server.js"

echo [4/5] Starting Sensor Simulator...
TIMEOUT /T 3 /NOBREAK >nul
start "Mock Sensor" cmd /k "cd /d %~dp0ai-model && call ..\.venv\Scripts\activate.bat && python sensor.py"

echo [5/5] Starting React Frontend (Vite)...
start "Frontend (Vite)" cmd /k "cd /d %~dp0frontend\frontend && npm run dev"

echo.
echo  ┌──────────────────────────────────────────────────────────┐
echo  │  All servers launched!                                   │
echo  │                                                          │
echo  │  React Frontend:     http://localhost:5173               │
echo  │  Node Backend:       http://localhost:5000               │
echo  │  Geospatial API:     http://localhost:8000               │
echo  │    └ API Docs:       http://localhost:8000/docs          │
echo  │  AI Model API:       http://localhost:8001               │
echo  │                                                          │
echo  │  NOTE: First run GEE auth setup:                         │
echo  │    cd geospatial && python setup_gee_auth.py             │
echo  └──────────────────────────────────────────────────────────┘
echo.
