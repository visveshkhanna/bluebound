# /// script
# dependencies = ["numpy", "scipy", "pillow"]
# ///
"""Make the leaves, bark and forest floor of Ginnie Springs from scans that are free of rights (CC0).

Usage: uv run scripts/river/textures.py <folder of leaves> <folder of ground and bark> <public/ground>

Leaves are ambientCG LeafSet022, LeafSet014 and LeafSet019, each unpacked in a folder L<number>. The rest is
from Poly Haven: metasequoia_bark, jolcham_oak_bark_01 and leaves_forest_ground, Diffuse, 2k.
swamp_leaves.webp holds four pictures: a bough of broad leaves, a spray of cypress, a palmetto fan and hanging moss.
"""
import math
import pathlib
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd

leaves, tex, out = map(pathlib.Path, sys.argv[1:4])
chance = random.Random(5)
S = 1024


def cut(number):
    """Each leaf of a set by itself, stalk down."""
    root = leaves / f"L{number}"
    colour = Image.open(root / f"LeafSet{number}_1K-JPG_Color.jpg").convert("RGB")
    alpha = Image.open(root / f"LeafSet{number}_1K-JPG_Opacity.jpg").convert("L")
    marks, n = nd.label(np.asarray(alpha) > 100)
    found = []
    for box in nd.find_objects(marks):
        high, wide = (s.stop - s.start for s in box)
        if high * wide < 4000:
            continue
        region = (box[1].start, box[0].start, box[1].stop, box[0].stop)
        leaf = colour.crop(region).convert("RGBA")
        leaf.putalpha(alpha.crop(region))
        found.append(leaf)
    return found


def toned(image, r, g, b):
    a = np.asarray(image, np.float32).copy()
    a[..., :3] = np.clip(a[..., :3] * (r, g, b), 0, 255)
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def lay(sheet, leaf, x, y, turn, size):
    """Puts a leaf with its stalk at x, y. A turn of 0 points up, and grows clockwise."""
    k = size / leaf.height
    leaf = leaf.resize((max(2, round(leaf.width * k)), max(2, round(size))), Image.LANCZOS)
    room = Image.new("RGBA", (2 * leaf.height, 2 * leaf.height))
    room.paste(leaf, (leaf.height - leaf.width // 2, 0))
    room = room.rotate(-math.degrees(turn), Image.BICUBIC)
    sheet.alpha_composite(room, (round(x) - leaf.height + S, round(y) - leaf.height + S))


def sheet():
    return Image.new("RGBA", (3 * S, 3 * S))


def crop(s):
    return s.crop((S, S, 2 * S, 2 * S))


def bough():
    s = sheet()
    pen = ImageDraw.Draw(s)
    kinds = [cut("022"), cut("014")]
    spots = []

    def twig(x, y, turn, long, wide, depth):
        n = 9
        for i in range(n):
            x2, y2 = x + math.sin(turn) * long / n, y - math.cos(turn) * long / n
            pen.line([(x + S, y + S), (x2 + S, y2 + S)], fill=(74, 62, 48, 255), width=max(2, round(wide * (1 - i / n * 0.6))))
            x, y = x2, y2
            turn += chance.uniform(-0.1, 0.1)
            if depth and i > 1 and chance.random() < 0.8:
                side = 1 if i % 2 else -1
                twig(x, y, turn + side * chance.uniform(0.5, 1.0), long * chance.uniform(0.34, 0.5), wide * 0.5, depth - 1)
            if depth < 2:
                spots.append((x, y, turn))
        spots.append((x, y, turn))

    twig(S / 2, S * 1.1, 0, S * 0.88, 13, 2)
    chance.shuffle(spots)
    for n, (x, y, turn) in enumerate(spots):
        for side in (-1, 1):
            light = 0.5 + 0.55 * n / len(spots) + chance.uniform(-0.1, 0.1)
            kind = kinds[chance.random() < 0.35]
            leaf = toned(chance.choice(kind), light * 0.72, light * 0.86, light * 0.62)
            lay(s, leaf, x, y, turn + side * chance.uniform(0.3, 1.3), chance.uniform(62, 104))
    return crop(s)


def spray():
    s = sheet()
    pen = ImageDraw.Draw(s)
    kinds = [k.rotate(-90 if k.width > k.height else 0, expand=True) for k in cut("019")]
    kinds = [k if np.asarray(k)[-k.height // 3 :, :, 3].mean() > 1 else k for k in kinds]
    twigs = []
    x, y, turn = S / 2, S - 6, 0.0
    for i in range(16):
        x2, y2 = x + math.sin(turn) * 58, y - math.cos(turn) * 58
        pen.line([(x + S, y + S), (x2 + S, y2 + S)], fill=(96, 70, 52, 255), width=max(2, 11 - i // 2))
        x, y = x2, y2
        turn += chance.uniform(-0.12, 0.12)
        twigs.append((x, y, turn, i))
    order = [(t, side) for t in twigs for side in (-1, 1)]
    chance.shuffle(order)
    for n, ((x, y, turn, i), side) in enumerate(order):
        long = 330 * (1 - (i / 17) ** 2) + 90
        light = 0.75 + 0.55 * n / len(order)
        for k in range(2):
            leaf = toned(chance.choice(kinds), light * 1.3, light * 1.2, light * 0.8)
            lay(s, leaf, x, y, turn + side * chance.uniform(0.75, 1.25), long * chance.uniform(0.7, 1))
    return crop(s)


def fan():
    big = 2
    s = Image.new("RGBA", (S * big, S * big))
    pen = ImageDraw.Draw(s)
    cx, cy = S * big / 2, S * big * 0.62
    pen.line([(cx, S * big), (cx, cy)], fill=(112, 124, 62, 255), width=22)
    n = 27
    for i in sorted(range(n), key=lambda _: chance.random()):
        a = -1.95 + 3.9 * i / (n - 1) + chance.uniform(-0.03, 0.03)
        long = S * big * (0.58 - 0.1 * abs(a) / 1.95) * chance.uniform(0.9, 1)
        light = chance.uniform(0.72, 1.12)
        for side, shade in ((-1, 0.82), (1, 1.1)):
            points, back = [], []
            for k in range(15):
                t = k / 14
                wide = 24 * big / 2 * math.sin(min(1, t * 1.9 + 0.12) * math.pi / 2) * (1 - t**5) * 1.15
                bend = a + 0.05 * t * t * (1 if a > 0 else -1)
                px, py = cx + math.sin(bend) * long * t, cy - math.cos(bend) * long * t
                points.append((px + math.cos(bend) * wide * side, py + math.sin(bend) * wide * side))
                back.append((px, py))
            c = tuple(round(v * light * shade) for v in (96, 128, 66))
            pen.polygon(points + back[::-1], fill=(*c, 255))
    return s.resize((S, S), Image.LANCZOS)


def moss():
    s = Image.new("RGBA", (S, S))
    pen = ImageDraw.Draw(s)
    for n in range(1500):
        middle = chance.gauss(0, 1)
        x = S / 2 + middle * S * 0.15
        y = chance.uniform(0, S * 0.45) * (0.3 + 0.7 * chance.random())
        long = S * chance.uniform(0.15, 0.52) * math.exp(-abs(middle) * 0.35)
        light = chance.uniform(0.55, 1.1)
        c = tuple(round(v * light) for v in (142, 150, 128))
        points, phase, bend = [], chance.uniform(0, 6), chance.uniform(0.03, 0.06)
        for k in range(18):
            points.append((x + math.sin(phase + k * 0.7) * 7 + (S / 2 - x) * k / 18 * 0.35, y + long * k / 17))
        pen.line(points, fill=(*c, 255), width=chance.choice((2, 2, 3)))
    return s


def solid(image):
    """Spreads the colour of the leaves out under what is clear, so that no dark rim shows from afar."""
    a = np.asarray(image, np.float32)
    clear = a[..., 3] < 90
    near = nd.distance_transform_edt(clear, return_distances=False, return_indices=True)
    rgb = nd.gaussian_filter(a[..., :3][tuple(near)], (1, 1, 0))
    return np.dstack([np.where(clear[..., None], rgb, a[..., :3]), a[..., 3]])


tiles = [solid(f()) for f in (bough, spray, fan, moss)]
atlas = np.vstack([np.hstack(tiles[:2]), np.hstack(tiles[2:])]).clip(0, 255).astype(np.uint8)
Image.fromarray(atlas, "RGBA").save(out / "swamp_leaves.webp", quality=82, method=6, exact=True)


def level(a, sigma):
    return a / nd.gaussian_filter(a, (sigma, sigma, 0), mode="wrap") * a.mean((0, 1))


def picture(name, source, size, tone=(1, 1, 1), sigma=160):
    a = np.asarray(Image.open(tex / f"{source}_diff_2k.jpg").convert("RGB"), np.float32) / 255
    a = np.clip(level(a, sigma) * tone, 0, 1)
    Image.fromarray((a * 255).astype(np.uint8)).resize((size, size), Image.LANCZOS).save(out / f"{name}.webp", quality=80, method=6)


# Cypress bark weathers to grey over its red.
bark = np.asarray(Image.open(tex / "metasequoia_bark_diff_2k.jpg").convert("RGB"), np.float32) / 255
grey = bark.mean(2, keepdims=True)
Image.fromarray((np.clip((bark * 0.45 + grey * 0.55) * (1.5, 1.42, 1.3), 0, 1) * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(out / "cypress_bark.webp", quality=80, method=6)
picture("oak_bark", "jolcham_oak_bark_01", 1024, (1.15, 1.12, 1.05))
picture("leaf_floor", "leaves_forest_ground", 2048, (0.92, 0.9, 0.86))
