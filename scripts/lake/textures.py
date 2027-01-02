# /// script
# dependencies = ["numpy", "scipy", "pillow"]
# ///
"""Make the ground, bark and pine pictures of Sand Harbor from Poly Haven scans (CC0).

Usage: uv run scripts/lake/textures.py <folder of scans> <public/ground> [ground] [pine]

Names after the folders pick what to make, and with none all of it is made.

The folder holds, as <id>_<map>_2k.jpg: rock_boulder_dry Diffuse and nor_gl, forrest_ground_03 Diffuse,
ganges_river_pebbles Diffuse and nor_gl, pine_bark Diffuse, pine_tree_01 twig_diff and twig_alpha.
"""
import pathlib
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as nd

source, out = map(pathlib.Path, sys.argv[1:3])
parts = sys.argv[3:] or ["ground", "pine"]
chance = np.random.default_rng(11)
load = lambda name: np.asarray(Image.open(source / f"{name}_2k.jpg").convert("RGB"), np.float32) / 255


def save(name, a, size=2048, quality=82):
    image = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    image.resize((size, size), Image.LANCZOS).save(out / f"{name}.webp", quality=quality, method=6)


def noise(sigma, n=2048):
    a = nd.gaussian_filter(chance.standard_normal((n, n)).astype(np.float32), sigma, mode="wrap")
    return a / a.std()


def level(a, sigma):
    """Takes out broad light and dark, which would show as repeats from afar."""
    return a / nd.gaussian_filter(a, (sigma, sigma, 0), mode="wrap") * a.mean((0, 1))


if "ground" in parts:
    # Granite: the relief and stains of a weathered boulder over grains of feldspar, quartz and mica.
    rock = load("rock_boulder_dry_Diffuse")
    light = level(rock, 150).mean(2)
    light = light / light.mean()
    grain = np.full((2048, 2048, 3), (0.63, 0.59, 0.54), np.float32)
    pink, quartz, mica = noise(2.2), noise(1.7), noise(1.5)
    grain[pink > 1.0] = (0.67, 0.585, 0.525)
    grain[quartz > 1.15] = (0.52, 0.505, 0.48)
    grain[mica > 1.45 - 0.16 * noise(60)] = (0.2, 0.19, 0.18)
    grain = nd.gaussian_filter(grain, (0.7, 0.7, 0), mode="wrap")
    stain = np.clip(noise(70) * 0.5 + noise(22) * 0.25, -1, 1)[..., None]
    warm = 1 + stain * np.array([0.035, 0.0, -0.035])
    pits = nd.gaussian_filter(light, 1.2, mode="wrap")
    granite = grain * warm * (0.35 + 0.65 * np.clip(pits, 0.5, 1.35))[..., None]
    save("granite", granite)
    relief = load("rock_boulder_dry_nor_gl")
    fleck = nd.gaussian_filter(grain.mean(2), 1, mode="wrap")
    relief[..., 0] += (np.roll(fleck, 1, 1) - np.roll(fleck, -1, 1)) * 0.35
    relief[..., 1] += (np.roll(fleck, 1, 0) - np.roll(fleck, -1, 0)) * 0.35
    save("granite_n", relief, 1024, 84)

    pebbles = level(load("ganges_river_pebbles_Diffuse"), 200)
    grey = pebbles.mean(2, keepdims=True)
    save("lake_pebbles", grey + (pebbles - grey) * 0.55, 1024)
    save("lake_pebbles_n", load("ganges_river_pebbles_nor_gl"), 1024, 80)
    save("pine_floor", level(load("forrest_ground_03_Diffuse"), 180), 2048, 76)

if "pine" not in parts:
    sys.exit()

# Bark of an old Jeffrey pine: orange plates between dark cracks.
bark = level(load("pine_bark_Diffuse"), 220)
grey = bark.mean(2, keepdims=True)
save("pine_bark", ((grey / grey.mean() - 0.25).clip(0) * np.array([0.47, 0.345, 0.265])), 512, 80)

# Boughs put together from two scanned twigs.
colour, shape = load("pine_tree_01_twig_diff"), load("pine_tree_01_twig_alpha").mean(2)


def cut(box):
    piece = np.dstack([colour, shape])[box[1]:box[3], box[0]:box[2]].copy()
    # Corners of the neighbours lie in the box too.
    marks, _ = nd.label(piece[..., 3] > 0.25)
    twig = np.bincount(marks[piece.shape[0] // 4 : -piece.shape[0] // 4, piece.shape[1] // 4 : -piece.shape[1] // 4].ravel())[1:].argmax() + 1
    piece[..., 3] *= nd.binary_dilation(marks == twig, iterations=2)
    return Image.fromarray((piece * 255).astype(np.uint8))


upright = cut((60, 90, 460, 905))
aslant = cut((1330, 690, 1910, 1060)).rotate(70, expand=True, resample=Image.BICUBIC)


def solid(image):
    """Colour spread out under the clear part, so that no dark rim shows."""
    a = np.asarray(image, np.float32) / 255
    near = nd.distance_transform_edt(a[..., 3] < 0.6, return_distances=False, return_indices=True)
    rgb = a[..., :3][tuple(near)]
    return Image.fromarray((np.dstack([rgb, a[..., 3]]) * 255).astype(np.uint8))


def place(canvas, twig, x, y, angle, size, shade):
    w = max(2, int(twig.width * size / twig.height))
    t = twig.resize((w, int(size)), Image.LANCZOS)
    a = np.asarray(t, np.float32)
    a[..., :3] *= shade
    t = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    # Turned about its foot.
    side = int(size * 2.1)
    pad = Image.new("RGBA", (side, side))
    pad.alpha_composite(t, (side // 2 - w // 2, side // 2 - int(size)))
    pad = pad.rotate(angle, resample=Image.BICUBIC)
    left, top = int(x - side / 2), int(y - side / 2)
    canvas.alpha_composite(pad, (max(0, left), max(0, top)), (max(0, -left), max(0, -top)))


def bough(n=1024):
    """Foot at the bottom middle, tip at the top. Needles sit in tufts toward the ends, as on a Jeffrey pine."""
    canvas = Image.new("RGBA", (n, n))
    from PIL import ImageDraw
    pen = ImageDraw.Draw(canvas)
    joints = []
    for k in range(13):
        t = 0.1 + 0.86 * k / 12
        side = -1 if k % 2 else 1
        long = n * (0.13 + 0.34 * np.sin(np.pi * min(1, t * 0.9 + 0.08)) ** 1.2) * chance.uniform(0.8, 1.05)
        joints.append((t, side, long * (1 - 0.35 * t)))
    spine = lambda t: (n / 2 + n * 0.03 * np.sin(t * 5), n * (1 - 0.78 * t))
    for a, b in zip(np.linspace(0, 1, 20)[:-1], np.linspace(0, 1, 20)[1:]):
        pen.line([spine(a), spine(b)], fill=(86, 66, 50, 255), width=int(13 - 9 * a))
    tufts = []
    for t, side, long in joints:
        x, y = spine(t)
        lean = side * np.radians(chance.uniform(38, 62) * (1 - 0.35 * t))
        end = (x + np.sin(lean) * long, y - np.cos(lean) * long)
        pen.line([(x, y), end], fill=(92, 72, 54, 255), width=5)
        for s in np.linspace(0.3, 1, 4):
            tufts.append((x + (end[0] - x) * s, y + (end[1] - y) * s, -np.degrees(lean) + chance.uniform(-34, 34), 0.17 + 0.03 * s))
    tufts += [(*spine(t), chance.uniform(-20, 20), 0.18) for t in (0.72, 0.84, 0.94, 1.0)]
    chance.shuffle(tufts)
    for x, y, angle, size in tufts:
        twig = upright if chance.random() < 0.6 else aslant
        place(canvas, twig, x, y, angle, n * size * chance.uniform(0.9, 1.25), chance.uniform(0.8, 1.35))
    return canvas


leaf = bough()
solid(leaf).save(out / "pine_bough.webp", quality=84, alpha_quality=90, method=6)


def tree(lean_seed, w=512, h=1024):
    """A whole tree from the side, for far off."""
    rand = np.random.default_rng(lean_seed)
    canvas = Image.new("RGBA", (w, h))
    from PIL import ImageDraw
    pen = ImageDraw.Draw(canvas)
    pen.polygon([(w / 2 - 11, h), (w / 2 + 11, h), (w / 2 + 2, h * 0.04), (w / 2 - 2, h * 0.04)], fill=(128, 88, 62, 255))
    small = leaf.resize((256, 256), Image.LANCZOS)
    bare = rand.uniform(0.22, 0.34)
    rows = []
    tiers = int(rand.integers(13, 17))
    for k in range(tiers * 4):
        t = bare + (1 - bare) * ((k // 4 + rand.uniform(-0.18, 0.18)) / (tiers - 0.8)).__abs__() ** 0.85
        reach = w * 0.47 * (1 - ((t - bare) / (1 - bare)) ** 1.7) * rand.choice([0.45, 0.8, 1, 1.1]) + 14
        rows.append((rand.random(), t, reach, rand.choice([-1, 1]), rand.uniform(0, 1)))
    for depth, t, reach, side, turn in sorted(rows):
        across = reach * (1 - 0.75 * turn)
        size = int(max(34, reach * 0.95))
        piece = small.resize((int(size * 0.9), size), Image.LANCZOS)
        a = np.asarray(piece, np.float32)
        a[..., :3] *= 0.62 + 0.62 * depth
        piece = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        angle = -side * (62 + 24 * (1 - t)) * (1 - 0.5 * turn)
        piece = piece.rotate(angle, expand=True, resample=Image.BICUBIC)
        x = w / 2 + side * across * 0.5 - piece.width / 2
        y = h * (1 - t * 0.97) - piece.height * 0.45
        canvas.alpha_composite(piece, (int(np.clip(x, 0, w - piece.width)), int(np.clip(y, 0, h - piece.height))))
    return canvas


pair = Image.new("RGBA", (1024, 1024))
pair.paste(tree(3), (0, 0))
pair.paste(tree(8), (512, 0))
solid(pair).save(out / "pine_far.webp", quality=84, alpha_quality=90, method=6)
