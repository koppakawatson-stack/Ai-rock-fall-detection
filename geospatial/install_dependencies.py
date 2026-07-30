"""
install_dependencies.py
───────────────────────────────────────────────────────────────────────────────
GeoShield – Automated Dependency Installer

Installs Python packages in the correct order, handling Windows-specific
issues with GDAL/rasterio/geopandas.

Usage:
    python install_dependencies.py

Or for conda environments:
    python install_dependencies.py --conda
"""

import subprocess
import sys
import argparse


def run(cmd: list, check: bool = True) -> bool:
    """Run a pip command, return True if successful."""
    print(f"\n  → {' '.join(cmd)}")
    result = subprocess.run(cmd, capture_output=False)
    success = result.returncode == 0
    if not success and check:
        print(f"  ⚠  Command failed (return code {result.returncode})")
    return success


def pip_install(*packages, quiet: bool = False) -> bool:
    cmd = [sys.executable, "-m", "pip", "install"] + list(packages)
    if quiet:
        cmd.append("--quiet")
    return run(cmd, check=False)


def main():
    parser = argparse.ArgumentParser(description="GeoShield dependency installer")
    parser.add_argument("--conda", action="store_true", help="Use conda for geospatial packages")
    parser.add_argument("--quiet", "-q", action="store_true", help="Quiet output")
    args = parser.parse_args()

    print("\n" + "=" * 60)
    print("  GeoShield – Dependency Installer")
    print("=" * 60)
    print(f"  Python: {sys.version}")
    print(f"  Mode:   {'conda' if args.conda else 'pip'}")
    print("=" * 60)

    # ── Step 1: Core packages (always pip) ───────────────────────────────────
    print("\n[1/5] Installing core API packages...")
    pip_install(
        "fastapi", "uvicorn[standard]", "python-multipart",
        "httpx", "sse-starlette", "aiofiles",
        quiet=args.quiet
    )

    # ── Step 2: Scientific computing ─────────────────────────────────────────
    print("\n[2/5] Installing scientific computing packages...")
    pip_install(
        "numpy", "scipy", "pandas", "scikit-learn", "scikit-image",
        "Pillow", "matplotlib",
        quiet=args.quiet
    )

    # ── Step 3: HTTP / networking ─────────────────────────────────────────────
    print("\n[3/5] Installing HTTP packages...")
    pip_install("requests", "python-dotenv", "tqdm", quiet=args.quiet)

    # ── Step 4: Google Earth Engine ──────────────────────────────────────────
    print("\n[4/5] Installing Google Earth Engine API...")
    success = pip_install("earthengine-api", quiet=args.quiet)
    if success:
        print("  ✓ earthengine-api installed")
    else:
        print("  ✗ Failed. Try: pip install earthengine-api")

    # ── Step 5: Geospatial raster packages ───────────────────────────────────
    print("\n[5/5] Installing geospatial raster packages...")

    if args.conda:
        print("  Using conda for GDAL/rasterio/geopandas...")
        cmd = [
            "conda", "install", "-c", "conda-forge",
            "rasterio", "geopandas", "fiona", "pyproj", "shapely", "gdal",
            "-y"
        ]
        success = run(cmd, check=False)
        if not success:
            print("  ✗ conda install failed. Check conda is installed and activated.")
    else:
        # Try pip
        print("  Trying pip install for rasterio...")
        if not pip_install("rasterio", quiet=args.quiet):
            print("  Trying Gohlke wheels for rasterio...")
            pip_install(
                "rasterio",
                "--find-links",
                "https://github.com/cgohlke/geospatial-wheels/releases",
                quiet=args.quiet
            )

        print("  Trying pip install for geopandas, fiona, shapely, pyproj...")
        pip_install("shapely", "pyproj", quiet=args.quiet)
        pip_install("fiona", quiet=args.quiet)
        pip_install("geopandas", quiet=args.quiet)

    # ── Verify ────────────────────────────────────────────────────────────────
    print("\n" + "=" * 60)
    print("  Verification")
    print("=" * 60)

    checks = {
        "fastapi":       "import fastapi; print(f'✓ FastAPI {fastapi.__version__}')",
        "uvicorn":       "import uvicorn; print(f'✓ uvicorn {uvicorn.__version__}')",
        "numpy":         "import numpy as np; print(f'✓ numpy {np.__version__}')",
        "pandas":        "import pandas as pd; print(f'✓ pandas {pd.__version__}')",
        "scipy":         "import scipy; print(f'✓ scipy {scipy.__version__}')",
        "rasterio":      "import rasterio; print(f'✓ rasterio {rasterio.__version__}')",
        "earthengine":   "import ee; print(f'✓ earthengine-api installed')",
        "matplotlib":    "import matplotlib; print(f'✓ matplotlib {matplotlib.__version__}')",
        "PIL":           "from PIL import Image; print(f'✓ Pillow installed')",
        "scikit-image":  "import skimage; print(f'✓ scikit-image {skimage.__version__}')",
        "geopandas":     "import geopandas; print(f'✓ geopandas {geopandas.__version__}')",
    }

    failed = []
    for name, check_code in checks.items():
        result = subprocess.run(
            [sys.executable, "-c", check_code],
            capture_output=True, text=True
        )
        if result.returncode == 0:
            print(f"  {result.stdout.strip()}")
        else:
            print(f"  ✗ {name} — NOT installed")
            failed.append(name)

    print("\n" + "=" * 60)
    if not failed:
        print("  ✓ All packages installed successfully!")
        print("\n  Next steps:")
        print("    1. Run GEE auth: python setup_gee_auth.py")
        print("    2. Start server: python -m uvicorn api:app --port 8000 --reload")
    else:
        print(f"  ⚠  {len(failed)} package(s) failed: {', '.join(failed)}")
        print("\n  Manual install options:")
        print("    conda install -c conda-forge rasterio geopandas gdal")
        print("    or use: python install_dependencies.py --conda")
    print("=" * 60 + "\n")


if __name__ == "__main__":
    main()
