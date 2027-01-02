# /// script
# dependencies = ["pyshp>=3", "numpy"]
# ///
"""What the game has to know of the whole world to make a scene of any coast: where there is a shore, how warm the sea
is and how much it rains, and what the towns beside the water are called.

uv run scripts/world/build.py DIR, where DIR holds
  coast.zip    ne_10m_coastline               https://www.naturalearthdata.com (public domain)
  minor.zip    ne_10m_minor_islands_coastline the same
  lakes.zip    ne_10m_lakes                   the same
  cities.txt   cities1000                     https://www.geonames.org (CC BY 4.0)
  country.txt  countryInfo.txt                the same
  rain.gz      normals_1981_2010_1_degree     GPCC, Deutscher Wetterdienst, https://opendata.dwd.de
  t01.gz-t12.gz woa18_decav_tMMmn01.csv       World Ocean Atlas 2018, NOAA NCEI (public domain)
"""

import gzip
import json
import math
from pathlib import Path
import sys

import numpy as np
import shapefile

here = Path(sys.argv[1])
out = Path('public/world')
out.mkdir(exist_ok=True)

# Shores: one bit for each square of a twentieth of a degree that one passes through, first of the sea, then of lakes.
STEP = 20
W, H = 360 * STEP, 180 * STEP


def mark(grid, points):
    for (a, b), (c, d) in zip(points, points[1:]):
        n = max(1, math.ceil(math.hypot(c - a, d - b) * STEP * 2))
        for k in range(n + 1):
            x, y = a + (c - a) * k / n, b + (d - b) * k / n
            grid[min(H - 1, int((90 - y) * STEP)), int((x + 180) * STEP) % W] = 1


def rings(shape):
    ends = list(shape.parts) + [len(shape.points)]
    return [shape.points[a:b] for a, b in zip(ends, ends[1:])]


sea, fresh = np.zeros((H, W), np.uint8), np.zeros((H, W), np.uint8)
for name in ('coast', 'minor'):
    for shape in shapefile.Reader(str(here / f'{name}.zip')).iterShapes():
        for ring in rings(shape):
            mark(sea, ring)
lakes = []
for row in shapefile.Reader(str(here / 'lakes.zip')).iterShapeRecords():
    r = row.record
    if r.featurecla != 'Lake':
        continue
    for ring in rings(row.shape):
        mark(fresh, ring)
    if r.name and r.scalerank <= 7:
        x0, y0, x1, y1 = row.shape.bbox
        lakes.append([r.name, round((y0 + y1) / 2, 2), round((x0 + x1) / 2, 2)])
(out / 'shores.bin').write_bytes(gzip.compress(np.packbits(np.stack([sea, fresh]), bitorder='little').tobytes(), 9, mtime=0))

# Climate by the degree, in layers: coldest and warmest month at the surface and that warmest month, the sea fifty metres
# down, rain in the year, and the share of it that falls in the warmer half. 255 where nothing is known.
months = np.full((12, 180, 360), np.nan)
below = np.full((12, 180, 360), np.nan)
for m in range(12):
    with gzip.open(here / f't{m + 1:02}.gz', 'rt') as f:
        for line in f:
            if line[0] == '#':
                continue
            v = line.rstrip().split(',')
            j, i = int(89.5 - float(v[0])), int(float(v[1]) + 180)
            if v[2]:
                months[m, j, i] = float(v[2])
            if len(v) > 12 and v[12]:
                below[m, j, i] = float(v[12])
rain = np.full((13, 180, 360), np.nan)
with gzip.open(here / 'rain.gz', 'rt') as f:
    for line in f:
        v = line.split()
        if len(v) == 16 and v[0].isdigit():
            rain[:, int(89.5 - float(v[1])), int(float(v[2]) + 180)] = [float(x) for x in v[3:]]
rain[rain < 0] = np.nan
with np.errstate(all='ignore'):
    import warnings
    warnings.simplefilter('ignore')
    known = ~np.isnan(months).any(axis=0)
    filled = np.where(np.isnan(months), -99, months)
    # A temperature t is kept as (t + 3) * 7.
    warm = lambda t: np.where(np.isnan(t), 255, np.clip(np.round((t + 3) * 7), 0, 254)).astype(np.uint8)
    year = np.nansum(rain[:12], axis=0)
    wet = ~np.isnan(rain[:12]).any(axis=0)
    north = (np.arange(180) < 90)[:, None]
    summer = np.where(north, np.nansum(rain[4:10], axis=0), year - np.nansum(rain[4:10], axis=0))
    layers = [
        warm(np.where(known, np.nanmin(months, axis=0), np.nan)),
        warm(np.where(known, np.nanmax(months, axis=0), np.nan)),
        np.where(known, filled.argmax(axis=0) + 1, 255).astype(np.uint8),
        warm(np.where(known, np.nanmean(below, axis=0), np.nan)),
        np.where(wet, np.clip(np.round(year / 20), 0, 254), 255).astype(np.uint8),
        np.where(wet, np.round(np.clip(summer / np.maximum(year, 1), 0, 1) * 200), 255).astype(np.uint8),
    ]
(out / 'climate.bin').write_bytes(gzip.compress(np.stack(layers).tobytes(), 9, mtime=0))

# Names.
countries = {}
for line in (here / 'country.txt').read_text().splitlines():
    v = line.split('\t')
    if line[0] != '#':
        countries[v[0]] = v[4]


def near(grid, lat, lon, reach):
    j, i = int((90 - lat) * STEP), int((lon + 180) * STEP)
    wide = min(W // 2, math.ceil(reach / max(0.05, math.cos(math.radians(lat)))))
    return any(grid[y, (i + x) % W] for y in range(max(0, j - reach), min(H, j + reach + 1)) for x in range(-wide, wide + 1))


towns = []
for line in (here / 'cities.txt').read_text().splitlines():
    v = line.split('\t')
    lat, lon, people = float(v[4]), float(v[5]), int(v[14])
    # Parts of a city are found under its own name.
    if v[7] == 'PPLX' or people < 2500:
        continue
    if near(sea, lat, lon, 2 if people > 30000 else 1) or (people > 4000 and near(fresh, lat, lon, 1)):
        towns.append((people, v[1], v[8], round(lat, 3), round(lon, 3)))
towns.sort(reverse=True)
seen, rows = set(), []
for people, name, country, lat, lon in towns:
    if (name, country) in seen or (people < 6000 and len(rows) > 14000):
        continue
    seen.add((name, country))
    rows.append(f'{name}|{country}|{lat}|{lon}|{round(math.log10(max(10, people)) * 10)}')
regions = [line.split('|') for line in Path('scripts/world/regions.txt').read_text().splitlines() if line and line[0] != '#']
for name, country, lat, lon in regions:
    assert country in countries and abs(float(lat)) < 90, name
(out / 'names.json').write_text(json.dumps({
    'countries': {k: v for k, v in countries.items()},
    'regions': ['|'.join(r) for r in regions],
    'lakes': ['|'.join(map(str, r)) for r in lakes],
    'towns': rows,
}, ensure_ascii=False, separators=(',', ':')) + '\n')
print(int(sea.sum()), 'shore squares', int(fresh.sum()), 'by lakes', len(rows), 'towns', len(lakes), 'lakes', {p.name: p.stat().st_size for p in out.iterdir()})
