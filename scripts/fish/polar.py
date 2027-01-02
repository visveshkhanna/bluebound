# /// script
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Paint and pack the fish of Antarctic coasts. Run with uv from the project root."""

import io
import json
from pathlib import Path
import struct
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter

WIDTH, HEIGHT = 768, 448
rng = np.random.default_rng(71)
y, x = np.mgrid[0:HEIGHT, 0:WIDTH]
x, y = (x + 0.5) / WIDTH, (0.5 - (y + 0.5) / HEIGHT) * 0.64
ROOT = 0.845


def mix(a, b, t):
    return np.asarray(a) + (np.asarray(b) - a) * np.clip(t, 0, 1)[..., None]


def step(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def strip(points, n):
    xp, *rest = np.array(points).T
    u = np.linspace(xp[0], xp[-1], n)
    return np.array([u] + [PchipInterpolator(xp, v)(u) for v in rest]).T.round(5).tolist()


slices, traces, blob = [], [], bytearray()
fans = np.zeros((HEIGHT, WIDTH, 4))


def pack(picture):
    data = io.BytesIO()
    whole = np.vstack([picture[..., :3], np.repeat(picture[..., 3:], 3, 2)])
    Image.fromarray(np.clip(whole, 0, 255).astype(np.uint8)).save(data, "WEBP", quality=92, method=6)
    slices.append([len(blob), data.tell()])
    blob.extend(data.getvalue())


def fish(name, h, wide, eye, colours, fin, *, snout=0.5, tail=0.085, fork=0.02, marks=None, pectoral=0.2, shine=0.0, clear=0.72):
    """`h`: half the height of the body behind the head. `snout`: how deep the head is, as a share of that."""
    back, flank, belly = colours
    gill = 0.27
    body = strip(
        [
            (0, 0.02 * snout * 2 * h, -0.14 * h), (0.035, 0.3 * snout * 2 * h, -0.36 * h), (0.11, 0.62 * snout * 2 * h, -0.62 * h), (0.2, 0.93 * h, -0.88 * h),
            (0.3, h, -h), (0.42, 0.93 * h, -0.9 * h), (0.58, 0.7 * h, -0.62 * h), (0.74, 0.41 * h, -0.36 * h), (ROOT, 0.27 * h, -0.27 * h),
        ],
        41,
    )
    # A short first fin runs straight into the long second one.
    dorsal = strip(
        [(0.27, 0.99 * h), (0.3, 1.5 * h), (0.345, 1.42 * h), (0.385, 1.06 * h), (0.42, 1.56 * h), (0.5, 1.55 * h), (0.62, 1.28 * h), (0.74, 0.97 * h), (0.8, 0.62 * h), (0.815, 0.34 * h)], 25
    )
    anal = strip([(0.43, -0.88 * h), (0.47, -1.36 * h), (0.58, -1.24 * h), (0.72, -0.9 * h), (0.79, -0.58 * h), (0.81, -0.32 * h)], 25)
    caudal = strip(
        [(ROOT - 0.016, 0.26 * h, -0.26 * h), (0.88, 0.5 * tail, -0.5 * tail), (0.95, 0.92 * tail, -0.92 * tail), (0.985, tail, -tail), (1, 0.93 * tail, -0.93 * tail)], 13
    )
    i = len(traces)
    traces.append(
        dict(
            name=name, body=body, wide=wide, round=0.7, eye=eye, dorsal=dorsal, anal=anal, tail=caudal,
            pelvic=[[0.215, -0.84 * h], [0.27, -0.95 * h], [0.37, -1.5 * h], [0.27, -1.34 * h]],
            pectoral=[gill + 0.015, -0.2 * h, pectoral], fin=[i / 8, 0, 1 / 8, 1 / 4], picture=[1, 0, -1 / 0.64, 0.5],
        )
    )
    bx, top, low = np.array(body).T
    up, down = np.interp(x, bx, top), np.interp(x, bx, low)
    v = np.where(y > 0, y / np.maximum(up, 1e-3), -y / np.minimum(down, -1e-3))
    inside = (y < up + 0.004) & (y > down - 0.004) & (x < ROOT + 0.004)
    grain = rng.normal(size=x.shape)
    cloud = gaussian_filter(rng.normal(size=x.shape), 13) * 40
    mottle = gaussian_filter(rng.normal(size=x.shape), 4) * 13
    tone = mix(mix(flank, back, step(-0.1, 0.85, v)), belly, step(-0.1, -0.8, v))
    if marks:
        tone = marks(tone, v, cloud, mottle)
    # Scales, and the two lateral lines that these fish have.
    row = v * 15 + np.sin(6 * x) * 0.5
    col = x * 62 + 0.5 * (np.floor(row) % 2)
    scales = np.hypot(col % 1 - 0.5, row % 1 - 0.5)
    behind = step(gill, gill + 0.05, x)
    tone *= 1 + ((0.08 + shine) * np.sin(scales * 9) * behind + 0.035 * mottle)[..., None]
    for at, a, b in ((0.52, gill, 0.74), (0.02, 0.56, ROOT)):
        tone *= 1 - 0.3 * (np.exp(-(((v - at) / 0.045) ** 2)) * (x > a) * (x < b) * (0.6 + 0.4 * np.cos(x * 420)))[..., None]
    # The gill cover, the cheek and the mouth.
    arc = x - gill - 0.012 + 0.07 * (v + 0.15) ** 2
    tone *= 1 - 0.34 * np.exp(-((arc / 0.007) ** 2))[..., None]
    tone *= 1 - 0.14 * np.exp(-(((x - 0.19 + 0.06 * v * v) / 0.006) ** 2))[..., None] * (v < 0.3)[..., None]
    jaw = y + 0.1 * h + (0.28 * h) * step(0, 0.13, x)
    tone *= 1 - 0.6 * (np.exp(-((jaw / 0.0028) ** 2)) * (x < 0.125))[..., None]
    ex, ey, er = eye
    r = np.hypot(x - ex, (y - ey) * 1.08) / er
    tone = mix(tone, [34, 31, 28], (1.12 - r) * 14)
    tone = mix(tone, [178, 170, 138], (1 - r) * 12)
    tone = mix(tone, [12, 13, 16], (0.66 - r) * 15)
    tone = mix(tone, [248, 250, 244], 1.3 - ((x - ex + 0.22 * er) ** 2 + (y - ey - 0.3 * er) ** 2) / (0.17 * er) ** 2)
    rays = np.where(x > ROOT, np.arctan2(y, x - ROOT + 0.05) * 58, (x - abs(y) * 0.5) * 330)
    bars = 1 - 0.3 * step(0.1, 0.6, np.sin(x * 95 + abs(y) * 120)) * (1 if marks else 0.3)
    blade = np.asarray(fin) * ((1 + 0.17 * np.cos(rays) + 0.03 * grain) * bars)[..., None]
    colour = np.where(inside[..., None], tone, blade) * (1 + 0.03 * grain)[..., None]
    cover = np.where(inside, 255, 255 * clear * (0.72 + 0.28 * np.cos(rays)))
    cover = np.where(x > 1 - fork * (1 - np.minimum(1, abs(y) / tail) ** 1.4), 0, cover)
    pack(np.dstack([colour, cover]))
    b, a = np.mgrid[-0.5 : 0.5 : complex(0, HEIGHT // 4), 0 : 1 : complex(0, WIDTH // 8)]
    # Broad round fans, on which these fish prop themselves up.
    fan = np.cos(52 * np.arctan2(b, a + 0.09))
    alpha = np.clip(14 * (1 - np.hypot(a, b * 2.02)), 0, 1) * np.clip(25 * (0.05 + 0.8 * a - abs(b)), 0, 1)
    fans[: HEIGHT // 4, i * WIDTH // 8 : (i + 1) * WIDTH // 8] = np.dstack([np.asarray(fin) * ((1 + 0.2 * fan) * (1 - 0.16 * (np.sin(a * 26) > 0.3)))[..., None], alpha * 255 * clear * (0.74 + 0.26 * fan)])


def emerald(tone, v, cloud, mottle):
    bars = np.sin(x * 33 + 0.5 * np.sin(v * 3)) + 0.5 * cloud + 0.35 * mottle
    tone = mix(tone, [62, 48, 36], (bars - 0.15) * 0.9 * step(-0.75, 0.1, v))
    tone = mix(tone, [206, 190, 158], (-mottle - 0.9) * 0.9)
    return mix(tone, [66, 52, 42], step(0.9, 1.7, mottle + cloud * 0.3) * (x < 0.3))


def bald(tone, v, cloud, mottle):
    bars = np.sin(x * 46) + 0.5 * cloud
    tone = mix(tone, [70, 74, 68], (bars - 0.5) * 0.55 * step(-0.3, 0.3, v))
    return mix(tone, [48, 50, 48], (mottle - 1.15) * 1.6 * step(-0.2, 0.3, v))


def ice(tone, v, cloud, mottle):
    bars = np.sin(x * 29 + 0.9 + 0.4 * np.sin(v * 4)) + 0.35 * cloud
    tone = mix(tone, [62, 68, 74], (bars - 0.2) * 0.62 * step(-0.7, 0.2, v))
    return mix(tone, [54, 58, 64], (mottle - 1.1) * 1.2 * step(-0.3, 0.3, v))


fish("emerald-rockcod", 0.098, 0.15, [0.108, 0.034, 0.026], ([116, 96, 72], [158, 138, 106], [214, 202, 178]), [150, 126, 92], marks=emerald, pectoral=0.22)
fish("bald-rockcod", 0.084, 0.118, [0.1, 0.022, 0.025], ([92, 96, 86], [150, 156, 146], [216, 220, 212]), [128, 130, 112], tail=0.088, fork=0.05, marks=bald, pectoral=0.19, shine=0.06, clear=0.6)
fish("blackfin-icefish", 0.082, 0.128, [0.168, 0.036, 0.024], ([118, 124, 130], [176, 184, 188], [222, 226, 226]), [66, 72, 80], snout=0.36, tail=0.078, marks=ice, pectoral=0.24, clear=0.62)
fish("silverfish", 0.07, 0.082, [0.088, 0.016, 0.027], ([132, 138, 148], [196, 198, 206], [232, 230, 232]), [188, 184, 190], tail=0.094, fork=0.11, pectoral=0.15, shine=0.14, clear=0.45)
pack(fans)
header = json.dumps(dict(size=[WIDTH, HEIGHT], pictures=slices, fish=traces), separators=(",", ":")).encode()
Path("public/life/polar.bin").write_bytes(struct.pack("<I", len(header)) + header + blob)
