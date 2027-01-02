# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "scipy", "scikit-image"]
# ///
"""Shape the icebergs, and write them with the field that keeps swimmers out of them.

    uv run scripts/polar/ice.py public/ice/bergs.bin

Each one is broken along flat faces, melted round below the water, fluted by rising bubbles and streams of melt,
and notched where waves have cut it. It floats with 11 to 12% of its ice above the sea, as sea water is that much denser.

The file: length of the header as uint32, the header as JSON, then for each shape and level of detail its points
(int16 x, y, z over 16384, uint8 openness, uint8 thinness, int8 normal and a spare) and its triangles (uint16 or uint32),
and for each shape a coarse field of distances (int8, a 64th of a unit). One unit is half the width of the ice.
"""
import gzip, json, struct, sys
from pathlib import Path

import numpy as np
from scipy import ndimage as nd
from skimage.measure import marching_cubes

LOW, HIGH = np.array([-1.3, -1.5, -1.3]), np.array([1.3, 1.3, 1.3])
FINE = 128
FIELD = 28


def smooth_max(a, b, k):
    h = np.maximum(k - abs(a - b), 0) / k
    return np.maximum(a, b) + h * h * k * 0.25


def noise(rng, shape, size, stretch=(1, 1, 1)):
    """Smooth noise in a box, about -1 to 1. `size` is in cells."""
    small = [max(4, int(n / (size * s)) + 3) for n, s in zip(shape, stretch)]
    a = nd.zoom(rng.normal(0, 1, small), [n / (m - 1) for n, m in zip(shape, small)], order=3)[tuple(slice(0, n) for n in shape)]
    return a / a.std() * 0.5


def planes(rng, count, upright, reach):
    for _ in range(count):
        a = rng.uniform(0, 2 * np.pi)
        y = rng.uniform(-0.25, 0.25) if rng.random() < upright else rng.uniform(0.2, 1.4)
        n = np.array([np.cos(a), y, np.sin(a)])
        yield n / np.linalg.norm(n), rng.uniform(*reach)


def shape(kind, seed):
    rng = np.random.default_rng(seed)
    cell = (HIGH - LOW)[0] / FINE
    x, y, z = np.meshgrid(*[np.arange(a, b, cell) for a, b in zip(LOW, HIGH)], indexing="ij")
    box = x.shape
    big, mid, small = (noise(rng, box, s) for s in (46, 17, 7))
    flute = noise(rng, box, 8, (1, 6, 1))

    crag = 1 - 2 * abs(noise(rng, box, 21)) ** 0.8

    def spire(u, w, cx, cz, top, slope, sides, turn):
        """A broken pyramid, its faces at odd angles and unlike slopes."""
        pick = np.random.default_rng(int(turn * 1000) + seed)
        out = -9.0
        for k in range(sides):
            a = turn + (k + pick.uniform(-0.3, 0.3)) * 2 * np.pi / sides
            out = np.maximum(out, ((u - cx) * np.cos(a) + (w - cz) * np.sin(a)) - slope * pick.uniform(0.6, 1.5) * (top - y))
        return smooth_max(out * 0.85, -0.25 - y - 0.3 * big, 0.3)

    def body(level):
        under = np.clip((level - y) / 0.2 + 0.4, 0, 1)
        soft = 0.012 + 0.22 * under
        u = x + 0.16 * big
        w = z + 0.16 * np.roll(big, 31, 0)
        # Broad at the water, and drawn in to a rough keel.
        keel = lambda wide, deep, squash: np.sqrt((u * 1.02) ** 2 + (w * squash) ** 2 + (np.minimum(y + 0.22, 0) / deep) ** 2 + (np.maximum(y + 0.22, 0) / 0.5) ** 2) * wide - wide * 0.93
        if kind == "table":
            lean = y - 0.09 * x + 0.05 * z
            f = smooth_max(np.hypot(u, w * 1.25) - 0.93 - 0.1 * np.minimum(y, 0), abs(lean + 0.3) - 0.52 - 0.02 * big, soft)
            parts = list(planes(rng_cut(), 9, 1, (0.6, 0.86)))
        elif kind == "peak":
            f = keel(0.8, 1.15, 1.2)
            f = np.minimum(f, spire(u, w, -0.2, 0.05, 1.12, 0.46, 5, 0.3))
            f = np.minimum(f, spire(u, w, 0.42, -0.16, 0.5, 0.55, 4, 1.1))
            f = np.maximum(f, keel(0.7, 1.3, 1.1) - 0.3 * np.clip(y + 0.5, 0, 9))
            parts = list(planes(rng_cut(), 7, 0.6, (0.55, 0.85)))
        elif kind == "dome":
            f = keel(0.9, 1.1, 1.15)
            parts = list(planes(rng_cut(), 2, 0.5, (0.7, 0.9)))
            soft = soft + 0.16
        elif kind == "arch":
            f = keel(0.85, 1.05, 1.5)
            f = np.minimum(f, smooth_max(spire(u, w * 1.5, 0.0, 0, 0.95, 0.75, 6, 0.6), y - 0.62 - 0.1 * x, 0.03))
            hole = np.sqrt(((u - 0.16) * 1.1) ** 2 + ((y - 0.16) * 0.92) ** 2) - 0.33 + 0.07 * mid
            f = smooth_max(f, -hole, 0.03)
            parts = list(planes(rng_cut(), 5, 0.8, (0.62, 0.9)))
        elif kind == "wedge":
            f = np.minimum(keel(0.9, 1.0, 1.1), spire(u, w, -0.55, 0.1, 0.9, 0.8, 5, 0.9))
            f = smooth_max(f, 0.8 * y + 0.5 * x - 0.14 - 0.05 * big, soft)
            parts = list(planes(rng_cut(), 6, 0.9, (0.6, 0.85)))
        elif kind == "dock":
            f = keel(0.85, 1.05, 1.1)
            f = np.minimum(f, spire(u, w, -0.5, 0.05, 0.92, 0.42, 5, 0.2))
            f = np.minimum(f, spire(u, w, 0.5, -0.1, 0.66, 0.46, 4, 0.7))
            f = smooth_max(f, -(np.sqrt((u - 0.06) ** 2 * 3 + (w - 0.6) ** 2 * 0.5 + (y - 0.12) ** 2 * 3) - 0.42), soft)
            parts = list(planes(rng_cut(), 6, 0.8, (0.6, 0.88)))
        elif kind == "floe":
            f = smooth_max(np.hypot(u * 0.97, w * 1.12) - 0.86, abs(y + 0.03 * x) - 0.13, 0.03 + 0.06 * under)
            parts = list(planes(rng_cut(), 7, 1, (0.62, 0.85)))
        else:
            f = np.sqrt(u**2 + (w * 1.2) ** 2 + (y * 1.25) ** 2) - 0.82
            parts = list(planes(rng_cut(), 9, 0.5, (0.42, 0.75)))
        for n, d in parts:
            f = smooth_max(f, n[0] * x + n[1] * y + n[2] * z - d, soft)
        flat = kind == "floe"
        rough = 0.35 if flat else 0.45 if kind == "dome" else 1
        f = f + (0.05 * mid + 0.016 * small - 0.03 * crag * (1 - under)) * rough + 0.03 * flute * (0.45 + 0.55 * under) * (0.3 if flat else 1)
        # Waves cut a notch, and a foot of ice is left below it.
        cut = 0.3 if flat else 1
        f = f + cut * 0.075 * np.exp(-(((y - level) / 0.028) ** 2)) - cut * 0.03 * np.exp(-(((y - level + 0.11) / 0.06) ** 2))
        if kind in ("dome", "peak", "dock", "wedge"):
            # The sea stood elsewhere before the ice last rolled.
            for lean, up in [(0.24, 0.13), (-0.16, 0.27)]:
                f = f + 0.022 * np.exp(-(((y - level - up - lean * x - 0.1 * z) / 0.016) ** 2))
        return f

    rng_cut = lambda: np.random.default_rng(seed + 1000)
    level = 0.0
    for _ in range(7):
        f = body(level)
        solid = f < 0
        above = np.cumsum(solid.sum((0, 2))[::-1])[::-1]
        level = float(np.interp(-0.118 * above[0], -above, y[0, :, 0]))
    f = nd.gaussian_filter(body(level), 0.6)
    parts, n = nd.label(f < 0)
    if n > 1:
        main = 1 + np.argmax(nd.sum_labels(f < 0, parts, np.arange(1, n + 1)))
        f = np.where((parts > 0) & (parts != main), 0.02, f)
    share = (f < 0)[:, y[0, :, 0] > level].sum() / (f < 0).sum()
    return f, cell, level, share


def mesh(f, cell, level, step):
    if step > 1:
        f_, c = nd.zoom(nd.gaussian_filter(f, step * 0.4), 1 / step, order=1), 0
        grid = [np.linspace(a, a + (n - 1) * cell, m) for a, n, m in zip(LOW, f.shape, f_.shape)]
        gaps = [g[1] - g[0] for g in grid]
    else:
        f_, gaps = f, [cell] * 3
    points, faces, _, _ = marching_cubes(np.pad(f_, 1, constant_values=0.5), 0, spacing=gaps)
    points = points - np.array(gaps) + LOW
    at = lambda p, a=f: nd.map_coordinates(a, ((p - LOW) / cell).T, order=1, mode="nearest")
    e = cell * 1.5
    soft = nd.gaussian_filter(f, 1.0)
    normal = np.stack([at(points + np.eye(3)[k] * e, soft) - at(points - np.eye(3)[k] * e, soft) for k in range(3)], 1)
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-6)
    open_ = np.mean([np.clip(at(points + normal * d) / d, 0, 1) for d in (0.05, 0.12, 0.28)], 0)
    thin = 1 - np.clip(np.mean([np.clip(-at(points - normal * d) / d, 0, 1) for d in (0.06, 0.14, 0.3)], 0), 0, 1)
    a, b, c = (points[faces[:, k]] for k in range(3))
    turned = (np.cross(b - a, c - a) * normal[faces[:, 0]]).sum(1).mean() < 0
    points[:, 1] -= level
    return points, normal, open_, thin, faces[:, ::-1] if turned else faces


KINDS = [("table", 3), ("peak", 11), ("dome", 5), ("arch", 21), ("wedge", 8), ("dock", 14), ("bit", 31), ("bit", 47), ("floe", 9), ("floe", 27)]
header, blob = [], bytearray()


def put(a):
    while len(blob) % 4:
        blob.append(0)
    at = len(blob)
    blob.extend(a.tobytes())
    return at


for kind, seed in KINDS:
    f, cell, level, share = shape(kind, seed)
    levels = []
    for step in (1, 2.6, 6) if kind not in ("bit", "floe") else (2, 4, 8):
        p, n, o, t, faces = mesh(f, cell, level, step)
        row = np.zeros(len(p), np.dtype([("p", "<i2", 3), ("s", "u1", 2), ("n", "i1", 3), ("x", "i1")]))
        row["p"] = np.rint(p * 16384)
        row["s"] = np.rint(np.stack([o, t], 1) * 255)
        row["n"] = np.rint(n * 127)
        wide = len(p) > 65535
        levels.append({"points": put(row), "count": len(p), "faces": put(faces.astype("<u4" if wide else "<u2")), "index": int(faces.size), "wide": wide})
    grid = [np.linspace(a, b, FIELD) for a, b in zip(LOW, HIGH)]
    places = np.stack(np.meshgrid(*grid, indexing="ij"), -1).reshape(-1, 3)
    d = nd.distance_transform_edt(f > 0) * cell - nd.distance_transform_edt(f <= 0) * cell
    field = nd.map_coordinates(d, ((places - LOW) / cell).T, order=1, mode="nearest")
    top = float((LOW[1] + np.flatnonzero((f < 0).any((0, 2))).max() * cell) - level)
    deep = float((LOW[1] + np.flatnonzero((f < 0).any((0, 2))).min() * cell) - level)
    header.append({"kind": kind, "levels": levels, "field": put(np.clip(np.rint(field * 64), -127, 127).astype("i1")), "low": [LOW[0], LOW[1] - level, LOW[2]], "top": round(top, 3), "deep": round(deep, 3)})
    print(kind, seed, "above %.3f" % share, "top %.2f deep %.2f" % (top, deep), [l["index"] // 3 for l in levels])

head = json.dumps({"field": FIELD, "size": (HIGH - LOW).tolist(), "shapes": header}, separators=(",", ":")).encode()
head += b" " * (-len(head) % 4)
out = gzip.compress(struct.pack("<I", len(head)) + head + bytes(blob), 9, mtime=0)
Path(sys.argv[1]).write_bytes(out)
print(len(out))
