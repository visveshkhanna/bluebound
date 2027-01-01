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
base = float(np.floor(height.min()))
cm = np.rint((height - base) * 100).astype(np.int32)
delta = np.diff(cm, axis=1, prepend=0)
if abs(delta).max() > 32767:
    raise SystemExit("height step too large for int16")
blob = gzip.compress(delta.astype("<i2").tobytes(), 9, mtime=0)
(site / "height.dat").write_bytes(blob)

manifest = site / "site.json"
info = json.loads(manifest.read_text())
info["grid"].update(width=cm.shape[1], height=cm.shape[0], base=base)
manifest.write_text(json.dumps(info, indent=2, ensure_ascii=False) + "\n")
print(f"{cm.shape[1]}x{cm.shape[0]}, {len(blob) / 1e6:.2f} MB")
