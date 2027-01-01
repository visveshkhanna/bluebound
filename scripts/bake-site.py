# /// script
# dependencies = ["rasterio", "numpy"]
# ///
"""Turn a survey GeoTIFF into the height grids a site pack serves.

Usage: uv run scripts/bake-site.py <elevation.tif> <site folder>
Heights are centimetres above the grid's minimum, stored row by row as the
difference from the cell to the west, little-endian int16, then gzipped.

Without "survey" in site.json the file is the site, cell for cell. With it, "origin" is the
easting and northing of x = z = 0 and the grids are cut out of a larger file of 1 m cells.
"far" is then a coarser grid of the same size in cells. The fine one turns into it over its
last metres, so that both have the same height where they meet.
"""
import gzip
import json
import pathlib
import sys

import numpy as np
import rasterio

source, site = sys.argv[1], pathlib.Path(sys.argv[2])
manifest = site / "site.json"
info = json.loads(manifest.read_text())
grid, far, survey = info["grid"], info.get("far"), info.get("survey")
with rasterio.open(source) as data:
    height = data.read(1)
    west, north = data.transform.c, data.transform.f


def along(points, x, z):
    """Distance from a line of x, z, height points, and the height of its nearest point."""
    near, level = np.full(x.shape, np.inf), np.zeros(x.shape)
    for (ax, az, ah), (bx, bz, bh) in zip(points, points[1:]):
        dx, dz = bx - ax, bz - az
        t = np.clip(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
        d = np.hypot(x - ax - t * dx, z - az - t * dz)
        closer = d < near
        near[closer], level[closer] = d[closer], (ah + t * (bh - ah))[closer]
    return near, level


def crop(g):
    """Means over the survey cells that make up each cell of a grid."""
    n = round(g["cell"])
    left = round(survey["origin"][0] + g["x"] - g["cell"] / 2 - west)
    top = round(north - survey["origin"][1] + g["z"] - g["cell"] / 2)
    part = height[top : top + n * g["height"], left : left + n * g["width"]]
    if left < 0 or top < 0 or part.shape != (n * g["height"], n * g["width"]):
        raise SystemExit("the survey does not cover the grid")
    return part.reshape(g["height"], n, g["width"], n).mean((1, 3))


def write(name, g, metres):
    base = float(np.floor(metres.min()))
    cm = np.rint((metres - base) * 100).astype(np.int32)
    delta = np.diff(cm, axis=1, prepend=0)
    if abs(delta).max() > 32767:
        raise SystemExit("height step too large for int16")
    blob = gzip.compress(delta.astype("<i2").tobytes(), 9, mtime=0)
    (site / name).write_bytes(blob)
    g.update(width=cm.shape[1], height=cm.shape[0], base=base)
    print(f"{name}: {cm.shape[1]}x{cm.shape[0]}, {len(blob) / 1e6:.2f} MB")


if survey:
    # Rivers the survey could not see into, and ways up that it shows as too steep to walk.
    rows, cols = np.indices(height.shape, dtype=np.float32)
    x, z = cols + 0.5 + west - survey["origin"][0], rows + 0.5 - north + survey["origin"][1]
    for path in survey.get("paths", []):
        points = np.array(path["points"])
        reach = path["width"] / 2 + path["soften"]
        box = (x > points[:, 0].min() - reach) & (x < points[:, 0].max() + reach)
        box &= (z > points[:, 1].min() - reach) & (z < points[:, 1].max() + reach)
        near, level = along(points, x[box], z[box])
        weight = np.clip((reach - near) / path["soften"], 0, 1)
        weight *= weight * (3 - 2 * weight)
        laid = height[box] + (level - height[box]) * weight
        height[box] = np.minimum(laid, height[box]) if path["cut"] else laid
    del rows, cols, x, z
    outer = crop(far)
    height = crop(grid)
    rows, cols = np.indices(height.shape)
    u = (grid["x"] + cols * grid["cell"] - far["x"]) / far["cell"]
    v = (grid["z"] + rows * grid["cell"] - far["z"]) / far["cell"]
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    u, v = u - i, v - j
    wide = (outer[j, i] * (1 - u) + outer[j, i + 1] * u) * (1 - v) + (outer[j + 1, i] * (1 - u) + outer[j + 1, i + 1] * u) * v
    rim = np.minimum(np.minimum(rows, height.shape[0] - 1 - rows), np.minimum(cols, height.shape[1] - 1 - cols)) * grid["cell"]
    t = np.clip(rim / 40, 0, 1)
    height = wide + (height - wide) * t * t * (3 - 2 * t)
    write("far.dat", far, outer)

# Man-made things the survey caught: lay the ground around each one across it.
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
write("height.dat", grid, height)
manifest.write_text(json.dumps(info, indent=2, ensure_ascii=False) + "\n")
