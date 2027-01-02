# /// script
# dependencies = ["numpy", "scipy", "pillow"]
# ///
"""Turn the lidar of the Santa Fe River at Ginnie Springs into the files of its site pack.

Usage: uv run scripts/river/make.py <land.npy> <site folder> [picture folder]

land.npy is USGS 3DEP lidar, 1 m cells, 4800 each way round UTM 17N E335902 N3301790, in metres
above NAVD 88, NaN where unknown. Lidar does not see through brown water. The banks and the outlines of
the river, its pools and runs are as surveyed. The bed is laid from written measurements: see `credits`.

height.dat, far.dat  as scripts/bake-site.py writes them
flow.dat             per cell of `river` in site.json: speed east and south in cm/s as int8, then the share
                     of brown river water as uint8, one plane after the other, gzipped
"""
import gzip
import json
import pathlib
import sys

import numpy as np
from scipy import ndimage as nd
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve

LEVEL = 6.45
CELL, WIDTH, HEIGHT = 0.5, 1600, 1320
source, site = map(pathlib.Path, sys.argv[1:3])
manifest = site / "site.json"
info = json.loads(manifest.read_text())


def ease(low, high, v):
    t = np.clip((v - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def noise(x, z, size, seed):
    """Smooth random values from -1 to 1, `size` metres apart."""
    table = np.random.default_rng(seed).uniform(-1, 1, (256, 256))
    u, v = x / size, z / size
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    u, v = u - i, v - j
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    at = lambda a, b: table[(j + b) % 256, (i + a) % 256]
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v


def along(points, x, z):
    """Distance from a line of points x, z, value..., and the values at its nearest point."""
    points = np.asarray(points, float)
    near = np.full(x.shape, np.inf)
    out = [np.zeros(x.shape) for _ in range(points.shape[1] - 2)]
    for a, b in zip(points, points[1:]):
        d = b[:2] - a[:2]
        t = np.clip(((x - a[0]) * d[0] + (z - a[1]) * d[1]) / (d @ d), 0, 1)
        r = np.hypot(x - a[0] - t * d[0], z - a[1] - t * d[1])
        closer = r < near
        near[closer] = r[closer]
        for n, o in enumerate(out):
            o[closer] = (a[2 + n] + t * (b[2 + n] - a[2 + n]))[closer]
    return near, *out


def axes(cell, width, height):
    x = (np.arange(width) - (width - 1) / 2) * cell
    z = (np.arange(height) - (height - 1) / 2) * cell
    return np.meshgrid(x, z)


raw = np.load(source) - LEVEL
known = np.isfinite(raw)
nearest = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
raw = raw[tuple(nearest)]
raw = np.where(known, raw, nd.gaussian_filter(raw, 12))
N = raw.shape[0] // 2


def land(x, z, order):
    return nd.map_coordinates(raw, [z + N - 0.5, x + N - 0.5], order=order, mode="nearest")


def wet(heights, cell):
    """Water is where the survey is flat and low."""
    flat = (heights < 0.3) & (nd.maximum_filter(heights, 3) - nd.minimum_filter(heights, 3) < 0.12)
    mask = nd.binary_dilation(nd.binary_opening(flat, iterations=max(1, round(1.5 / cell))), iterations=max(1, round(1 / cell)))
    lakes, n = nd.label(mask)
    size = nd.sum(mask, lakes, range(1, n + 1))
    return np.isin(lakes, 1 + np.flatnonzero(size * cell * cell > 250))


# ---- the wide map
fx, fz = axes(2, WIDTH, HEIGHT)
far = land(fx, fz, 1)
fmask = wet(far, 2)
fd = nd.distance_transform_edt(fmask) * 2
far = np.where(fmask, -0.3 - 2.9 * (1 - np.exp(-fd / 7)), np.maximum(far, 0.25))

# ---- the near one
x, z = axes(CELL, WIDTH, HEIGHT)
height = land(x, z, 3)
mask = wet(height, CELL)
# Softens the steps that come of cells of a metre.
edge = nd.gaussian_filter(mask.astype(float), 2.2)
mask = edge > 0.5
inside = nd.distance_transform_edt(mask) * CELL
outside = nd.distance_transform_edt(~mask) * CELL

rock = noise(x, z, 9, 1) * 0.5 + noise(x, z, 3.7, 2) * 0.3 + noise(x, z, 1.6, 3) * 0.2
# Limestone breaks in flat shelves with soft sand between.
shelf = np.round((noise(x, z, 23, 4) + 0.4 * noise(x, z, 7, 5)) * 2.2) / 2.2
hard = ease(-0.15, 0.3, noise(x + 31, z, 17, 6) + 0.3 * rock)
river = -0.28 - 3.0 * (1 - np.exp(-inside / 4.2)) - 0.9 * ease(9, 24, inside)
river += hard * (0.55 * shelf + 0.35 * rock) * ease(1.5, 6, inside) - 0.14 * noise(x, z, 2.1, 7) * (1 - hard) * ease(1, 4, inside)

bed = river
# Shallow runs from the springs: x, z, half their width, depth.
for run in info["river"]["runs"]:
    near, half, deep = along(run, x, z)
    here = 1 - ease(0.8, 1.35, near / half)
    floor = -deep * (1 - 0.35 * ease(0.3, 1, near / half)) + 0.07 * rock + 0.04 * noise(x, z, 1.3, 8)
    floor = np.maximum(floor, -0.25 - 0.62 * inside)
    bed = bed + (floor - bed) * here
# Basins and shafts: x, z, half their length and width, turn, depth, how straight the walls are.
for bx, bz, long, wide, turn, deep, steep in info["river"]["basins"]:
    c, s = np.cos(turn), np.sin(turn)
    u, v = (x - bx) * c + (z - bz) * s, (z - bz) * c - (x - bx) * s
    r = np.hypot(u / long, v / wide) * (1 + 0.1 * noise(x, z, 4.3, 9) + 0.05 * noise(x, z, 1.7, 10))
    hole = -deep + 0.3 * rock * min(1, deep / 4)
    bed = np.where(r < 1, np.minimum(bed, bed + (hole - bed) * (1 - r ** steep)), bed)

height = np.maximum(height, 0.16 + 0.3 * ease(0, 3, outside))
# The foot of a bank is worn back and rounded.
bank = ease(0, 1.6, outside)
height = np.where(mask, bed, height * bank + (0.16 + 0.15 * rock * bank) * (1 - bank))
height = np.where(mask, np.minimum(height, -0.05 - 0.5 * np.minimum(inside, 0.6)), height)
# Ways down to the water: x, z, height, then width and metres over which they meet the ground beside them.
for path in info["river"]["paths"]:
    near, level = along(path["line"], x, z)
    w = 1 - ease(path["width"] / 2, path["width"] / 2 + path["soften"], near)
    height += (level + 0.03 * rock - height) * w

# Over its last metres it turns into the wide one.
rim = np.minimum(np.minimum(x - x[0, 0], x[0, -1] - x), np.minimum(z - z[0, 0], z[-1, 0] - z))
wide = nd.map_coordinates(far, [(z - fz[0, 0]) / 2, (x - fx[0, 0]) / 2], order=1, mode="nearest")
height = wide + (height - wide) * ease(1, 24, rim)


def write(name, key, cell, metres):
    base = float(np.floor(metres.min()))
    cm = np.rint((metres - base) * 100).astype(np.int32)
    blob = gzip.compress(np.diff(cm, axis=1, prepend=0).astype("<i2").tobytes(), 9, mtime=0)
    (site / name).write_bytes(blob)
    info[key] = {"width": WIDTH, "height": HEIGHT, "cell": cell, "x": -(WIDTH - 1) / 2 * cell, "z": -(HEIGHT - 1) / 2 * cell, "base": base}
    print(name, f"{len(blob) / 1e6:.2f} MB", metres.min(), metres.max())


write("height.dat", "grid", CELL, height)
write("far.dat", "far", 2, far)

# ---- the current, as water finds its way through: pressure on a grid of 2 m, easier where it is deep
G = 2
n = round(G / CELL)
depth = np.maximum(-height, 0).reshape(HEIGHT // n, n, WIDTH // n, n).mean((1, 3))
gx, gz = (a.reshape(HEIGHT // n, n, WIDTH // n, n).mean((1, 3)) for a in (x, z))
open_ = depth > 0.15
body, count = nd.label(open_)
main = body[np.unravel_index(np.argmin(np.hypot(gx - 20, gz + 110)), gx.shape)]
open_ = body == main
ease_of = np.where(open_, np.minimum(depth, 4.5) ** 1.9, 0)
for ax, az, bx, bz, *_ in info["river"]["logs"]:
    near, = along([(ax, az), (bx, bz)], gx, gz)
    ease_of[near < 1.6] *= 0.12
H, W = depth.shape
index = -np.ones(depth.shape, int)
index[open_] = np.arange(open_.sum())
size = open_.sum()
gain = np.zeros(size)
rows, cols, values = [], [], []
across = {}
for axis, (dj, di) in (("x", (0, 1)), ("z", (1, 0))):
    a = np.s_[: H - dj, : W - di]
    b = np.s_[dj:, di:]
    k = 2 * ease_of[a] * ease_of[b] / np.maximum(ease_of[a] + ease_of[b], 1e-9)
    k = np.where(open_[a] & open_[b], k, 0)
    across[axis] = k
    on = k > 0
    i, j, k = index[a][on], index[b][on], k[on]
    rows += [i, j, i, j]
    cols += [j, i, i, j]
    values += [-k, -k, k, k]
A = coo_matrix((np.concatenate(values), (np.concatenate(rows), np.concatenate(cols))), (size, size)).tocsr()
spring = np.zeros(depth.shape)
for sx, sz, radius, amount in info["river"]["springs"]:
    w = np.exp(-((gx - sx) ** 2 + (gz - sz) ** 2) / radius**2) * open_
    spring += amount * w / w.sum()
upstream = open_[:, -1] * ease_of[:, -1]
inflow = np.zeros(depth.shape)
inflow[:, -1] = info["river"]["discharge"] * upstream / upstream.sum()
# It leaves over the top edge, where its level is held.
outlet = np.zeros(depth.shape)
outlet[0, :] = ease_of[0, :] * open_[0, :] * 50
b = (spring + inflow)[open_]
pressure = np.zeros(depth.shape)
pressure[open_] = spsolve((A + diags(outlet[open_])).tocsc(), b)
qx = np.zeros((H, W + 1))
qz = np.zeros((H + 1, W))
qx[:, 1:-1] = -across["x"] * np.diff(pressure, axis=1)
qz[1:-1] = -across["z"] * np.diff(pressure, axis=0)
qx[:, -1] = -inflow[:, -1]
qz[0] = -(outlet * pressure)[0]

# ---- how much of the water is brown: carried along with the current, and slowly mixing at the seam
rows, cols, values = [], [], []
total = np.zeros(depth.shape)
mixing = 0.035
for axis, (dj, di) in (("x", (0, 1)), ("z", (1, 0))):
    a, b_ = np.s_[: H - dj, : W - di], np.s_[dj:, di:]
    q = qx[:, 1:-1] if axis == "x" else qz[1:-1]
    on = across[axis] > 0
    i, j = index[a][on], index[b_][on]
    stir = mixing * np.minimum(depth[a], depth[b_])[on]
    f = q[on]
    rows += [j, i, i, j]
    cols += [i, j, i, j]
    values += [-np.maximum(f, 0) - stir, -np.maximum(-f, 0) - stir, np.maximum(f, 0) + stir, np.maximum(-f, 0) + stir]
out = (outlet * pressure)[open_]
T = coo_matrix((np.concatenate(values), (np.concatenate(rows), np.concatenate(cols))), (size, size)) + diags(out + 1e-6)
brown = np.ones(depth.shape)
brown[open_] = spsolve(T.tocsc(), inflow[open_] + 1e-6 * 1).clip(0, 1)

speed_x = (qx[:, 1:] + qx[:, :-1]) / 2 / G / np.maximum(depth, 0.4) * open_
speed_z = (qz[1:] + qz[:-1]) / 2 / G / np.maximum(depth, 0.4) * open_
# On land it keeps the colour of the nearest water, so that none shows at the edge.
near = nd.distance_transform_edt(~open_, return_distances=False, return_indices=True)
brown = nd.gaussian_filter(brown[tuple(near)], 0.6)
planes = [np.clip(np.rint(v * 100), -127, 127).astype(np.int8).tobytes() for v in (speed_x, speed_z)]
planes.append(np.rint(brown * 255).astype(np.uint8).tobytes())
blob = gzip.compress(b"".join(planes), 9, mtime=0)
(site / "flow.dat").write_bytes(blob)
info["river"].update(width=W, height=H, cell=G, x=float(gx[0, 0]), z=float(gz[0, 0]))
speed = np.hypot(speed_x, speed_z)
print("flow.dat", len(blob), "fastest", speed.max(), "usual", np.median(speed[open_ & (depth > 2)]))
manifest.write_text(json.dumps(info, indent=1, ensure_ascii=False) + "\n")

if len(sys.argv) > 3:
    from PIL import Image

    shade = np.clip(0.6 + np.gradient(height)[1] * 1.2 + np.gradient(height)[0] * 1.2, 0, 1)
    deep = np.clip(-height / 9, 0, 1)
    r = np.where(height < 0, 0.75 - deep, 0.45 + height / 12)
    g = np.where(height < 0, 0.85 - 0.8 * deep, 0.55 + height / 20)
    bl = np.where(height < 0, 0.95 - 0.5 * deep, 0.3)
    Image.fromarray((np.stack([r, g, bl], -1) * shade[..., None] * 255).clip(0, 255).astype(np.uint8)).save(f"{sys.argv[3]}/bed.png")
    k = np.clip(speed / 0.7, 0, 1)
    im = np.stack([brown, k, 1 - brown], -1) * (0.15 + 0.85 * open_[..., None])
    Image.fromarray((im * 255).astype(np.uint8)).resize((W * 4, H * 4), 0).save(f"{sys.argv[3]}/flow.png")
