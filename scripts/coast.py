# /// script
# dependencies = ["pyshp>=3"]
# ///
"""uv run scripts/coast.py ne_50m_land.zip ne_110m_admin_0_countries.zip"""

import json
from pathlib import Path
import sys
import shapefile


def outline(points):
    # Hundredths of a degree, with short relative lines between vertices.
    x, y = points[0]
    path = [f'M{x} {y}l']
    for a, b in points[1:]:
        if (a, b) != (x, y):
            path.append(f'{a-x} {b-y}')
            x, y = a, b
    if len(path) < 3:
        return ''
    return ' '.join(path).replace(' -', '-') + 'z'


paths = []
for shape in shapefile.Reader(sys.argv[1]).iterShapes():
    ends = list(shape.parts) + [len(shape.points)]
    for a, b in zip(ends, ends[1:]):
        paths.append(outline([(round((x+180)*100), round((90-y)*100)) for x, y in shape.points[a:b-1]]))

Path('public/world.svg').write_text(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36000 18000">
  <title>World coastlines · Natural Earth</title>
  <defs>
    <linearGradient id="sea" x2="0" y2="1">
      <stop stop-color="#18566c"/><stop offset=".52" stop-color="#0c425c"/><stop offset="1" stop-color="#103549"/>
    </linearGradient>
    <pattern id="grid" width="1500" height="1500" patternUnits="userSpaceOnUse">
      <path d="M0 1500V0H1500" fill="none" stroke="#a7dddf" stroke-width="24" opacity=".17"/>
    </pattern>
  </defs>
  <path fill="url(#sea)" d="M0 0H36000V18000H0Z"/>
  <path fill="#72a7a0" fill-rule="evenodd" d="{''.join(paths)}"/>
  <path fill="url(#grid)" d="M0 0H36000V18000H0Z"/>
</svg>
''')

points = {r.NAME_EN: [round(r.LABEL_Y, 2), round(r.LABEL_X, 2)]
          for r in shapefile.Reader(sys.argv[2]).iterRecords()}
rows = [json.dumps(name, ensure_ascii=False) + ': ' + json.dumps(points[name]) for name in sorted(points)]
Path('src/site/countries.json').write_text('{\n  ' + ',\n  '.join(rows) + '\n}\n')
