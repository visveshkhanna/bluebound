# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "opencv-python-headless"]
# ///
"""Turns a Poly Haven sky into the small image the game loads.

Keeps the sky from 4 degrees below the horizon up, turns the sun to the middle, and stores it with
a 2.2 gamma so eight bits are enough. 255 stands for PEAK times a sunlit white wall.

    uv run scripts/bake-sky.py
"""

import os
import tempfile
import urllib.request
from pathlib import Path

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
import cv2
import numpy as np
from PIL import Image

NAME = "kloofendal_48d_partly_cloudy_puresky"
URL = f"https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/{NAME}_4k.hdr"
OUT = Path(__file__).parent.parent / "public" / "sky.webp"
PEAK = 3.0
WIDTH, HEIGHT = 4096, 1070

cache = Path(tempfile.gettempdir()) / f"{NAME}_4k.hdr"
if not cache.exists():
    request = urllib.request.Request(URL, headers={"User-Agent": "asset-fetch"})
    cache.write_bytes(urllib.request.urlopen(request).read())

sky = cv2.imread(str(cache), cv2.IMREAD_UNCHANGED)[:, :, ::-1]
luma = sky @ np.array([0.2126, 0.7152, 0.0722])
row, column = np.unravel_index(np.argmax(cv2.GaussianBlur(luma, (0, 0), 3)), luma.shape)
print(f"sun elevation {90 - row / sky.shape[0] * 180:.1f} degrees, peak {luma.max():.0f}")
for degrees in (2, 10, 30, 60, 85):
    line = sky[int((90 - degrees) / 180 * sky.shape[0])]
    print(degrees, np.percentile(line, [10, 50, 90], axis=0).round(3).tolist())

sky = np.roll(sky, sky.shape[1] // 2 - column, axis=1)
rows = int(sky.shape[0] * 94 / 180)
sky = cv2.resize(sky[:rows], (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)
white = float(np.percentile(sky, 97))
print("white", white)
coded = np.clip(sky / white * 1.25 / PEAK, 0, 1) ** (1 / 2.2)
noise = np.random.default_rng(1).uniform(-0.5, 0.5, coded.shape)
OUT.parent.mkdir(exist_ok=True)
Image.fromarray(np.clip(coded * 255 + noise + 0.5, 0, 255).astype(np.uint8)).save(OUT, quality=95, method=6)
print(OUT, OUT.stat().st_size // 1024, "KB")
