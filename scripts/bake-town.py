# /// script
# dependencies = ["numpy", "pyproj", "shapely"]
# ///
"""Turn OpenStreetMap data into the town that a site pack serves.

Usage: uv run scripts/bake-town.py <osm.json> <site folder>

The source is what the Overpass API answers with `out geom` for the buildings, highways, parks, guard
rails, street lamps and trees around a site. "town" in site.json says how to read it:
  "origin"  easting and northing of x = z = 0, and "utm" the EPSG code of that grid
  "palms"   names of streets and parks with palms, and metres between the palms
  "rails"   extra railings, as lines of x, z
  "without" OpenStreetMap ids of buildings that are left out, or modelled by hand
Heights come from the tags where there are any, and are a guess by size and use elsewhere.

town.dat is gzipped JSON in decimetres. See Town in src/site/town.ts.
"""
import concurrent.futures
import gzip
import json
import math
import pathlib
import random
import sys

import numpy as np
from pyproj import Transformer
from shapely import affinity, prepare
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree

source, site = json.loads(pathlib.Path(sys.argv[1]).read_text()), pathlib.Path(sys.argv[2])
plan = json.loads((site / "site.json").read_text())["town"]
project = Transformer.from_crs(4326, plan["utm"], always_xy=True).transform

WIDTH = {"primary": 15, "secondary": 13, "tertiary": 10.5, "residential": 9, "unclassified": 8, "living_street": 7,
         "primary_link": 7, "secondary_link": 7, "tertiary_link": 7, "service": 4.6}
PATHS = {"footway": 2.2, "pedestrian": 4, "steps": 2.2, "path": 1.6, "cycleway": 2.5}
LAMPS = {"primary": 42, "secondary": 42, "tertiary": 40, "residential": 66}


def place(p):
    east, north = project(p["lon"], p["lat"])
    return east - plan["origin"][0], plan["origin"][1] - north


def outline(element):
    if element["type"] == "way":
        return [place(p) for p in element.get("geometry", [])]
    outer = [m for m in element.get("members", []) if m.get("role") == "outer" and "geometry" in m]
    return [place(p) for p in max(outer, key=lambda m: len(m["geometry"]))["geometry"]] if outer else []


def ints(points):
    return [round(10 * v) for p in points for v in p]


def bearing(shape):
    """Direction that most of the walls follow, from 0 to a quarter turn."""
    points = list(shape.exterior.coords)
    sides = [(bx - ax, bz - az) for (ax, az), (bx, bz) in zip(points, points[1:])]
    c = sum(math.hypot(*s) * math.cos(4 * math.atan2(s[1], s[0])) for s in sides)
    s = sum(math.hypot(*s) * math.sin(4 * math.atan2(s[1], s[0])) for s in sides)
    return math.atan2(s, c) / 4


def wings(shape, angle):
    """The few largest rectangles that make up a building, each of which gets its own roof."""
    level = affinity.rotate(shape, -angle, origin=(0, 0), use_radians=True)
    west, north, east, south = level.bounds
    step = 0.5 if level.area < 900 else 1
    xs, zs = np.arange(west + step / 2, east, step), np.arange(north + step / 2, south, step)
    prepare(level)
    free = np.array([[level.contains(Point(x, z)) for x in xs] for z in zs])
    whole, found = free.copy(), []
    while free.sum() > 0.07 * whole.sum() and len(found) < 4:
        best = (0, None)
        runs = np.zeros(whole.shape[1], int)
        for j in range(whole.shape[0]):
            runs = np.where(whole[j], runs + 1, 0)
            for i in range(len(runs)):
                tall = runs[i]
                for k in range(i, -1, -1):
                    tall = min(tall, runs[k])
                    if not tall:
                        break
                    if tall * (i - k + 1) <= best[0]:
                        continue
                    gain = free[j - tall + 1 : j + 1, k : i + 1].sum()
                    if gain > best[0]:
                        best = (gain, (k, i, j - tall + 1, j))
        if not best[1]:
            break
        k, i, top, j = best[1]
        free[top : j + 1, k : i + 1] = False
        if min(i - k, j - top) * step > 2:
            found.append((west + k * step, north + top * step, west + (i + 1) * step, north + (j + 1) * step))
    return found, 1 - free.sum() / max(1, whole.sum())


def roofing(job):
    """Wings as decimetres, or none where a flat roof fits better."""
    if not job:
        return []
    found, covered = wings(*job)
    return [round(10 * v) for r in found for v in r] if covered >= 0.86 else []


def main():
    elements = source["elements"]
    buildings, shapes = [], []
    for e in elements:
        tags = e.get("tags", {})
        points = outline(e) if "building" in tags else []
        if len(points) < 4 or e["id"] in plan.get("without", []) or tags["building"] in ("roof", "shed"):
            continue
        shape = Polygon(points).buffer(0).simplify(0.35)
        if shape.geom_type != "Polygon" or shape.area < 28:
            continue
        chance = random.Random(e["id"])
        kind, area = tags["building"], shape.area
        hotel = "hotel" in (kind, tags.get("tourism"))
        shop = kind in ("commercial", "retail", "office", "university", "education", "school", "public", "church")
        storeys = 4 if hotel and area > 900 else 3 if hotel else 2 if area > 450 or chance.random() < 0.5 else 1
        if (shop or kind == "apartments") and area > 700:
            storeys = 2 + (chance.random() < 0.4)
        if kind == "garage":
            storeys = 1
        try:
            storeys = min(6, max(1, round(float(tags["building:levels"]))))
        except (KeyError, ValueError):
            pass
        angle = bearing(shape)
        pitched = storeys < 4 and area < 1500 and chance.random() < (0.25 if shop else 0.78)
        shapes.append(shape)
        buildings.append([storeys, 2 if hotel else 1 if shop else 0, round(angle * 1000), ints(shape.exterior.coords[:-1]), (shape, angle) if pitched else None])
    with concurrent.futures.ProcessPoolExecutor() as pool:
        for b, roofs in zip(buildings, pool.map(roofing, [b[4] for b in buildings], chunksize=40)):
            b[4] = roofs
    solid = STRtree(shapes)


    def clear(x, z, room):
        p = Point(x, z)
        return not any(shapes[i].distance(p) < room for i in solid.query(p.buffer(room)))


    roads, lamps, palms, lawns, rails = [], [], [], [], []
    # A street is mapped in many pieces. Spacing restarts with each, so short ones start part way.
    def beside(line, gap, off):
        at, side = gap * 0.5 if line.length < 2 * gap else gap * 0.25, 1
        while at < line.length:
            a, b = line.interpolate(at), line.interpolate(min(line.length, at + 0.5))
            dx, dz = b.x - a.x, b.y - a.y
            long = math.hypot(dx, dz) or 1
            yield a.x - side * dz / long * off, a.y + side * dx / long * off, math.atan2(side * dz, -side * dx)
            at, side = at + gap, -side


    lined = []
    for e in elements:
        tags = e.get("tags", {})
        road = tags.get("highway")
        if e["type"] == "way" and (road in WIDTH or road in PATHS) and tags.get("area") != "yes":
            line = LineString(outline(e)).simplify(0.3)
            wide = WIDTH.get(road) or PATHS[road]
            roads.append([0 if road in LAMPS or road == "unclassified" else 1 if road in WIDTH else 2, round(wide * 5), ints(line.coords)])
            if road in LAMPS:
                lined.append((tags.get("name"), road, line, wide))
        if tags.get("leisure") == "park" and e["type"] == "way" and tags.get("name") in plan["palms"]["parks"]:
            lawns.append(Polygon(outline(e)).buffer(0))
        if tags.get("barrier") == "guard_rail":
            rails.append(outline(e))
        if e["type"] == "node" and road == "street_lamp":
            lamps.append((*place(e), 0))
        if e["type"] == "node" and tags.get("natural") == "tree" and tags.get("leaf_type") != "needleleaved":
            palms.append(place(e))

    ways = STRtree([line for *_, line, _ in lined])


    def off_road(x, z, room):
        p = Point(x, z)
        return all(lined[i][2].distance(p) > lined[i][3] / 2 + room for i in ways.query(p.buffer(room + 8)))


    for name, road, line, wide in lined:
        for x, z, turn in beside(line, LAMPS[road], wide / 2 + 0.7):
            if clear(x, z, 0.6) and off_road(x, z, 0.3):
                lamps.append((x, z, turn))
        if name in plan["palms"]["streets"]:
            for x, z, _ in beside(line, plan["palms"]["gap"], wide / 2 + 1.5):
                if clear(x, z, 2) and off_road(x, z, 0.5):
                    palms.append((x, z))
    chance = random.Random(11)
    for lawn in lawns:
        west, north, east, south = lawn.bounds
        grown = []
        for _ in range(round(lawn.area / 12)):
            x, z = chance.uniform(west, east), chance.uniform(north, south)
            if lawn.buffer(-3).contains(Point(x, z)) and clear(x, z, 4) and all(math.hypot(x - a, z - b) > 13 for a, b in grown):
                grown.append((x, z))
        palms += grown

    town = {
        "buildings": buildings,
        "roads": roads,
        "lawns": [ints(lawn.exterior.coords[:-1]) for lawn in lawns],
        "rails": [ints(r) for r in rails + plan.get("rails", [])],
        "lamps": [v for x, z, turn in lamps for v in (round(10 * x), round(10 * z), round(100 * turn))],
        "palms": ints(palms),
    }
    blob = gzip.compress(json.dumps(town, separators=(",", ":")).encode(), 9, mtime=0)
    (site / "town.dat").write_bytes(blob)
    print(f"town.dat: {len(buildings)} buildings, {len(roads)} roads, {len(lamps) } lamps, {len(palms)} palms, {len(blob) / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
