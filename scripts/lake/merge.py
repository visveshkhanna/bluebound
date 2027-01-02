# /// script
# dependencies = ["rasterio", "numpy", "scipy"]
# ///
"""Join the surveys of Sand Harbor into one GeoTIFF of 1 m cells, and list its boulders.

Usage: uv run scripts/lake/merge.py <folder of arrays> <out.tif> <site folder>

The folder holds heights in metres above NAVD 88 in UTM zone 10 N, NaN or 0 where unknown:
  shore.npy  0.5 m, TRPA 2018 nearshore lidar, north-west corner 763461.25, 4344930.75
  land.npy   1 m, 3200 cells each way round the origin, USGS 3DEP 2022
  deep.npy   10 m, USGS multibeam sonar 1998, north-west corner 745374.5, 4348638
  wide.npy   60 m, 1400 cells each way round the origin, USGS 3DEP 1 arc-second
Heights in the file are above the surface of the lake. stones.dat gets one row per boulder:
x, z, height of its middle, radius, height over its middle, as float32.
skyline.dat gets the outline of the mountains past the far grid, see `skyline`.
"""
import gzip
import pathlib
import sys

import numpy as np
import rasterio
from rasterio.transform import from_origin
from scipy import ndimage as nd

LAKE = 1897.6
X, Y = 765075, 4343295
WEST, EAST, NORTH, SOUTH = -5000, 4600, -4400, 4600

source, out, site = map(pathlib.Path, sys.argv[1:4])
load = lambda name: np.load(source / f"{name}.npy")


def at(a, x, z, west, north, cell, order=1):
    """Values of an array at places, its corner and cell given in metres from the origin."""
    return nd.map_coordinates(a, [(z - north) / cell - 0.5, (x - west) / cell - 0.5], order=order, mode="nearest")


def fill(a, known):
    """Lays the nearest known value everywhere else, then smooths what was laid."""
    near = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    return a[tuple(near)]


def ease(low, high, v):
    t = np.clip((v - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


wide = load("wide") - LAKE
deep = load("deep")
known = np.isfinite(deep) & (deep > 1000) & (deep < 1899)
# The sonar reads this much above the lidar where both reach.
deep = np.where(known, deep - LAKE - 2.6, np.nan)

height = np.zeros((SOUTH - NORTH, EAST - WEST), np.float32)
x, z = np.meshgrid(np.arange(WEST, EAST) + 0.5, np.arange(NORTH, SOUTH) + 0.5)
x, z = x.astype(np.float32), z.astype(np.float32)
height[:] = at(wide, x, z, -42000, -42000, 60, 3)

land = load("land") - LAKE
part = np.s_[NORTH * -1 - 1600 : NORTH * -1 + 1600, WEST * -1 - 1600 : WEST * -1 + 1600]
rim = np.minimum(np.minimum(x[part] + 1600, 1600 - x[part]), np.minimum(z[part] + 1600, 1600 - z[part]))
good = np.isfinite(land)
land = np.where(good, land, height[part])
inland = ease(0, 60, nd.distance_transform_edt(good)) * ease(0, 200, rim)
height[part] += (land - height[part]) * inland

# The wider maps show the lake as a flat sheet. Its floor comes from sonar, and near the shore from light.
water = height < 0.75
water = nd.binary_opening(water, iterations=3)
cells = np.s_[:1900, 1000:1992]
floor = fill(deep[cells], known[cells])
floor = nd.gaussian_filter(floor, 1)
deepest = at(floor, x, z, 745374.5 + 10000 - X, Y - 4348638, 10)
to_shore = nd.distance_transform_edt(water)
height = np.where(water, np.minimum(deepest, -0.06 * to_shore - 0.2), np.maximum(height, 0.3))

shore = load("shore") - LAKE
seen = np.isfinite(shore)
left, top = 763461.25 - X, Y - 4344930.75
rows, cols = shore.shape
# Loose returns past the edge of what the laser saw are noise.
solid = nd.binary_opening(nd.binary_closing(seen, iterations=3), iterations=6)
solid = nd.binary_fill_holes(solid)
laid = fill(np.where(seen, shore, 0), seen & solid)
smooth = nd.gaussian_filter(laid, 1)
away = nd.distance_transform_edt(~solid) / 2
inside = (x > left) & (x < left + cols / 2) & (z > top) & (z < top + rows / 2)
# The sonar floor is bent to meet the laser's where that ends, and comes back to itself further out.
below = at(height, *np.meshgrid(left + (np.arange(cols) + 0.5) / 2 - WEST, top + (np.arange(rows) + 0.5) / 2 - NORTH), 0, 0, 1)
rim = nd.gaussian_filter(smooth, 12) - nd.gaussian_filter(below, 12)
gap = np.where(solid, smooth - below, nd.gaussian_filter(fill(rim, nd.binary_erosion(solid, iterations=6)), 16))
weight = np.where(below > 0.4, 1 - ease(0, 30, away), 1 - ease(0, 110, away))
close = ease(0, 24, nd.distance_transform_edt(solid))
gap = np.where(solid, gap * close + nd.gaussian_filter(gap, 10) * (1 - close), gap)
w = np.where(inside, at(close * solid, x, z, left, top, 0.5), 0)
height = height + np.where(inside, at(gap * weight, x, z, left, top, 0.5), 0)

# Boulders: lumps that stand clear of the ground round them.
base = nd.minimum_filter(nd.gaussian_filter(laid, 2), 21)
base = nd.gaussian_filter(nd.maximum_filter(base, 21), 5)
lump = np.where(solid, laid - base, 0)
peaks = (lump == nd.maximum_filter(lump, 5)) & (lump > 0.45)
found = []
taken = np.zeros(lump.shape, bool)
places = np.argwhere(peaks)
for j, i in places[np.argsort(-lump[tuple(places.T)])]:
    if taken[j, i]:
        continue
    tall = lump[j, i]
    # As wide as it stays above half its height, on average over eight ways out.
    reach = []
    for a in np.arange(8) * np.pi / 4:
        r = 1
        while r < 22:
            v, u = int(j + np.sin(a) * r), int(i + np.cos(a) * r)
            if not (0 <= v < rows and 0 <= u < cols) or lump[v, u] < tall * 0.45:
                break
            r += 1
        reach.append(r / 2)
    r = float(np.clip(np.median(reach) * 1.12, 0.6, 6))
    if tall < 0.35 * r:
        continue
    xx, zz = left + (i + 0.5) / 2, top + (j + 0.5) / 2
    if not -900 < xx < 700 or not -650 < zz < 850 or laid[j, i] > 24:
        continue
    found.append((xx, zz, base[j, i], r, tall))
    n = int(r * 1.5)
    taken[max(0, j - n) : j + n + 1, max(0, i - n) : i + n + 1] = True
print(len(found), "boulders in the lidar")

# The rocky slope goes on below where the laser gave out. What lies there is as dense, but placed by chance.
chance = np.random.default_rng(4)
at_shore = np.array(found)
rock = np.zeros((1500, 1600), np.float32)
np.add.at(rock, (np.clip(at_shore[:, 1] + 650, 0, 1499).astype(int), np.clip(at_shore[:, 0] + 900, 0, 1599).astype(int)), at_shore[:, 3] ** 2)
rock = nd.gaussian_filter(rock, 38)
rock /= np.percentile(rock[rock > rock.max() * 0.05], 60)
made = []
for _ in range(26000):
    xx, zz = chance.uniform(-900, 700), chance.uniform(-650, 850)
    j, i = int(zz - NORTH), int(xx - WEST)
    h = height[j, i]
    if w[j, i] > 0.6 or not -26 < h < -3:
        continue
    if chance.random() > min(1, rock[int(zz + 650), int(xx + 900)] * 1.6):
        continue
    r = 0.7 + 3.4 * chance.random() ** 3
    if any((xx - m[0]) ** 2 + (zz - m[1]) ** 2 < (r + m[3]) ** 2 * 0.8 for m in made[-400:]):
        continue
    made.append((xx, zz, h, r, r * chance.uniform(0.7, 1.25)))
for xx, zz, h, r, tall in made:
    n = int(r + 2)
    j, i = int(zz - NORTH), int(xx - WEST)
    box = np.s_[j - n : j + n + 1, i - n : i + n + 1]
    d = ((x[box] - xx) ** 2 + (z[box] - zz) ** 2) / r**2
    height[box] = np.maximum(height[box], h + tall * np.sqrt(np.clip(1 - d, 0, 1)) - 9 * (d > 1))
print(len(made), "boulders by chance")
stones = np.array(found + made, "<f4")
(site / "stones.dat").write_bytes(gzip.compress(stones.tobytes(), 9, mtime=0))


def skyline():
    """For 720 bearings clockwise from north, how high the land stands at four distances.

    Radians above level as seen from the lake, times 20000, as int16. Rows are 5 to 9, 9 to 16, 16 to 26 and 26 to 42 km.
    The roundness of the earth is taken off.
    """
    eye = 2.0
    rows = []
    for near, last in [(4700, 9000), (9000, 16000), (16000, 26000), (26000, 41500)]:
        d = np.arange(near, last, 60.0)
        a = np.radians(np.arange(0, 360, 0.5))[:, None]
        h = at(wide, np.sin(a) * d, -np.cos(a) * d, -42000, -42000, 60)
        rows.append(np.arctan2(h - eye - d * d / 2 / 7.4e6, d).max(1))
    return np.array(rows)


line = np.rint(skyline() * 20000).astype("<i2")
(site / "skyline.dat").write_bytes(gzip.compress(line.tobytes(), 9, mtime=0))
print("skyline", line.max(1) / 20000 * 57.3)

with rasterio.open(out, "w", driver="GTiff", width=x.shape[1], height=x.shape[0], count=1, dtype="float32", crs="EPSG:26910",
                   transform=from_origin(X + WEST, Y - NORTH, 1, 1), compress="deflate", tiled=True, num_threads=4) as data:
    data.write(height.astype(np.float32), 1)
print("range", height.min(), height.max())
