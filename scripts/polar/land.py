# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "scipy"]
# ///
"""Lay out the ground and sea floor of Neko Harbour.

    uv run scripts/polar/land.py <folder of arrays> public/sites/neko-harbour

The folder holds heights in metres in UTM zone 20 S, rows from north to south:
  near.npy   2 m cells, 4000 each way, REMA v2.0 2 m mosaic
  mid.npy    5 m cells, 2800 each way, REMA v2.0 10 m mosaic
  wide.npy  60 m cells, 1400 each way, REMA v2.0 32 m mosaic
  depth_mask.npy, depth_all.npy  20 m cells, 700 each way, GMRT, sounded cells only and everything
All are centred on UTM 20 S 522155, 2809518. REMA heights are above the ellipsoid, and the sea lies at 16.95 m.

Measured: the land from 3 m up, and the sea floor where a ship has sounded it. Laid by rule: the last metres
to the water, the face of the glacier and its cracks, the floor between the shore and the soundings, and stones.
"""
import gzip, json, sys
from pathlib import Path

import numpy as np
from scipy import ndimage as nd

data, root = map(Path, sys.argv[1:3])
SEA = 16.95
# The game's origin, from the middle of the arrays.
OX, OZ = 200, 560
info = json.loads((root / "site.json").read_text())
chance = np.random.default_rng(64)
load = lambda name: np.load(data / f"{name}.npy").astype(np.float32)


def at(a, cell, x, z, order=1):
    rows, cols = a.shape
    return nd.map_coordinates(a, [(z + OZ) / cell + rows / 2 - 0.5, (x + OX) / cell + cols / 2 - 0.5], order=order, mode="nearest")


def ease(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lie(g):
    return [a.astype(np.float32) for a in np.meshgrid(g["x"] + np.arange(g["width"]) * g["cell"], g["z"] + np.arange(g["height"]) * g["cell"])]


def noise(x, z, size, seed, octaves=3):
    """Smooth noise, about -1 to 1, the same at a place whatever the grid."""
    out, total, weigh = np.zeros_like(x), 0.0, 1.0
    for k in range(octaves):
        table = np.random.default_rng(seed + k).normal(0, 1, (256, 256)).astype(np.float32)
        out += weigh * nd.map_coordinates(table, [(z / size + 1000) % 256, (x / size + 1000) % 256], order=3, mode="grid-wrap", prefilter=False)
        total += weigh * weigh
        size, weigh = size / 2.1, weigh * 0.5
    return out / np.sqrt(total) * 1.9


def fill(a, known):
    near = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    return a[tuple(near)]


near, mid, wide = (load(n) - SEA for n in ("near", "mid", "wide"))
sounded = load("depth_mask")
known = np.isfinite(sounded) & (sounded < -4)
# A cell that stands alone may be a stray echo.
known = nd.binary_opening(known, iterations=2)
floor = nd.gaussian_filter(nd.median_filter(fill(np.where(known, sounded, 0), known), 7), 3)
surveyed = nd.gaussian_filter(known.astype(np.float32), 2)


def build(g):
    x, z = lie(g)
    cell = g["cell"]
    fine = cell < 2
    h = at(mid, 5, x, z)
    if fine:
        h = at(near, 2, x, z)
    else:
        rim = np.minimum(3900 - abs(x + OX), 3900 - abs(z + OZ))
        h += (at(near, 2, x, z) - h) * ease(0, 200, rim)
    # Brash and small bergs cling to the shore in the satellite's picture.
    land = nd.gaussian_filter(h, 5 / cell) > 3.0
    times = max(1, round(9 / cell))
    land = nd.binary_dilation(nd.binary_erosion(land, iterations=times, border_value=1), iterations=times)
    marks, n = nd.label(land)
    sizes = nd.sum_labels(land, marks, np.arange(1, n + 1)) * cell * cell
    land = np.isin(marks, 1 + np.flatnonzero(sizes > 15000))
    d = (nd.distance_transform_edt(land) - nd.distance_transform_edt(~land)) * cell
    d = nd.gaussian_filter(d, 4 / cell)
    d += noise(x, z, 23, 5) * 1.6 * np.exp(-abs(d) / 40)

    # The glacier: everything that is not the landing spur, the knoll or the cliffs under it.
    spur = ease(-35, 10, z - np.interp(x, [-900, 260, 330, 420, 700, 900], [-90, -50, -70, -150, -330, -520]))
    ice = (1 - spur) * ease(1300, 900, np.hypot(x - 150, z + 500)) if fine else (1 - spur) * ease(2600, 2100, np.hypot(x, z + 700))
    ice_line = d + noise(x, z, 34, 9) * 9 * ice + abs(noise(x, z, 11, 12, 2)) * 3 * ice

    # Shore of cobbles: a low berm, then the slope the survey shows.
    d_in = np.maximum(d, 0)
    beach = np.where(d_in < 9, 0.13 * d_in, 1.17 + 0.2 * (d_in - 9))
    shore = np.minimum(np.maximum(h, 0.3), beach) + (np.maximum(h, 0.6) - np.minimum(np.maximum(h, 0.3), beach)) * ease(12, 48, d_in)
    # A wall that rises straight from the sea, leaning and broken.
    top = np.maximum(h, 0) + 0
    brow = nd.maximum_filter(nd.gaussian_filter(top, 8 / cell), size=max(3, round(70 / cell)))
    wall = np.clip(brow * 0.78 + 4 + noise(x, z, 27, 31) * 3.4, 13, 42)
    back = ease(20, 130, ice_line)
    cliff = wall + (np.maximum(top, wall * 0.9) - wall) * back
    # Cracks run across the flow, deepest near the front, where blocks stand apart.
    bend = x * 0.42 + z * 0.9 + noise(x, z, 90, 41) * 20
    across = -x * 0.9 + z * 0.42 + noise(x, z, 70, 44) * 16
    lines = lambda v, w: np.exp(-(((v / w) % 1) - 0.5) ** 2 / 0.012)
    torn = ease(420, 0, ice_line) * 0.75 + 0.25 * ease(0.1, 0.9, noise(x, z, 160, 48) + 0.3)
    cracks = lines(across, 19) * 7.5 + lines(bend, 27) * 5 * ease(260, 20, ice_line) + abs(noise(x, z, 8, 51, 2)) * 1.6
    cliff -= np.minimum(cracks * torn * ease(0, 9, ice_line), cliff * 0.7) * (1 if fine else 0.55)
    rise = ease(-0.6 * cell, 3.6 if fine else 2.2 * cell, ice_line)
    up = shore + (cliff - shore) * ice
    on = np.where(ice > 0.5, ice_line > -0.6 * cell, d > 0)
    up = np.where(ice > 0.5, up * np.maximum(rise, 0.02), up)
    # Rock and old snow are never as smooth as two metre cells show them.
    if fine:
        gz, gx = np.gradient(nd.gaussian_filter(h, 2))
        steep = ease(0.45, 1.1, np.hypot(gx, gz))
        knoll = ease(95, 45, np.hypot((x - 12) / 1.25, z - 158))
        rough = np.maximum(steep, knoll * 0.75) * ease(10, 30, d_in) * (1 - ice)
        up += (abs(noise(x, z, 9, 61, 4)) * 1.9 - 0.9) * rough + noise(x, z, 30, 66) * 0.22 * (1 - rough) * (1 - ice) * ease(20, 50, d_in)

    # Below the water.
    out = np.maximum(-d, 0)
    slope = np.where(out < 16, 0.13 * out, 2.08 + 0.4 * (out - 16))
    slope = np.minimum(slope, 42 + 0.16 * out)
    # Ice stands on a floor that lies well down.
    foot = 17 + 0.24 * np.maximum(-ice_line, 0)
    blend = ease(-55, 25, -(z - np.interp(x, [-900, 260, 330, 420, 700, 900], [-90, -50, -70, -150, -330, -520])) - 25)
    slope = slope + (np.maximum(slope, foot) - slope) * blend
    deep = at(floor, 20, x, z, 1)
    sure = at(surveyed, 20, x, z) * ease(90, 320, out)
    bed = -(slope + (np.maximum(-deep, 6) - slope) * sure)
    hard = ease(0.15, 0.75, noise(x, z, 75, 71) + 0.25)
    bed += (abs(noise(x, z, 13, 75, 4)) * 1.5 * hard + noise(x, z, 38, 79) * 0.5) * ease(1.2, 7, -bed) * (1 if fine else 0.6)
    bed = np.minimum(bed, -0.02 - 0.02 * np.minimum(out, 10))
    if fine:
        # A wall that crosses the cells at a slant would show their corners as teeth.
        soft = nd.gaussian_filter(up, 0.9)
        up = np.where(on & (ice > 0.5), np.where(ice_line > 1, soft, np.minimum(soft, up + 3)), up)
    return np.where(on, np.maximum(up, 0.02), bed), x, z, d, ice, hard


def write(name, g, heights):
    cm = np.round((heights - g["base"]) * 100).astype(np.int64)
    # Each row starts from the base, and a step holds 327 m at most.
    cm[:, 0] = np.clip(cm[:, 0], -32767, 32767)
    for i in range(1, 6):
        cm[:, i] = np.clip(cm[:, i], cm[:, i - 1] - 32767, cm[:, i - 1] + 32767)
    deltas = np.diff(cm, axis=1, prepend=0)
    worst = np.unravel_index(abs(deltas).argmax(), deltas.shape)
    assert abs(deltas).max() < 32768, (worst, heights[worst[0], max(0, worst[1] - 2) : worst[1] + 3])
    (root / name).write_bytes(gzip.compress(deltas.astype("<i2").tobytes(), 9, mtime=0))
    print(name, (root / name).stat().st_size, heights.min(), heights.max())


def skyline():
    """For 720 bearings clockwise from north, how high the land stands at four distances. See scripts/lake/merge.py."""
    rows = []
    for first, last in [(4700, 9000), (9000, 16000), (16000, 26000), (26000, 41000)]:
        d = np.arange(first, last, 60.0)
        a = np.radians(np.arange(0, 360, 0.5))[:, None]
        h = at(wide, 60, np.sin(a) * d, -np.cos(a) * d)
        rows.append(np.arctan2(np.maximum(h, 0) - 2 - d * d / 2 / 7.4e6, d).max(1))
    return np.rint(np.array(rows) * 20000).astype("<i2")


height, x, z, d, ice, hard = build(info["grid"])

# Stones that ice carried here and dropped: thick on the cobble shore and its slope, thinner further down.
stones = []
taken = []
for _ in range(60000):
    i, j = int(chance.integers(20, 1580)), int(chance.integers(20, 1480))
    h = height[j, i]
    if ice[j, i] > 0.1 or not -38 < h < 9 or (h > 2.6 and d[j, i] > 30):
        continue
    want = np.exp(-abs(h + 1) / 5) * 0.8 + 0.16 + 0.35 * hard[j, i] * (h < -4)
    # The landing and the penguins' way up stay open.
    if abs(x[j, i]) < 34 and h > -2.5:
        want *= 0.1
    if chance.random() > want * 0.5:
        continue
    r = 0.4 + 1.7 * chance.random() ** 3.2 + (1.4 * chance.random() ** 6 if h < -3 else 0)
    px, pz = float(x[j, i]), float(z[j, i])
    if any((px - a) ** 2 + (pz - b) ** 2 < (r + c) ** 2 for a, b, c in taken[-900:]):
        continue
    taken.append((px, pz, r))
    stones.append((px, pz, h - r * 0.25, r, r * chance.uniform(0.75, 1.3)))
# The edges of the fine ground meet the wide ground without a step.
wide_ground = build(info["far"])[0]
far = info["far"]
beyond = nd.map_coordinates(wide_ground, [(z - far["z"]) / far["cell"], (x - far["x"]) / far["cell"]], order=1)
inset = np.minimum.reduce([x - x.min(), x.max() - x, z - z.min(), z.max() - z])
height = beyond + (height - beyond) * ease(1, 45, inset)
print(len(stones), "stones")
(root / "stones.dat").write_bytes(gzip.compress(np.array(stones, "<f4").tobytes(), 9, mtime=0))
write("height.dat", info["grid"], height)
write("far.dat", info["far"], wide_ground)
line = skyline()
(root / "skyline.dat").write_bytes(gzip.compress(line.tobytes(), 9, mtime=0))
print("skyline", line.max(1) / 20000 * 57.3)
if len(sys.argv) > 3:
    np.save(Path(sys.argv[3]) / "built.npy", height)
