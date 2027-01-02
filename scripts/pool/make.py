# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy"]
# ///
"""Lays out the fifty metre pool: its basin, deck, platform, stand, clubhouse and the banks around them.

    uv run scripts/pool/make.py public/sites/fifty-metre-pool

The measurements are in site.json under "pool", where the game reads them too. Heights are above the water.
"""
import gzip, json, sys
from pathlib import Path

import numpy as np

root = Path(sys.argv[1])
info = json.loads((root / "site.json").read_text())
pool, near, far = info["pool"], info["grid"], info["far"]
DECK, RIM = pool["deck"], 5.6


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def inside(x, z, a, room=0.0):
    return (x >= a["west"] + room) & (x <= a["east"] - room) & (z >= a["north"] + room) & (z <= a["south"] - room)


def lie(grid):
    x = grid["x"] + np.arange(grid["width"]) * grid["cell"]
    z = grid["z"] + np.arange(grid["height"]) * grid["cell"]
    return np.meshgrid(x, z)


def land(x, z):
    """A level court in a hollow of low green hills."""
    court = pool["court"]
    out = np.maximum.reduce([court["west"] - x, x - court["east"], court["north"] - z, z - court["south"]])
    h = DECK + (RIM - DECK) * np.clip(out / 6.4, 0, 1)
    away = np.hypot(x, z)
    roll = np.sin(x / 97 + 1.3) * np.cos(z / 121) + 0.6 * np.sin((x + z) / 61) + 0.4 * np.cos((x - 2 * z) / 173)
    return h + smooth(95, 420, away) * (9 + 7 * roll) + smooth(500, 2400, away) * (70 + 34 * roll)


def built(x, z):
    h = land(x, z)
    h = np.where(inside(x, z, pool["paved"]), DECK, h)
    basin = pool["basin"]
    zs, depths = zip(*sorted(pool["floor"]))
    floor = -np.interp(z, zs, depths)
    h = np.where(inside(x, z, basin, 0.02), floor, h)
    steps = pool["steps"]
    shallow = -np.interp(steps["north"], zs, depths)
    t = (x - basin["east"]) / (steps["east"] - basin["east"])
    h = np.where(inside(x, z, {**steps, "west": basin["east"] - 0.02}), shallow + (DECK - shallow) * np.clip(t, 0, 1), h)
    p = pool["platform"]
    h = np.where(inside(x, z, p), p["height"], h)
    s = {**p, "south": p["north"], "north": p["north"] - p["stairs"]}
    rise = np.clip((z - s["north"]) / p["stairs"], 0, 1)
    h = np.where(inside(x, z, s), DECK + (p["height"] - DECK) * rise, h)
    wide = (basin["east"] - basin["west"]) / pool["lanes"]
    beside = np.abs((x - basin["west"]) % wide - wide / 2) < 0.26
    h = np.where(beside & (np.abs(x) < basin["east"]) & (z > basin["south"] + 0.1) & (z < basin["south"] + 0.76), DECK + 0.56, h)
    for k, tier in enumerate(pool["stand"]["tiers"]):
        a = {**pool["stand"], "west": tier}
        h = np.where(inside(x, z, a, 0.1), DECK + 0.45 * (k + 1), h)
    return np.where(inside(x, z, pool["clubhouse"], 0.3), DECK + 3.7, h)


def write(name, grid, heights):
    cm = np.round((heights - grid["base"]) * 100).astype(np.int64)
    deltas = np.diff(cm, axis=1, prepend=0)
    assert abs(deltas).max() < 32768
    (root / name).write_bytes(gzip.compress(deltas.astype("<i2").tobytes(), 9, mtime=0))
    print(name, (root / name).stat().st_size)


write("height.dat", near, built(*lie(near)))
write("far.dat", far, land(*lie(far)))
