# /// script
# dependencies = ["rasterio", "numpy"]
# ///
"""Turn a survey GeoTIFF into the height grid a site pack serves.

Usage: uv run scripts/bake-site.py <elevation.tif> <site folder>
Heights are centimetres above the site's minimum, stored row by row as the
difference from the cell to the west, little-endian int16, then gzipped.
"""
import gzip
import json
import pathlib
import sys

import numpy as np
import rasterio

source, site = sys.argv[1], pathlib.Path(sys.argv[2])
with rasterio.open(source) as data:
    height = data.read(1)
manifest = site / "site.json"
info = json.loads(manifest.read_text())

# Man-made things the survey caught: lay the ground around each one across it.
grid = info["grid"]
rows, cols = np.indices(height.shape)
for item in info.get("structures", []):
    x, z = grid["x"] + cols * grid["cell"] - item["x"], grid["z"] + rows * grid["cell"] - item["z"]
    away = np.hypot(x, z)
    ring = (away >= item["radius"]) & (away < item["radius"] + 2)
    plane, *_ = np.linalg.lstsq(np.c_[x[ring], z[ring], np.ones(ring.sum())], height[ring], rcond=None)
    inside = away < item["radius"]
    ground = plane[0] * x[inside] + plane[1] * z[inside] + plane[2]
    blend = np.clip(item["radius"] - away[inside], 0, 1)
    height[inside] += (ground - height[inside]) * blend
base = float(np.floor(height.min()))
cm = np.rint((height - base) * 100).astype(np.int32)
delta = np.diff(cm, axis=1, prepend=0)
if abs(delta).max() > 32767:
    raise SystemExit("height step too large for int16")
blob = gzip.compress(delta.astype("<i2").tobytes(), 9, mtime=0)
(site / "height.dat").write_bytes(blob)

info["grid"].update(width=cm.shape[1], height=cm.shape[0], base=base)
manifest.write_text(json.dumps(info, indent=2, ensure_ascii=False) + "\n")
print(f"{cm.shape[1]}x{cm.shape[0]}, {len(blob) / 1e6:.2f} MB")
