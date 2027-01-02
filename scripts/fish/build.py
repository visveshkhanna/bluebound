# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["numpy", "scipy", "pillow", "opencv-python-headless", "rembg[cpu]", "onnxruntime"]
# ///
"""Turns photographs of living fish into the pack the game loads.

    uv run --script scripts/fish/build.py CACHE public/life/fish.bin [--sheet preview.png] [--species caribbean.json]

species.json says which photograph, where the body ends and the fins begin (pixels of the levelled
picture: head left, 1280 pixels from snout to tail tip, snout at 60, 450), and how to mend it.
"""
import io, json, math, struct, sys, urllib.request
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator

WIDE, HIGH, LONG, SNOUT = 1400, 900, 1280, (60, 450)
LAYER = (1024, 512)
SHOWN = WIDE * LAYER[1] / LAYER[0] * 1.14
PATCH = (4, 2)
HERE = Path(__file__).parent


def photo(name, spec, cache):
    stem = spec["photo"]["url"].rsplit("/", 1)[1].split(".")[0]
    name = stem if spec.get("hand") and stem != "original" else name
    file = cache / f"{name}.jpg"
    if not file.exists():
        request = urllib.request.Request(spec["photo"]["url"], headers={"User-Agent": "curl/8"})
        file.write_bytes(urllib.request.urlopen(request, timeout=60).read())
    if spec.get("hand"):
        image = cv2.imread(str(file))
        return image, np.zeros(image.shape[:2], np.uint8)
    matte = cache / f"{name}-matte.png"
    if not matte.exists():
        from rembg import new_session, remove

        remove(Image.open(file).convert("RGB"), session=new_session("isnet-general-use"), only_mask=True).save(matte)
    return cv2.imread(str(file)), cv2.imread(str(matte), 0)


def level(spec, image, matte):
    snout, base, end = (np.array(spec[k], float) for k in ("snout", "tailBase", "tailEnd"))
    flip = -1 if spec["facing"] == "R" else 1
    d = base - snout
    a = math.atan2(d[1], d[0] * flip) + math.radians(spec["tilt"])
    x = np.array([math.cos(a) * flip, math.sin(a)])
    y = np.array([-math.sin(a) * flip, math.cos(a)])
    s = abs(np.dot(end - snout, x)) / LONG
    m = np.stack([x * s, y * s], 1)
    centre = (SNOUT[0], spec.get("snoutY", SNOUT[1]))
    m = np.hstack([m, (snout - m @ centre)[:, None]])
    warp = lambda i, how, edge: cv2.warpAffine(i, m, (WIDE, HIGH), flags=how | cv2.WARP_INVERSE_MAP, borderMode=edge)
    return warp(image, cv2.INTER_CUBIC, cv2.BORDER_REPLICATE), warp(matte, cv2.INTER_LINEAR, cv2.BORDER_CONSTANT).astype(np.float32) / 255


def polygon(points, grow=0):
    mask = np.zeros((HIGH, WIDE), np.uint8)
    cv2.fillPoly(mask, [np.array(points, np.int32)], 255, cv2.LINE_AA)
    if grow:
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * abs(grow) + 1,) * 2)
        mask = (cv2.dilate if grow > 0 else cv2.erode)(mask, kernel)
    return mask


def curve(points):
    """A smooth line through the points, which run from head to tail."""
    xs, ys = [], []
    for x, y in points:
        if xs and x <= xs[-1]:
            x = xs[-1] + 1
        xs.append(x), ys.append(y)
    line = PchipInterpolator(xs, ys)
    return lambda x: line(np.clip(x, xs[0], xs[-1]))


def spread(colour, known):
    """Carries colour outwards, so that nothing of the background shows at an edge."""
    levels = [(colour * known[..., None], known)]
    while min(levels[-1][1].shape) > 2:
        levels.append(tuple(cv2.resize(a, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA) for a in levels[-1]))
    filled = levels[-1][0] / np.maximum(levels[-1][1], 1e-4)[..., None]
    for c, k in reversed(levels[:-1]):
        up = cv2.resize(filled, (k.shape[1], k.shape[0]), interpolation=cv2.INTER_LINEAR)
        w = np.clip(k * 1.0, 0, 1)[..., None]
        filled = up * (1 - w) + c / np.maximum(k, 1e-4)[..., None] * w
    return filled


def mend(spec, image, body):
    """Takes the side fin off the flank. The game draws fins of its own, which move."""
    if "fill" in spec:
        image = cv2.inpaint(image, polygon(spec["fill"], 3), 9, cv2.INPAINT_TELEA)
    if "clone" in spec:
        dx, dy = spec["clone"]["by"]
        mask = cv2.bitwise_and(polygon(spec["clone"]["poly"], 5), cv2.erode(body, np.ones((9, 9))))
        source = cv2.warpAffine(image, np.float32([[1, 0, -dx], [0, 1, -dy]]), (WIDE, HIGH))
        ys, xs = np.where(mask > 0)
        centre = (int((xs.min() + xs.max()) // 2), int((ys.min() + ys.max()) // 2))
        image = cv2.seamlessClone(source, image, (mask > 127).astype(np.uint8) * 255, centre, cv2.NORMAL_CLONE)
    return image


def tone(spec, colour, body):
    if "hue" in spec:
        # Spares the detail and takes the speckle out of the colour, keeping only part of it.
        grey = colour.mean(2, keepdims=True)
        colour = grey + cv2.GaussianBlur(colour - grey, (0, 0), 5) * spec["hue"]
    if "even" in spec:
        inside = (body > 127).astype(np.float32)
        light = colour.mean(2)
        blur = lambda a, s: cv2.GaussianBlur(a, (0, 0), s)
        local = blur(light * inside, 22) / np.maximum(blur(inside, 22), 1e-3)
        rows = (local * inside).sum(1) / np.maximum(inside.sum(1), 1)
        rows = cv2.GaussianBlur(rows[:, None], (1, 101), 30)
        before_tail = np.clip((spec["top"][-1][0] - np.arange(WIDE)) / 110, 0, 1)
        colour = colour * (1 + (np.clip(rows / np.maximum(local, 0.05), 0.5, 1.6) - 1) * spec["even"] * before_tail)[..., None]
    colour = colour * np.array(spec["gain"][::-1]) * spec["bright"]
    k = spec.get("contrast", 1)
    return np.clip((colour - 0.4) * k + 0.4, 0, 1)


def traced(spec, body):
    """The fish's outline from the points alone, for a picture whose background cannot be told apart."""
    top, bottom = spec["tail"]
    parts = [top + spec["fork"] + bottom[::-1], *(spec[k] for k in ("dorsal", "anal", "pelvic")), *spec.get("extra", [])]
    return cv2.GaussianBlur(np.maximum.reduce([body, *map(polygon, parts)]), (0, 0), 1.2).astype(np.float32) / 255


def silver(spec, colour, body, top, bottom):
    """Bright scales over a dark back, for a fish whose own picture shows other colours. The head keeps its lines."""
    back, flank, belly = (np.array(c[::-1]) for c in spec["silver"])
    y, x = np.mgrid[0:HIGH, 0:WIDE].astype(np.float32)
    v = np.clip((y - top(x)) / (bottom(x) - top(x)), 0, 1)[..., None]
    smooth = lambda a, b: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))
    skin = back + (flank - back) * smooth(0.06, 0.42) + (belly - flank) * smooth(0.45, 0.95)
    row = y / 9
    scales = np.hypot((x / 11 + np.floor(row) % 2 / 2) % 1 - 0.5, row % 1 - 0.5)[..., None]
    patch = cv2.GaussianBlur(np.random.default_rng(7).normal(size=(HIGH, WIDE)), (0, 0), 14)[..., None]
    skin = skin * (1.04 - 0.09 * scales + patch * 0.5)
    grey = cv2.GaussianBlur(colour, (0, 0), 5).mean(2, keepdims=True)
    lines = grey / np.maximum(cv2.GaussianBlur(grey, (0, 0), 40)[..., None], 0.05)
    head = np.clip((330 - x) / 50, 0, 1)[..., None]
    skin = skin * (1 + (np.clip(lines, 0.35, 1.5) - 1) * head * 0.7)
    eye = np.clip(1.25 - np.hypot(x - spec["eye"][0], y - spec["eye"][1]) / spec["eye"][2], 0, 0.25)[..., None] * 4
    skin = skin * (1 - eye) + colour * eye
    inside = cv2.GaussianBlur(body, (0, 0), 2)[..., None] / 255
    fins = 0.3 + 0.35 * cv2.GaussianBlur(colour, (0, 0), 7).mean(2, keepdims=True)
    return fins * (1 - inside) + skin * inside


def drawn(spec):
    """A spotted fish painted from nothing, for one that nobody has photographed from the side."""
    about = spec["drawn"]
    colours = {k: np.array(c[::-1]) for k, c in about.items()}
    top, bottom = curve(spec["top"]), curve(spec["bottom"])
    random = np.random.default_rng(11)
    y, x = np.mgrid[0:HIGH, 0:WIDE].astype(np.float32)
    v = (y - top(x)) / (bottom(x) - top(x))
    smooth = lambda a, b: (np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1)))[..., None]
    patch = cv2.GaussianBlur(random.normal(size=(HIGH, WIDE)), (0, 0), 12)[..., None]
    skin = colours["back"] + (colours["flank"] - colours["back"]) * smooth(0.05, 0.5) + (colours["belly"] - colours["flank"]) * smooth(0.6, 0.92)
    # Hard scales in slanting rows, each with a bright edge.
    a, b = (x + y * 0.9) / 13, (y - x * 0.24) / 9
    edge = np.minimum(np.abs(a % 1 - 0.5), np.abs(b % 1 - 0.5))[..., None]
    skin = skin * (1 + patch * 0.9) * (0.88 + 0.3 * np.clip(edge * 2, 0, 1))
    spots = np.zeros((HIGH, WIDE), np.float32)
    inside = (v > -0.05) & (v < 1.05)
    placed = []
    for _ in range(9000):
        px = random.uniform(75, 1340)
        t = random.uniform(0.02, 0.84) if px < spec["top"][-1][0] else random.uniform(-0.9, 1.9)
        py = top(px) + t * (bottom(px) - top(px))
        size = (5.5 if px < 260 else 10.5 if px < 1130 else 8) * random.uniform(0.75, 1.3) * (1.1 - 0.45 * max(0, t))
        if any(math.hypot(px - qx, (py - qy) * 1.15) < 1.35 * (size + q) for qx, qy, q in placed):
            continue
        placed.append((px, py, size))
        cv2.ellipse(spots, (int(px), int(py)), (int(size * 1.15), int(size)), random.uniform(-30, 30), 0, 360, 1, -1, cv2.LINE_AA)
    for (top_, low) in ((spec["dorsal"], 400), (spec["anal"], 500)):
        for _ in range(9):
            i = random.integers(1, len(top_) - 1)
            px, py = top_[i][0] + random.uniform(-18, 18), top_[i][1] + (low - top_[i][1]) * random.uniform(0.15, 0.8)
            cv2.circle(spots, (int(px), int(py)), 7, 1, -1, cv2.LINE_AA)
    rays = 0.9 + 0.16 * np.cos(np.where(x > 1130, np.arctan2(y - 450, x - 1040) * 110, (x - np.abs(y - 450) * 0.6) * 0.55))[..., None]
    fins = colours["fins"] * rays
    soft = cv2.GaussianBlur(inside.astype(np.float32) * np.clip((1165 - x) / 30, 0, 1), (0, 0), 2)[..., None]
    skin = fins * (1 - soft) + skin * soft
    spots = cv2.GaussianBlur(spots, (0, 0), 1.3)[..., None] * 0.92
    skin = skin * (1 - spots) + colours["spot"] * spots
    # The long mouth, the edge of the gill cover and the eye.
    line = np.zeros((HIGH, WIDE), np.float32)
    cv2.polylines(line, [np.array([[62, 447], [120, 449], [180, 452], [236, 458]], np.int32)], False, 1, 3, cv2.LINE_AA)
    cv2.polylines(line, [np.array([[326, 408], [342, 440], [338, 475], [318, 498]], np.int32)], False, 0.7, 4, cv2.LINE_AA)
    skin = skin * (1 - 0.75 * cv2.GaussianBlur(line, (0, 0), 1.2)[..., None])
    ex, ey, er = spec["eye"]
    away = np.hypot(x - ex, y - ey)[..., None] / er
    skin = np.where(away < 1.25, skin * 0.4, skin)
    skin = np.where(away < 1, np.array([0.16, 0.5, 0.66]), skin)
    skin = np.where(away < 0.6, 0.02, skin)
    return np.clip(skin * 255, 0, 255).astype(np.uint8), np.zeros((HIGH, WIDE), np.float32)


def side_fin(root, tip, cover):
    """A spread side fin: rays fan out from its root at the left, with clear skin between them."""
    w, h = LAYER[0] // PATCH[0] // 2, LAYER[1] // PATCH[1] // 2
    k = 4
    y, x = np.mgrid[0 : h * k, 0 : w * k].astype(np.float32)
    u, v = x / (w * k), y / (h * k) * 2 - 1
    r = np.hypot(u + 0.02, v * 0.72)
    a = np.arctan2(v * 0.72, u + 0.02) / 0.72
    reach = 0.97 - 0.3 * np.clip((a + 0.55) / 1.55, 0, 1) ** 1.5 - 0.5 * np.clip((-0.55 - a) / 0.5, 0, 1)
    reach += 0.012 * np.cos(a * 46)
    shape = np.clip((reach - r) * 24, 0, 1) * np.clip((1 - np.abs(a)) * 7, 0, 1)
    fork = np.where(r > 0.55, 2.0, 1.0)
    rays = np.clip(np.cos(a * 6.5 * fork * 2 * np.pi) * 0.8 + 0.2, 0, 1)
    lead = np.clip(1 - np.abs(a + 0.9) * 9, 0, 1)
    rays = np.maximum(rays, lead)
    alpha = shape * np.clip(cover * (0.78 + 0.3 * rays) * (1.2 - 0.62 * r), 0, 1) * np.clip(r * 9, 0, 1)
    mix = np.clip(r * 1.15 - 0.1, 0, 1)[..., None]
    colour = np.array(root) * (1 - mix) + np.array(tip) * mix
    colour = colour * (0.9 + 0.13 * rays[..., None])
    out = np.concatenate([np.clip(colour, 0, 1), alpha[..., None]], 2)
    return cv2.resize(out, (w, h), interpolation=cv2.INTER_AREA)


def build(name, spec, cache):
    image, matte = drawn(spec) if "drawn" in spec else level(spec, *photo(name, spec, cache))
    top, bottom = curve(spec["top"]), curve(spec["bottom"])
    start = min(spec["top"][0][0], spec["bottom"][0][0]) - 3
    end = spec["top"][-1][0]
    xs = start + (end - start) * (1 - np.cos(np.linspace(0, math.pi / 2, 41)))
    tops, bottoms = top(xs), bottom(xs)
    tops[0] = bottoms[0] = (tops[0] + bottoms[0]) / 2
    body = polygon(list(zip(xs, tops)) + list(zip(xs, bottoms))[::-1])

    image = mend(spec, image, body)
    if spec.get("hand"):
        matte = traced(spec, body)
    if spec.get("paper"):
        # What shows between the spines of a painted fish is paper.
        matte = np.where((image.min(2) > 205) & (cv2.dilate(body, np.ones((7, 7))) < 127) & (np.mgrid[0:HIGH, 0:WIDE][0] < 450), 0, matte)
    if "add" in spec:
        matte = np.maximum(matte, cv2.GaussianBlur(polygon(spec["add"]), (0, 0), 1.2) / 255)
    if "cut" in spec:
        matte = matte * (1 - cv2.GaussianBlur(polygon(spec["cut"]), (0, 0), 2) / 255)
    alpha = np.clip((matte - 0.35) / 0.4, 0, 1)
    inner = cv2.erode(body, np.ones((9, 9)))
    known = np.maximum((inner > 127).astype(np.float32), (cv2.erode(alpha, np.ones((5, 5))) > 0.9) * (1 - (cv2.dilate(body, np.ones((3, 3))) > 127) * 1.0))
    colour = tone(spec, image.astype(np.float32) / 255, body)
    if "silver" in spec:
        colour = silver(spec, colour, body, top, bottom)
    if "rays" in spec:
        # Fins that were held in a hand or lay on something keep their rays and take a colour of their own.
        outside = 1 - cv2.GaussianBlur(body, (0, 0), 3)[..., None] / 255
        outside *= np.clip((spec["tail"][0][0][0] + 40 - np.mgrid[0:HIGH, 0:WIDE][1]) / 40, 0, 1)[..., None]
        grey = cv2.GaussianBlur(colour, (0, 0), 2.2).mean(2)
        fine = np.clip(grey / np.maximum(cv2.GaussianBlur(grey, (0, 0), 16), 0.05), 0.72, 1.25)[..., None]
        colour = colour * (1 - outside) + np.array(spec["rays"][::-1]) * fine * outside
    colour = spread(colour, known.astype(np.float32))
    alpha[cv2.dilate(body, np.ones((5, 5))) > 127] = 1
    if "tailAlpha" in spec:
        alpha[:, end + 12 :] *= spec["tailAlpha"]
    if "thin" in spec:
        points, share = spec["thin"]
        region = cv2.GaussianBlur(polygon(points), (0, 0), 4) / 255
        alpha *= 1 - region * (1 - share) * (body < 127)

    axis = (top(start + (end - start) * 0.4) + bottom(start + (end - start) * 0.4)) / 4 + (tops[-1] + bottoms[-1]) / 4
    highest = min([tops.min(), *[p[1] for k in ("dorsal",) for p in spec.get(k, [])], *[p[1] for p in spec["tail"][0]]]) - 12
    lowest = max([bottoms.max(), *[p[1] for k in ("anal", "pelvic") for p in spec.get(k, [])], *[p[1] for p in spec["tail"][1]]]) + 12
    y0 = (highest + lowest - SHOWN) / 2
    to = np.float32([[LAYER[0] / WIDE, 0, 0], [0, LAYER[1] / SHOWN, -y0 * LAYER[1] / SHOWN]])
    small = cv2.warpAffine(cv2.GaussianBlur(np.dstack([colour, alpha]), (0, 0), 0.5), to, LAYER, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    small = small[..., [2, 1, 0, 3]]

    place = lambda x, y: [round(float((x - start) / LONG), 4), round(float((axis - y) / LONG), 4)]
    def strip(points, lift):
        x = np.linspace(points[0][0], points[-1][0], 25)
        return [place(a, b + lift) for a, b in zip(x, curve(points)(x))]
    x = np.linspace(spec["tail"][0][0][0], spec["tail"][0][-1][0] + 10, 13)
    tail = [place(a, t - 9) + place(a, b + 9)[1:] for a, t, b in zip(x, curve(spec["tail"][0])(x), curve(spec["tail"][1])(x))]
    ex, ey, er = spec["eye"]
    about = {
        "name": name,
        "body": [place(a, t) + place(a, b)[1:] for a, t, b in zip(xs, tops, bottoms)],
        "wide": spec["wide"],
        "round": spec.get("round", 0.62),
        "tail": tail,
        "eye": place(ex, ey) + [round(er / LONG, 4)],
        # Turns a place on the fish into a place in its picture.
        "picture": [round(v, 5) for v in (LONG / WIDE, start / WIDE, -LONG / SHOWN, (axis - y0) / SHOWN)],
    }
    if "dorsal" in spec:
        about["dorsal"] = strip(spec["dorsal"], -9)
    if "anal" in spec:
        about["anal"] = strip(spec["anal"], 9)
    if "pelvic" in spec:
        about["pelvic"] = [place(*p) for p in spec["pelvic"]]
    if "pectoral" in spec:
        px, py, length = spec["pectoral"]
        about["pectoral"] = place(px, py) + [length]
    return about, small


def main():
    cache, out = Path(sys.argv[1]), Path(sys.argv[2])
    cache.mkdir(parents=True, exist_ok=True)
    species = sys.argv[sys.argv.index("--species") + 1] if "--species" in sys.argv else "species.json"
    specs = json.loads((HERE / species).read_text())
    layers, head = [], []
    fins = np.zeros((LAYER[1], LAYER[0], 4), np.float32)
    w, h = LAYER[0] // 8, LAYER[1] // 4
    for name, spec in specs.items():
        about, picture = build(name, spec, cache)
        if "fan" in spec:
            n = sum("fin" in a for a in head)
            i, j = n % 8, n // 8
            patch = side_fin(*spec["fan"])
            fins[j * h : (j + 1) * h, i * w : (i + 1) * w] = patch
            about["fin"] = [i / 8, j / 4, 1 / 8, 1 / 4]
        head.append(about)
        layers.append(picture)
        print(name, flush=True)
    for j in range(4):
        for i in range(8):
            tile = fins[j * h : (j + 1) * h, i * w : (i + 1) * w]
            tile[..., :3] = spread(tile[..., :3].copy(), (tile[..., 3] > 0.05).astype(np.float32))
    layers.append(fins)
    files, blob = [], b""
    for picture in layers:
        data = io.BytesIO()
        # Colour above, cover below: a canvas would spoil the colour of clear pixels.
        whole = np.vstack([picture[..., :3], np.repeat(picture[..., 3:], 3, 2)])
        Image.fromarray((np.clip(whole, 0, 1) * 255 + 0.5).astype(np.uint8)).save(data, "WEBP", quality=88, method=6)
        files.append([len(blob), data.getbuffer().nbytes])
        blob += data.getvalue()
    text = json.dumps({"size": LAYER, "pictures": files, "fish": head}, separators=(",", ":")).encode()
    out.write_bytes(struct.pack("<I", len(text)) + text + blob)
    print(f"{out}: {out.stat().st_size / 1e6:.2f} MB, {len(head)} fish")
    if "--sheet" in sys.argv:
        tiles = []
        for p in layers:
            a = p[..., 3:]
            tiles.append(cv2.resize(p[..., :3] * a + np.array([0.25, 0.55, 0.65]) * (1 - a), (620, 310), interpolation=cv2.INTER_AREA))
        while len(tiles) % 3:
            tiles.append(np.zeros_like(tiles[0]))
        sheet = np.vstack([np.hstack(tiles[i : i + 3]) for i in range(0, len(tiles), 3)])
        Image.fromarray((np.clip(sheet, 0, 1) * 255).astype(np.uint8)).save(sys.argv[sys.argv.index("--sheet") + 1])


main()
