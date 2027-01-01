# /// script
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Paint and pack California reef fish. Run with uv from the project root."""

import io
import json
from pathlib import Path
import struct
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter

width, height = 768, 448
rng = np.random.default_rng(153)
y, x = np.mgrid[0:height, 0:width]
x, y = (x + 0.5) / width, (0.5 - (y + 0.5) / height) * 0.64


def mix(a, b, t):
    return np.asarray(a) + (np.asarray(b) - a) * np.clip(t, 0, 1)[..., None]


def strip(points, n):
    xp, *rest = np.array(points).T
    u = np.linspace(xp[0], xp[-1], n)
    return np.array([u] + [PchipInterpolator(xp, v)(u) for v in rest]).T.round(5).tolist()


def pack(picture):
    data = io.BytesIO()
    whole = np.vstack([picture[..., :3], np.repeat(picture[..., 3:], 3, 2)])
    Image.fromarray(np.clip(whole, 0, 255).astype(np.uint8)).save(data, "WEBP", quality=92, method=6)
    slices.append([len(blob), data.tell()])
    blob.extend(data.getvalue())


slices, traces, blob = [], [], bytearray()
fans = np.zeros((height, width, 4))


def fish(name, h, w, eye, back, flank, belly, fin, tail, fork, forehead=0.55):
    root = 0.815
    gill = eye[0] * 1.65
    body = strip(
        [
            (0, 0.035 * h, -0.09 * h),
            (0.028, 0.25 * h, -0.24 * h),
            (0.105, h * forehead, -h * 0.52),
            (0.22, h * 0.86, -h * 0.85),
            (0.36, h, -h),
            (0.5, h * 0.93, -h * 0.86),
            (0.65, h * 0.62, -h * 0.55),
            (0.77, h * 0.29, -h * 0.29),
            (root, h * 0.28, -h * 0.28),
        ],
        41,
    )
    dorsal = strip(
        [
            (0.235, 0.86 * h),
            (0.28, 1.27 * h),
            (0.39, 1.34 * h),
            (0.52, 1.26 * h),
            (0.6, 1.29 * h),
            (0.69, 1.14 * h),
            (0.76, 0.69 * h),
            (0.771, 0.31 * h),
        ],
        25,
    )
    if name in ("garibaldi", "kelp-bass", "opaleye"):
        for j in range(2, 16, 2):
            dorsal[j][1] -= 0.056 * h
    anal = strip(
        [(0.492, -0.81 * h), (0.53, -1.19 * h), (0.621, -1.18 * h), (0.702, -0.91 * h), (0.757, -0.36 * h)], 25
    )
    caudal = strip(
        [
            (0.799, h * 0.255, -h * 0.255),
            (0.84, h * 0.36, -h * 0.36),
            (0.94, tail * 0.83, -tail * 0.83),
            (0.99, tail, -tail),
            (1, tail * 0.91, -tail * 0.91),
        ],
        13,
    )
    i = len(traces)
    traces.append(
        dict(
            name=name,
            body=body,
            wide=w,
            round=0.61,
            eye=eye,
            dorsal=dorsal,
            anal=anal,
            tail=caudal,
            pelvic=[[0.296, -0.88 * h], [0.347, -0.88 * h], [0.463, -1.32 * h], [0.36, -1.27 * h]],
            pectoral=[gill, -0.08 * h, 0.204],
            fin=[i / 8, 0, 1 / 8, 1 / 4],
            picture=[1, 0, -1 / 0.64, 0.5],
        )
    )
    bx, top, low = np.array(body).T
    v = y / h
    in_body = (y < np.interp(x, bx, top) + 0.004) & (y > np.interp(x, bx, low) - 0.004) & (x < root + 0.004)
    tone = mix(flank, back, v * 0.93 + 0.09)
    tone = mix(tone, belly, -v * 1.16 - 0.09)
    grain = rng.normal(size=x.shape)
    patches = gaussian_filter(grain, 5) * 18
    mottled = gaussian_filter(grain, 1.8) * 6
    if name == "blacksmith":
        tone = mix(tone, [31, 39, 55], (x - 0.54) * 2.4)
        for j in range(27):
            dx = x - rng.uniform(0.43, 0.76)
            dy = y - rng.uniform(-0.041, 0.085)
            tone = mix(tone, [17, 24, 36], 1.4 - (dx * dx + dy * dy) / 0.000036)
    if name == "senorita":
        tone = mix(tone, [30, 22, 17], (x - 0.718 + 0.027 * v) * 105)
    if name == "kelp-bass":
        fields = patches + 0.46 * mottled + np.cos(x * 55) * 0.89
        tone = mix(tone, [60, 53, 31], (fields - 0.2) * 0.76)
        tone = mix(tone, [227, 218, 183], (-fields - 0.81) * 2.1)
    if name == "opaleye":
        for j in [0.46, 0.535]:
            tone = mix(tone, [237, 234, 200], 1.6 - ((x - j) / 0.028) ** 2 - ((v - 0.65) / 0.083) ** 2)
    if name == "sheephead":
        tone = mix(tone, [36, 32, 35], (abs(x - 0.455 - 0.017 * v) - 0.18) * 100)
        tone = mix(tone, [242, 229, 208], (-y - 0.035 - 0.36 * x + 0.018 * np.cos(12 * x)) * 160)
    if name == "garibaldi":
        tone = mix(tone, [225, 62, 5], 0.48 * np.exp(-((x - 0.33) ** 2 + (y + 0.018) ** 2) / 0.0016))
    arc = x - gill + 0.06 * v**2 - 0.02 * v
    tone *= 1 - 0.22 * np.exp(-((arc / 0.008) ** 2))[..., None]
    tone *= 1 - 0.58 * ((x < 0.103) & (np.abs(y + 0.011 + 0.018 * np.sin(17 * x)) < 0.0026))[..., None]
    # Alternating scale rows with a pale leading edge.
    row = v * 11 + np.sin(6 * x) * 0.58
    col = x * 46 + 0.5 * (np.floor(row) % 2)
    scales = np.hypot(col % 1 - 0.5, row % 1 - 0.5)
    glint = np.sin(scales * 10) * 0.06 + 0.047 * np.sin(row * 6.28) + 0.026 * mottled
    tone *= 1 + glint[..., None] * np.clip(28 * arc, 0, 1)[..., None]
    ex, ey, er = eye
    iris = [68, 196, 212] if name == "opaleye" else [221, 162, 64]
    r = np.hypot(x - ex, y - ey) / er
    tone = mix(tone, [42, 32, 21], (1.11 - r) * 16)
    tone = mix(tone, iris, (1 - r) * 12)
    tone = mix(tone, [15, 14, 16], (0.75 - r) * 15)
    tone = mix(
        tone, [250, 248, 216], 1.3 - ((x - ex + 0.24 * er) ** 2 + (y - ey - 0.3 * er) ** 2) / (0.17 * er) ** 2
    )
    rays = np.where(x > root, np.arctan2(y, x - root + 0.046) * 62, (x - abs(y) * 0.32) * 350)
    blade = np.asarray(fin) * (1 + 0.135 * np.cos(rays) + 0.032 * grain)[..., None]
    colour = np.where(in_body[..., None], tone, blade) * (1 + 0.027 * grain + 0.018 * patches)[..., None]
    cover = np.where(in_body, 255, 182 + 35 * np.cos(rays))
    cover = np.where(x > 1 - fork * (1 - np.minimum(1, abs(y) / tail) ** 1.36), 0, cover)
    pack(np.dstack([colour, cover]))
    b, a = np.mgrid[-0.5 : 0.5 : complex(0, height // 4), 0 : 1 : complex(0, width // 8)]
    fan = np.cos(67 * np.arctan2(b, a + 0.11))
    alpha = np.clip(14 * (1 - np.hypot(a, b * 1.84)), 0, 1) * np.clip(25 * (0.04 + 0.56 * a - abs(b)), 0, 1)
    fans[: height // 4, i * width // 8 : (i + 1) * width // 8] = np.dstack(
        [np.asarray(fin) * (1 + 0.17 * fan)[..., None], alpha * (153 + 61 * fan)]
    )


fish(
    "blacksmith",
    0.135,
    0.126,
    [0.135, 0.041, 0.034],
    [48, 57, 75],
    [94, 127, 157],
    [162, 180, 186],
    [49, 59, 72],
    0.142,
    0.082,
)
fish(
    "senorita",
    0.077,
    0.083,
    [0.114, 0.022, 0.024],
    [153, 87, 42],
    [203, 138, 70],
    [227, 195, 139],
    [162, 114, 67],
    0.084,
    0.017,
    0.41,
)
fish(
    "garibaldi",
    0.214,
    0.16,
    [0.154, 0.066, 0.029],
    [255, 80, 2],
    [262, 109, 2],
    [263, 131, 8],
    [247, 85, 3],
    0.174,
    0.044,
    0.65,
)
fish(
    "kelp-bass",
    0.135,
    0.143,
    [0.172, 0.05, 0.027],
    [76, 74, 47],
    [129, 118, 72],
    [205, 193, 151],
    [120, 107, 60],
    0.13,
    0.023,
    0.41,
)
fish(
    "opaleye",
    0.169,
    0.14,
    [0.127, 0.054, 0.03],
    [48, 61, 50],
    [88, 109, 77],
    [143, 158, 119],
    [61, 75, 55],
    0.142,
    0.041,
    0.58,
)
fish(
    "sheephead",
    0.158,
    0.149,
    [0.134, 0.047, 0.026],
    [136, 53, 49],
    [188, 74, 68],
    [222, 146, 130],
    [47, 38, 42],
    0.145,
    0.015,
    0.63,
)
pack(fans)
header = json.dumps(dict(size=[width, height], pictures=slices, fish=traces), separators=(",", ":")).encode()
Path("public/life/california.bin").write_bytes(struct.pack("<I", len(header)) + header + blob)
