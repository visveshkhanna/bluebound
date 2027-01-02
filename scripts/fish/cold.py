# /// script
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Paint and pack fish of cold and temperate coasts. Run with uv from the project root.

    uv run --script scripts/fish/cold.py [--sheet preview.png]

Every picture is drawn here from field-guide descriptions. No photograph is used.
"""

import io
import json
from pathlib import Path
import struct
import sys
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter

WIDE, HIGH = 768, 448
ROOT = 0.815
y, x = np.mgrid[0:HIGH, 0:WIDE]
x, y = (x + 0.5) / WIDE, (0.5 - (y + 0.5) / HIGH) * 0.64

# x, and the back and the belly as shares of the greatest half height.
ROUND = [(0, 0.03, -0.09), (0.028, 0.25, -0.24), (0.105, 0.58, -0.52), (0.22, 0.88, -0.85), (0.36, 1, -1), (0.5, 0.93, -0.86), (0.65, 0.62, -0.55), (0.77, 0.29, -0.29), (ROOT, 0.28, -0.28)]
STEEP = [(0, 0.0, -0.14), (0.028, 0.3, -0.3), (0.105, 0.8, -0.62), (0.2, 1.0, -0.88), (0.36, 1, -1), (0.5, 0.92, -0.88), (0.65, 0.66, -0.6), (0.77, 0.34, -0.32), (ROOT, 0.32, -0.3)]
LONG = [(0, 0.12, -0.16), (0.028, 0.42, -0.5), (0.105, 0.78, -0.82), (0.22, 1, -1), (0.36, 0.97, -1.04), (0.5, 0.78, -0.82), (0.65, 0.48, -0.5), (0.77, 0.24, -0.24), (ROOT, 0.2, -0.2)]
BROAD = [(0, 0.2, -0.3), (0.03, 0.62, -0.6), (0.11, 1.02, -0.86), (0.22, 1, -0.95), (0.36, 0.86, -0.9), (0.5, 0.62, -0.62), (0.65, 0.4, -0.38), (0.77, 0.24, -0.22), (ROOT, 0.2, -0.2)]

ONE = [(0.235, 0.86), (0.28, 1.24), (0.39, 1.3), (0.52, 1.24), (0.6, 1.3), (0.69, 1.14), (0.76, 0.69), (0.771, 0.31)]
SPINY = [(0.2, 0.9), (0.25, 1.5), (0.34, 1.55), (0.43, 1.3), (0.47, 1.12), (0.53, 1.42), (0.62, 1.3), (0.71, 0.8), (0.75, 0.36)]
LOW = [(0.24, 0.9), (0.3, 1.24), (0.5, 1.2), (0.66, 1.06), (0.74, 0.72), (0.768, 0.3)]
COD = [(0.27, 0.97), (0.3, 1.9), (0.35, 1.7), (0.41, 0.94), (0.43, 0.88), (0.46, 1.62), (0.55, 1.0), (0.6, 0.6), (0.62, 0.55), (0.645, 1.2), (0.72, 0.68), (0.765, 0.28)]
ONE_UNDER = [(0.492, -0.81), (0.53, -1.19), (0.621, -1.16), (0.702, -0.9), (0.757, -0.36)]
COD_UNDER = [(0.44, -0.92), (0.48, -1.6), (0.56, -1.02), (0.6, -0.62), (0.62, -0.56), (0.65, -1.2), (0.72, -0.7), (0.765, -0.28)]


def mix(a, b, t):
    return np.asarray(a) + (np.asarray(b) - a) * np.clip(t, 0, 1)[..., None]


def strip(points, n):
    xp, *rest = np.array(points, float).T
    u = np.linspace(xp[0], xp[-1], n)
    return np.array([u] + [PchipInterpolator(xp, v)(u) for v in rest]).T.round(5).tolist()


def blobs(grain, size, strength):
    f = gaussian_filter(grain, size)
    return f / f.std() * strength


class Pack:
    def __init__(self, seed):
        self.rng = np.random.default_rng(seed)
        self.slices, self.traces, self.blob = [], [], bytearray()
        self.fans = np.zeros((HIGH, WIDE, 4))
        self.sheet = []

    def add(self, picture):
        data = io.BytesIO()
        whole = np.vstack([picture[..., :3], np.repeat(picture[..., 3:], 3, 2)])
        Image.fromarray(np.clip(whole, 0, 255).astype(np.uint8)).save(data, "WEBP", quality=90, method=6)
        self.slices.append([len(self.blob), data.tell()])
        self.blob.extend(data.getvalue())

    def fish(self, name, h, w, eye, back, flank, belly, fin, tail, fork, marks=None, form=ROUND, dorsal=ONE, anal=ONE_UNDER, side=0.19, round_=0.61, scales=1.0, iris=(205, 176, 104)):
        gill = eye[0] * 1.65
        body = strip([(a, b * h, c * h) for a, b, c in form], 41)
        i = len(self.traces)
        self.traces.append(dict(
            name=name, body=body, wide=w, round=round_, eye=eye, dorsal=strip([(a, b * h) for a, b in dorsal], 25), anal=strip([(a, b * h) for a, b in anal], 25),
            tail=strip([(0.799, h * 0.24, -h * 0.24), (0.84, h * 0.34, -h * 0.34), (0.94, tail * 0.83, -tail * 0.83), (0.99, tail, -tail), (1, tail * 0.91, -tail * 0.91)], 13),
            pelvic=[[0.276, -0.86 * h], [0.327, -0.9 * h], [0.43, -1.3 * h], [0.34, -1.26 * h]], pectoral=[gill, -0.1 * h, side], fin=[i / 8, 0, 1 / 8, 1 / 4], picture=[1, 0, -1 / 0.64, 0.5],
        ))
        bx, top, low = np.array(body).T
        v = y / h
        inside = (y < np.interp(x, bx, top) + 0.004) & (y > np.interp(x, bx, low) - 0.004) & (x < ROOT + 0.004)
        grain = self.rng.normal(size=x.shape)
        tone = mix(mix(flank, back, v * 1.1 + 0.05), belly, -v * 1.3 - 0.12)
        here = dict(v=v, h=h, grain=grain, rng=self.rng, gill=gill, blade=np.asarray(fin, float) * np.ones(x.shape + (1,)))
        if marks:
            tone = marks(tone, here)
        arc = x - gill + 0.06 * v**2 - 0.02 * v
        tone = tone * (1 - 0.2 * np.exp(-((arc / 0.008) ** 2))[..., None])
        mouth = (x < eye[0] * 0.72) & (np.abs(y + 0.012 + 0.07 * x) < 0.0024)
        tone = tone * (1 - 0.55 * mouth[..., None])
        row = v * 13 + np.sin(6 * x) * 0.5
        col = x * 52 + 0.5 * (np.floor(row) % 2)
        scale = np.hypot(col % 1 - 0.5, row % 1 - 0.5)
        glint = (np.sin(scale * 10) * 0.05 + 0.04 * np.sin(row * 6.28)) * scales + blobs(grain, 1.8, 0.028)
        tone = tone * (1 + glint[..., None] * np.clip(28 * arc, 0, 1)[..., None])
        ex, ey, er = eye
        r = np.hypot(x - ex, y - ey) / er
        tone = mix(tone, np.array(back) * 0.55, (1.14 - r) * 12)
        tone = mix(tone, iris, (1 - r) * 12)
        tone = mix(tone, [15, 14, 16], (0.72 - r) * 15)
        tone = mix(tone, [246, 246, 232], 1.3 - ((x - ex + 0.24 * er) ** 2 + (y - ey - 0.3 * er) ** 2) / (0.17 * er) ** 2)
        rays = np.where(x > ROOT, np.arctan2(y, x - ROOT + 0.046) * 62, (x - abs(y) * 0.32) * 350)
        blade = here["blade"] * (1 + 0.12 * np.cos(rays) + 0.03 * grain)[..., None]
        colour = np.where(inside[..., None], tone, blade) * (1 + 0.024 * grain + blobs(grain, 6, 0.03))[..., None]
        cover = np.where(inside, 255, 190 + 32 * np.cos(rays))
        cover = np.where(x > 1 - fork * (1 - np.minimum(1, abs(y) / tail) ** 1.36), 0, cover)
        picture = np.dstack([colour, cover])
        self.add(picture)
        dx, dt = np.array(self.traces[-1]["dorsal"]).T
        ax, at = np.array(self.traces[-1]["anal"]).T
        up = (x > dx[0]) & (x < dx[-1]) & (y > 0) & (y < np.interp(x, dx, dt))
        down = (x > ax[0]) & (x < ax[-1]) & (y < 0) & (y > np.interp(x, ax, at))
        end = (x >= ROOT - 0.01) & (abs(y) < np.interp(x, [0.799, 0.84, 0.94, 0.99, 1], [h * 0.24, h * 0.34, tail * 0.83, tail, tail * 0.91]))
        self.sheet.append(np.where((inside | ((up | down | end) & (cover > 0)))[..., None], colour, [70, 110, 112]))
        b, a = np.mgrid[-0.5 : 0.5 : complex(0, HIGH // 4), 0 : 1 : complex(0, WIDE // 8)]
        fan = np.cos(67 * np.arctan2(b, a + 0.11))
        alpha = np.clip(14 * (1 - np.hypot(a, b * 1.84)), 0, 1) * np.clip(25 * (0.04 + 0.56 * a - abs(b)), 0, 1)
        self.fans[: HIGH // 4, i * WIDE // 8 : (i + 1) * WIDE // 8] = np.dstack([np.asarray(fin) * (1 + 0.17 * fan)[..., None], alpha * (153 + 61 * fan)])

    def write(self, file):
        self.add(self.fans)
        header = json.dumps(dict(size=[WIDE, HIGH], pictures=self.slices, fish=self.traces), separators=(",", ":")).encode()
        Path(file).write_bytes(struct.pack("<I", len(header)) + header + self.blob)


def near(a, b, width):
    return np.exp(-(((a - b) / width) ** 2))


def line(at, width, colour, much=1.0):
    """A stripe from head to tail at height `at`, a function of x in shares of the half height."""
    return lambda t, o: mix(t, colour, 1.25 * much * near(o["v"], at(x), width) * (x > o["gill"] * 0.9))


def spots(colour, many, size, where, much=1.0):
    def paint(t, o):
        for _ in range(many):
            u, q = o["rng"].uniform(*where[0]), o["rng"].uniform(*where[1]) * o["h"]
            s = size * o["rng"].uniform(0.6, 1.3)
            t = mix(t, colour, (1.5 - ((x - u) ** 2 + (y - q) ** 2) / s**2) * much)
        return t
    return paint


def clouds(colour, size, edge, much=1.0, seedless=1):
    return lambda t, o: mix(t, colour, (blobs(o["grain"], size, 1) * seedless - edge) * 2.2 * much)


def bars(colour, places, width, low=-0.7, much=1.0, slant=0.0):
    def paint(t, o):
        for p in places:
            t = mix(t, colour, 1.4 * much * near(x, p + slant * o["v"], width) * np.clip((o["v"] - low) * 4, 0, 1))
        return t
    return paint


def both(*list_):
    def paint(t, o):
        for f in list_:
            t = f(t, o)
        return t
    return paint


def finned(colour, where):
    """Paints the fins where `where(x, v)` holds."""
    def paint(t, o):
        o["blade"] = mix(o["blade"], colour, where(x, o["v"]).astype(float))
        return t
    return paint


def cuckoo(t, o):
    wave = 0.16 * np.sin(x * 46) + 0.1 * np.sin(x * 83 + 1)
    fade = lambda end: np.clip((end - x) * 9, 0, 1)
    blue = near(o["v"], 0.34 + wave * 0.6, 0.2) * fade(0.68) + near(o["v"], -0.2 + wave, 0.13) * fade(0.56) + fade(0.26) * near(o["v"], 0.55, 0.35)
    t = mix(t, [36, 92, 205], blue * 1.5)
    return mix(t, [30, 74, 180], (np.clip(x - 0.64, 0, 1) * 3) * near(o["v"], 0.1, 0.4))


def ballan(t, o):
    t = mix(t, [196, 196, 150], (blobs(o["grain"], 5, 1) - 0.7) * 1.7)
    return mix(t, [86, 58, 32], (blobs(o["grain"], 9, 1) - 0.5) * 1.1)


def ornate(t, o):
    stripes = 0.5 + 0.5 * np.sin(x * 260)
    t = mix(t, [46, 120, 66], stripes * 0.75 * (x > 0.25))
    t = mix(t, [40, 132, 190], 1.3 * near(x, 0.265, 0.014))
    lines = np.abs(np.sin(x * 70 + 9 * np.abs(o["v"]))) < 0.22
    t = mix(t, [60, 160, 205], (lines & (x < 0.25)).astype(float) * 0.9)
    return mix(t, [214, 92, 48], (x < 0.25) * 0.55)


atlantic = Pack(41)
lateral = line(lambda u: 0.42 - 0.36 * np.clip((u - 0.42) * 4, 0, 1), 0.055, [226, 224, 196])
atlantic.fish("cod", 0.105, 0.135, [0.118, 0.034, 0.02], [88, 82, 50], [134, 124, 82], [226, 222, 206], [112, 102, 68], 0.1, 0.02, both(clouds([92, 74, 38], 7, 0.7, 0.5), spots([96, 66, 30], 190, 0.0058, [(0.08, 0.78), (-0.35, 0.95)], 0.7), lateral), LONG, COD, COD_UNDER, 0.13, scales=0.35)
atlantic.fish("pollack", 0.1, 0.118, [0.112, 0.03, 0.021], [64, 70, 44], [128, 122, 68], [214, 208, 176], [92, 88, 56], 0.11, 0.045, both(clouds([150, 126, 52], 8, 0.6, 0.45), line(lambda u: 0.62 - 0.5 * np.clip((u - 0.27) * 5, 0, 1), 0.05, [52, 54, 34])), LONG, COD, COD_UNDER, 0.12, scales=0.35)
atlantic.fish("saithe", 0.1, 0.12, [0.1, 0.026, 0.017], [38, 52, 54], [112, 126, 128], [222, 226, 224], [58, 68, 70], 0.118, 0.06, line(lambda u: 0.28 + 0 * u, 0.045, [232, 236, 232]), LONG, COD, COD_UNDER, 0.115, scales=0.35)
atlantic.fish("ballan", 0.158, 0.145, [0.142, 0.05, 0.02], [84, 84, 46], [132, 124, 72], [186, 158, 104], [112, 98, 58], 0.118, 0.0, ballan, ROUND, LOW, scales=1.9)
atlantic.fish("cuckoo", 0.115, 0.118, [0.135, 0.036, 0.018], [206, 96, 30], [238, 140, 38], [246, 178, 84], [236, 134, 42], 0.098, 0.0, both(cuckoo, finned([40, 92, 210], lambda u, v: (abs(v) > 1.16) | (u > 0.95))), ROUND, LOW)
atlantic.fish("goldsinny", 0.125, 0.115, [0.13, 0.038, 0.024], [150, 92, 52], [190, 126, 78], [222, 186, 142], [186, 128, 82], 0.1, 0.0, both(bars([150, 84, 48], [0.3, 0.42, 0.54, 0.66], 0.02, -0.8, 0.4), spots([24, 20, 18], 1, 0.019, [(0.788, 0.789), (0.2, 0.21)], 2), finned([38, 28, 24], lambda u, v: (u < 0.31) & (v > 0.9))), ROUND, LOW)
atlantic.fish("polarCod", 0.08, 0.095, [0.095, 0.026, 0.024], [96, 84, 70], [156, 148, 136], [224, 224, 220], [84, 80, 78], 0.1, 0.07, spots([64, 54, 46], 260, 0.003, [(0.05, 0.8), (0.0, 0.95)], 0.7), LONG, COD, COD_UNDER, 0.12, scales=0.3)
atlantic.fish("sculpin", 0.12, 0.2, [0.1, 0.075, 0.02], [82, 62, 46], [134, 104, 74], [212, 190, 156], [136, 104, 70], 0.09, 0.0, both(clouds([54, 40, 32], 9, 0.1, 0.8), bars([52, 38, 30], [0.34, 0.52, 0.68], 0.03, -0.5, 0.8), spots([226, 208, 172], 60, 0.006, [(0.1, 0.7), (-0.95, -0.2)], 0.7)), BROAD, SPINY, ONE_UNDER, 0.25, scales=0.1)
atlantic.write("public/life/atlantic.bin")

north = Pack(42)
north.fish("greenling", 0.118, 0.13, [0.1, 0.045, 0.018], [84, 88, 84], [136, 138, 128], [188, 186, 170], [118, 116, 98], 0.095, 0.0, both(clouds([150, 128, 92], 8, 0.5, 0.5), spots([52, 126, 190], 46, 0.009, [(0.07, 0.42), (-0.35, 0.9)]), spots([170, 92, 46], 60, 0.004, [(0.07, 0.44), (-0.5, 0.9)])), LONG, LOW, ONE_UNDER, 0.18)
north.fish("blackRockfish", 0.15, 0.15, [0.125, 0.046, 0.027], [34, 38, 42], [74, 80, 84], [168, 172, 170], [36, 40, 44], 0.125, 0.02, both(clouds([30, 34, 38], 6, 0.3, 0.8), spots([24, 26, 30], 80, 0.006, [(0.2, 0.75), (0.2, 1.3)], 0.8)), ROUND, SPINY, side=0.22)
north.fish("copperRockfish", 0.168, 0.16, [0.135, 0.056, 0.027], [120, 66, 40], [168, 102, 62], [226, 196, 164], [112, 66, 46], 0.12, 0.0, both(clouds([92, 46, 30], 11, 0.2, 0.9), line(lambda u: 0.14 + 0 * u, 0.14, [232, 196, 160], 0.9), bars([104, 52, 36], [0.06], 0.03, -0.3, 0.5, 0.05)), ROUND, SPINY, side=0.23)
north.fish("stripedPerch", 0.2, 0.11, [0.11, 0.045, 0.025], [150, 84, 40], [206, 128, 58], [226, 164, 92], [190, 104, 52], 0.13, 0.05, lambda t, o: mix(t, [58, 128, 200], 1.5 * (np.sin(o["v"] * 26 + 0.8 * np.sin(x * 5)) - 0.1) * (x > 0.12)), ROUND, ONE)
north.write("public/life/northpacific.bin")

inner = Pack(43)
inner.fish("chromis", 0.168, 0.13, [0.11, 0.045, 0.034], [48, 38, 34], [84, 66, 52], [112, 88, 66], [46, 36, 34], 0.15, 0.13, lambda t, o: mix(t, [150, 118, 76], 0.5 * (np.sin(o["v"] * 20) > 0.2)), STEEP, ONE, scales=2.2)
inner.fish("salema", 0.138, 0.12, [0.1, 0.036, 0.029], [104, 122, 128], [176, 188, 188], [226, 230, 226], [132, 142, 142], 0.125, 0.085, lambda t, o: mix(t, [224, 172, 48], 1.35 * np.clip(np.sin(o["v"] * 21 + 0.6) * 2 - 0.9, 0, 1) * (x > 0.14)), ROUND, LOW, iris=(226, 190, 70))
inner.fish("ornateWrasse", 0.108, 0.105, [0.12, 0.034, 0.018], [92, 104, 40], [148, 158, 58], [188, 190, 96], [70, 130, 160], 0.11, 0.06, ornate, ROUND, LOW, side=0.17)
inner.fish("bream", 0.2, 0.125, [0.125, 0.05, 0.028], [126, 138, 142], [184, 194, 194], [228, 232, 228], [150, 156, 156], 0.14, 0.08, both(lambda t, o: mix(t, [110, 104, 72], 0.35 * (np.sin(o["v"] * 24) > 0.5)), bars([22, 22, 26], [0.235], 0.022, -0.5, 1.6, -0.02), bars([22, 22, 26], [0.735], 0.022, -2, 1.7)), STEEP, LOW)
inner.write("public/life/mediterranean.bin")

south = Pack(44)
south.fish("groper", 0.17, 0.17, [0.15, 0.06, 0.016], [30, 62, 124], [40, 88, 168], [62, 108, 176], [34, 74, 156], 0.13, 0.0, both(lambda t, o: mix(t, [214, 128, 52], 1.5 * np.clip(np.sin(np.hypot(x - 0.15, (y - 0.06) * 1.2) * 190) - 0.55, 0, 1) * (np.hypot(x - 0.15, y - 0.06) < 0.07)), clouds([24, 50, 104], 9, 0.7, 0.6)), STEEP, LOW, scales=2.1)
south.fish("mado", 0.168, 0.11, [0.105, 0.04, 0.03], [176, 160, 92], [226, 218, 186], [240, 238, 226], [226, 196, 62], 0.13, 0.05, lambda t, o: mix(t, [66, 44, 34], 2.2 * np.clip(np.sin(o["v"] * 11.5 + 2.1 - 1.2 * (x - 0.3)) - 0.28, 0, 1) * (x > 0.03)), STEEP, ONE)
south.fish("spotty", 0.14, 0.125, [0.12, 0.042, 0.022], [122, 112, 74], [176, 164, 118], [222, 212, 176], [164, 152, 104], 0.108, 0.0, both(spots([26, 24, 26], 1, 0.03, [(0.475, 0.476), (0.33, 0.34)], 2.2), bars([128, 112, 70], [0.3, 0.42, 0.56, 0.68], 0.022, -0.2, 0.5)), ROUND, LOW, scales=1.6)
south.fish("blueCod", 0.105, 0.14, [0.105, 0.05, 0.019], [44, 92, 128], [92, 146, 166], [220, 226, 220], [84, 128, 142], 0.1, 0.0, both(line(lambda u: 0.24 + 0 * u, 0.2, [126, 92, 62], 0.6), clouds([40, 84, 116], 7, 0.9, 0.4)), LONG, LOW, ONE_UNDER, 0.2)
south.fish("hottentot", 0.165, 0.135, [0.12, 0.046, 0.024], [86, 84, 66], [138, 134, 108], [186, 180, 150], [72, 68, 54], 0.13, 0.055, bars([96, 88, 64], [0.28, 0.38, 0.48, 0.58, 0.68], 0.016, -0.6, 0.45), STEEP, LOW, scales=1.9)
south.fish("rockcod", 0.115, 0.17, [0.1, 0.062, 0.022], [96, 84, 62], [150, 134, 102], [214, 206, 184], [146, 130, 98], 0.085, 0.0, both(bars([66, 54, 40], [0.3, 0.4, 0.5, 0.6, 0.7], 0.024, -0.6, 0.85, 0.02), clouds([70, 58, 44], 6, 0.6, 0.7)), BROAD, SPINY, ONE_UNDER, 0.22, scales=0.6)
south.write("public/life/southern.bin")

if "--sheet" in sys.argv:
    tiles = [np.clip(p, 0, 255).astype(np.uint8)[60:-60, :] for pack in (atlantic, north, inner, south) for p in pack.sheet]
    while len(tiles) % 4:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.hstack(tiles[k : k + 4]) for k in range(0, len(tiles), 4)]
    Image.fromarray(np.vstack(rows)).resize((1536, 328 * len(rows) // 2)).save(sys.argv[sys.argv.index("--sheet") + 1])
