
# Ai-rock-fall-detection
# GeoShield — Geospatial Intelligence & Data Acquisition Backend

> **Complete Python FastAPI backend pipeline** for real satellite data acquisition, terrain analysis, and ML dataset generation for the Gevra Open Cast Mine (Korba, CG, India).

---

## Architecture Overview

```
React UI (Vite — port 5173)
        │
        ▼  HTTP calls to localhost:5000
Node.js Server (Express — port 5000)
        │  Proxy middleware forwards geospatial calls
        ▼
Python FastAPI Server (port 8000)  ← geospatial/api.py
    ├── /api/authenticate        → authenticate.py
    ├── /api/satellite           → download_satellite.py  (GEE Sentinel-2)
    ├── /api/dem                 → download_dem.py        (GEE SRTM)
    ├── /api/terrain             → terrain_processing.py  (rasterio/numpy)
    ├── /api/features            → feature_extraction.py  (pandas)
    ├── /api/weather             → weather.py             (NASA POWER API)
    ├── /api/dataset             → dataset_generator.py   (full pipeline)
    ├── /api/dataset/download    → download rockfall_dataset.csv
    ├── /api/images/{type}       → serve PNG previews
    └── /api/stream              → SSE real-time progress

AI Model API (port 8001) — separate FastAPI server
```

---

## Prerequisites

| Requirement | Version | Notes |
|-------------|---------|-------|
| Python | 3.9+ | Required |
| Node.js | 18+ | Required for backend/frontend |
| Google Account | — | Required for GEE |
| GEE Registration | — | earthengine.google.com/signup |
| Google Cloud Project | — | With Earth Engine API enabled |

---

## Step 1 — Google Earth Engine Setup (REQUIRED before first run)

### 1a. Register for Google Earth Engine
Visit: https://earthengine.google.com/signup/

### 1b. Create a Google Cloud Project
1. Go to https://console.cloud.google.com/
2. Create a new project (e.g., `geoshield-rockfall`)
3. Enable the **Earth Engine API**: https://console.cloud.google.com/apis/library/earthengine.googleapis.com

### 1c. Run the Authentication Setup Script (ONCE)

```powershell
cd geospatial
python setup_gee_auth.py
```

This will:
- Open your browser for Google OAuth login
- Ask for your GEE Project ID
- Save credentials locally (`~/.config/earthengine/`)
- Verify the connection with a test Earth Engine call

---

## Step 2 — Install Python Dependencies

### Option A: Conda (Recommended on Windows)

```bash
conda install -c conda-forge rasterio fiona geopandas gdal shapely pyproj scipy scikit-image
pip install fastapi "uvicorn[standard]" earthengine-api requests pandas numpy matplotlib Pillow scikit-learn sse-starlette aiofiles
```

### Option B: Pure pip (may fail on Windows for GDAL/rasterio)

```bash
cd geospatial
pip install -r requirements.txt
```

If rasterio fails:
```bash
pip install rasterio --find-links https://github.com/cgohlke/geospatial-wheels/releases
```

### Option C: Let the startup script handle it

```bat
geospatial\start_geospatial.bat
```

This installs packages automatically and gracefully handles failures.

---

## Step 3 — Start the System

### Full system (all servers):

```bat
start_servers.bat
```

Starts in order:
1. AI Model API on port 8001
2. Geospatial FastAPI on port 8000
3. Node.js Backend on port 5000 (proxies to 8000)
4. Sensor Simulator
5. React Frontend (Vite) on port 5173

### Geospatial API only:

```bat
geospatial\start_geospatial.bat
```

Or manually:
```bash
cd geospatial
python -m uvicorn api:app --host 0.0.0.0 --port 8000 --reload
```

---

## API Reference

API documentation available at: **http://localhost:8000/docs** (Swagger UI)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/status` | Server health + GEE auth status |
| POST | `/api/authenticate` | Authenticate with GEE |
| POST | `/api/satellite` | Download Sentinel-2 imagery |
| POST | `/api/dem` | Download SRTM 30m DEM |
| POST | `/api/terrain` | Run terrain derivative pipeline |
| GET/POST | `/api/weather` | Fetch NASA POWER weather data |
| POST | `/api/features` | Extract per-pixel features |
| POST | `/api/dataset` | Run FULL pipeline (all steps) |
| GET | `/api/dataset/download` | Download rockfall_dataset.csv |
| GET | `/api/dataset/preview` | Preview dataset as JSON |
| GET | `/api/images/{type}` | Get PNG preview image |
| GET | `/api/images` | List all available previews |
| GET | `/api/stream` | SSE real-time progress stream |

### Full Pipeline Request Body
```json
{
  "lat": 22.3385,
  "lon": 82.6743,
  "radius_km": 5.0,
  "date_from": "2024-01-01",
  "date_to": "2024-06-30",
  "cloud_max": 10.0,
  "project_id": "your-gee-project-id",
  "max_pixels": 100000
}
```

---

## Output Files

After running the full pipeline, these files are generated:

```
satellite/
  sentinel2_gevra_YYYYMMDD.tif   ← 6-band Sentinel-2 GeoTIFF (B2,B3,B4,B8,B11,B12)

dem/
  srtm_gevra.tif                 ← SRTM 30m elevation GeoTIFF

terrain/
  elevation.tif
  slope.tif                      ← degrees (Zevenbergen-Thorne)
  aspect.tif                     ← degrees from North (clockwise)
  curvature.tif                  ← Laplacian (plan + profile)
  hillshade.tif                  ← 0-255 illumination (315° NW, 45° alt)
  tri.tif                        ← Terrain Ruggedness Index (Riley 1999)
  tpi.tif                        ← Topographic Position Index (Weiss 2001)
  flow_dir.tif                   ← D8 flow direction (ArcGIS codes)
  flow_acc.tif                   ← log-scale flow accumulation
  ndvi.tif                       ← (NIR-Red)/(NIR+Red) from Sentinel-2

datasets/
  rockfall_dataset.csv           ← Main ML training dataset
  rockfall_dataset.geojson       ← GeoJSON point features
  rockfall_dataset.shp           ← ESRI Shapefile (requires geopandas)
  pipeline_manifest.json         ← Pipeline run metadata

geospatial/previews/
  sentinel2_preview.png
  dem_preview.png
  slope_preview.png
  aspect_preview.png
  curvature_preview.png
  hillshade_preview.png
  tri_preview.png
  tpi_preview.png
  flow_dir_preview.png
  flow_acc_preview.png
  ndvi_preview.png
```

---

## Dataset Schema (rockfall_dataset.csv)

| Column | Unit | Description |
|--------|------|-------------|
| Latitude | °N | Pixel center latitude |
| Longitude | °E | Pixel center longitude |
| Elevation | m | SRTM elevation |
| Slope | ° | Terrain slope angle |
| Aspect | ° | Slope direction (0=N, clockwise) |
| Curvature | — | Laplacian curvature |
| Hillshade | 0-255 | Illumination value |
| TRI | m | Terrain Ruggedness Index |
| TPI | m | Topographic Position Index |
| FlowAccumulation | — | Log-scale flow accumulation |
| NDVI | -1 to 1 | Vegetation index |
| Rainfall | mm/day | NASA POWER mean daily rainfall |
| Temperature | °C | NASA POWER mean temperature at 2m |
| Humidity | % | NASA POWER relative humidity at 2m |
| WindSpeed | m/s | NASA POWER wind speed at 2m |
| Pressure | kPa | NASA POWER surface pressure |
| LandCover | 1-5 | NDVI-based land cover class |
| RiskLabel | LOW/MODERATE/HIGH | Rule-based risk classification |

**Risk Label Rules:**
- **HIGH**: Slope > 35° OR |Curvature| > 0.5 OR TRI > 40
- **MODERATE**: Slope > 20° OR |Curvature| > 0.2 OR TRI > 20
- **LOW**: otherwise

---

## Troubleshooting

### GEE Authentication Issues
```bash
# Re-authenticate
cd geospatial
python setup_gee_auth.py

# Test manually
python -c "import ee; ee.Initialize(); print(ee.Number(1).add(1).getInfo())"
```

### Port Conflicts
- Port 8000 = Python FastAPI (geospatial)
- Port 8001 = AI Model API
- Port 5000 = Node.js backend
- Port 5173 = React Vite frontend

### rasterio / GDAL not installing on Windows
```bash
# Option 1: Conda
conda install -c conda-forge rasterio

# Option 2: Pre-compiled wheel
pip install rasterio --find-links https://github.com/cgohlke/geospatial-wheels/releases
```

### "No Sentinel-2 imagery found"
- Try extending the date range to 12 months: `date_from = 2023-01-01`
- Increase cloud cover: `cloud_max = 30`
- Verify your AOI is within GEE coverage bounds

### Test individual endpoints

```bash
# Health check
curl http://localhost:8000/api/status

# Weather (no auth needed)
curl http://localhost:8000/api/weather?lat=22.3385&lon=82.6743&days=30

# Trigger full pipeline
curl -X POST http://localhost:8000/api/dataset \
     -H "Content-Type: application/json" \
     -d '{"project_id":"your-gee-project","lat":22.3385,"lon":82.6743}'
```

---

## Module Reference

| File | Purpose |
|------|---------|
| `api.py` | FastAPI server, all routes, SSE streaming |
| `authenticate.py` | GEE OAuth + service account auth |
| `download_satellite.py` | Sentinel-2 download via GEE getDownloadURL |
| `download_dem.py` | SRTM DEM download via GEE |
| `terrain_processing.py` | Slope/Aspect/TRI/TPI/Hillshade/Flow computation |
| `feature_extraction.py` | Raster → tabular CSV/GeoJSON/Shapefile |
| `weather.py` | NASA POWER API client (no key required) |
| `dataset_generator.py` | Full pipeline orchestrator |
| `utils.py` | AOI helpers, PNG preview generator, download utils |
| `setup_gee_auth.py` | Interactive GEE authentication setup |
| `requirements.txt` | Python dependencies |
| `start_geospatial.bat` | Windows server launcher |
