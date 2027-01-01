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
"ledges" in "survey" are areas of sea floor known to be rock, where the survey is too smooth to
show it. They get tilted beds, boulders and sandy gullies.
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


def noise(x, z, size, seed):
    """Smooth random values from -1 to 1, `size` metres apart."""
    table = np.random.default_rng(seed).uniform(-1, 1, (256, 256))
    u, v = x / size, z / size
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    u, v = u - i, v - j
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    at = lambda a, b: table[(j + b) % 256, (i + a) % 256]
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v


def ease(low, high, v):
    t = np.clip((v - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def within(area, x, z):
    """Metres inside an outline, negative outside it."""
    inside = np.zeros(x.shape, bool)
    for (ax, az), (bx, bz) in zip(area, area[1:] + area[:1]):
        crosses = (az > z) != (bz > z)
        inside ^= crosses & (x < ax + (bx - ax) * (z - az) / ((bz - az) or 1))
    away, _ = along([(*p, 0) for p in area + area[:1]], x, z)
    return np.where(inside, away, -away)


def ledges(x, z, sand):
    """Relief of bare rock: long beds that dip one way and break off the other, with boulders and gullies."""
    bend = noise(x, z, 47, 1) * 9 + noise(x, z, 17, 2) * 3.5
    bed = ((x * 0.45 + z * 0.9 + bend) / 11.5) % 1
    beds = np.where(bed < 0.86, bed / 0.86, (1 - bed) / 0.14) - 0.5
    lumps = noise(x, z, 5.1, 3) * 0.3 + noise(x, z, 2.3, 4) * 0.26
    boulders = ease(0.52, 0.8, noise(x, z, 4.3, 5)) * 0.9
    rise = beds * (0.75 + 0.45 * noise(x, z, 31, 6)) + lumps + boulders
    gully = noise(x, z, 38, 7) * 0.6 + noise(x + z * 0.5, z, 15, 8) * 0.4
    rock = ease(sand * 1.2 - 0.62, sand * 1.2 - 0.34, gully)
    return rise * rock - 0.35 * (1 - rock)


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
    for bed in survey.get("ledges", []):
        area = np.array(bed["area"])
        box = (x > area[:, 0].min()) & (x < area[:, 0].max()) & (z > area[:, 1].min()) & (z < area[:, 1].max())
        bx, bz, old = x[box].astype(np.float64), z[box].astype(np.float64), height[box]
        # None where people stand or waves break.
        weight = ease(0, bed["soften"], within(bed["area"], bx, bz)) * ease(1.3, 3.2, -old)
        height[box] = old + ledges(bx, bz, bed["sand"]) * bed["rise"] * weight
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
