import { bumps, clamp, Field, mix, seedOf, smooth } from './field'
import { sheet, zoomFor, type Sheet, type Tiles } from './tiles'
import { turned, type Point, type World } from './world'

const { hypot, max, round, cos, PI, abs } = Math

/** Kilometres from what was asked for within which a shore still counts as being there. */
export const REACH = 30
/** Metres that the finest and the wider of the two grids reach, either side. */
export const FAR = 3260

/** A piece of real shore, with the sea at height 0 and the middle of the map a little way out from the beach. */
export interface Shore {
  /** Where the middle of the map lies. */
  middle: Point
  body: 'sea' | 'lake'
  /** Metres of the water above the sea. */
  altitude: number
  /** Metres from the waterline, positive over land. */
  out: Field
  /** 1 for a sandy shore, 0 for bare rock, by the piece of shore that is nearest. */
  sand: Field
  /** Rise over run of the land behind it. */
  steep: Field
  /** Heights of the real land, smoothed a little. */
  land: Field
  /** Real depth of the open water, or 0 where nobody knows. */
  depth: Field
  /** The wide surroundings, for the horizon. */
  around: Sheet
  /** The beach to walk in from, on the waterline, and the way to the open water from there. */
  beach: { x: number; z: number; dx: number; dz: number }
  /** Most metres that any water on the map lies from the shore. */
  widest: number
}

export class NoShore extends Error {
  constructor(readonly nearest: (Point & { away: number }) | undefined) {
    super('There is no shore near here')
  }
}

const moved = (p: Point, x: number, z: number): Point => ({
  latitude: p.latitude - z / 111320,
  longitude: turned(p.longitude + x / (111320 * max(0.05, cos((p.latitude * PI) / 180)))),
})
const offset = (from: Point, to: Point) => ({
  x: turned(to.longitude - from.longitude) * 111320 * cos((from.latitude * PI) / 180),
  z: (from.latitude - to.latitude) * 111320,
})

/** Groups of touching cells where `is` holds: the number of its group for each, and how many cells each group has. */
function groups(n: number, is: (a: number) => boolean) {
  const of = new Int32Array(n * n)
  const sizes = [0]
  const stack: number[] = []
  for (let start = 0; start < of.length; start++) {
    if (of[start] || !is(start)) continue
    const group = sizes.length
    let size = 0
    of[start] = group
    stack.push(start)
    while (stack.length) {
      const a = stack.pop()!
      size++
      const i = a % n
      for (const [b, ok] of [[a - 1, i > 0], [a + 1, i < n - 1], [a - n, a >= n], [a + n, a < n * (n - 1)]] as const) {
        if (!ok || of[b] || !is(b)) continue
        of[b] = group
        stack.push(b)
      }
    }
    sizes.push(size)
  }
  return { of, sizes }
}

/** 1 over water and 0 over land. Open water is flat in the tiles, which tells it from low ground. */
function wet(heights: Field, level: number, least: number): Field | undefined {
  const { size: n, data } = heights
  const low = (a: number) => (level ? abs(data[a]! - level) < 0.6 : data[a]! < 0.7)
  const { of, sizes } = groups(n, low)
  const flat = new Int32Array(sizes.length)
  for (let a = 0; a < of.length - n - 1; a++) {
    if (of[a] && (data[a]! < -4 || (abs(data[a + 1]! - data[a]!) < 0.04 && abs(data[a + n]! - data[a]!) < 0.04))) flat[of[a]!]!++
  }
  const open = sizes.map((size, g) => g > 0 && size >= least && flat[g]! > size * 0.35)
  if (!open.some(Boolean)) return
  return heights.map((_, a) => (open[of[a]!] ? 1 : 0))
}

/** The height of a lake, as the commonest height of flat ground. */
function levelOf({ size: n, data }: Field): number | undefined {
  const seen = new Map<number, number>()
  for (let a = 0; a < data.length - n - 1; a++) {
    if (abs(data[a + 1]! - data[a]!) > 0.03 || abs(data[a + n]! - data[a]!) > 0.03) continue
    const key = round(data[a]! * 2) / 2
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  let best: number | undefined
  for (const [key, count] of seen) if (count > 60 && count > (seen.get(best ?? NaN) ?? 0)) best = key
  return best
}

/** Finds the piece of coast to build, near what was asked for. */
export async function findShore(asked: Point, world: World, tiles: Tiles, steps: (share: number) => void = () => {}): Promise<Shore> {
  const sea = world.nearest(asked, 'sea')
  const lake = world.nearest(asked, 'lake', REACH)
  const inland = lake && lake.away < (sea?.away ?? Infinity) * 0.7
  const near = inland ? lake : sea
  if (!near || near.away > REACH) throw new NoShore(near)
  const attempt = async (near: Point & { away: number }, body: 'sea' | 'lake') => {
    const centre = near.away < 3.5 ? asked : { latitude: near.latitude, longitude: near.longitude }
    return choose(centre, asked, body, tiles, steps)
  }
  const first = await attempt(near, inland ? 'lake' : 'sea')
  if (first) return first
  // A drawn shore may be a river mouth or a lake that the tiles do not show as water.
  const other = inland ? sea : lake
  const second = other && other.away < REACH && await attempt(other, inland ? 'sea' : 'lake')
  if (second) return second
  throw new NoShore(sea)
}

const WINDOW = 6400
const STRIDE = 40

async function choose(centre: Point, asked: Point, body: 'sea' | 'lake', tiles: Tiles, steps: (share: number) => void): Promise<Shore | undefined> {
  const view = await sheet(tiles, centre.latitude, centre.longitude, zoomFor(38, centre.latitude), WINDOW + 200)
  steps(0.3)
  const heights = Field.of(WINDOW, STRIDE, view.at)
  const level = body === 'lake' ? levelOf(heights) : 0
  if (level === undefined) return
  const water = wet(heights, level, 150)
  if (!water) return
  const close = water.blur(3, 2)
  const local = water.blur(8, 2)
  const broad = water.blur(28, 1)
  const ground = heights.blur(1, 1)
  const goal = offset(centre, asked)
  const aim = hypot(goal.x, goal.z) < WINDOW ? goal : { x: 0, z: 0 }
  const { size: n, data } = water
  let best = -Infinity
  let spot: Shore['beach'] | undefined
  for (let j = 20; j < n - 20; j++) {
    for (let i = 20; i < n - 20; i++) {
      const a = j * n + i
      if (data[a] || !(data[a - 1] || data[a + 1] || data[a - n] || data[a + n])) continue
      const x = i * STRIDE - WINDOW, z = j * STRIDE - WINDOW
      const gx = close.at(x + 60, z) - close.at(x - 60, z)
      const gz = close.at(x, z + 60) - close.at(x, z - 60)
      const g = hypot(gx, gz)
      if (g < 0.1) continue
      const dx = gx / g, dz = gz / g
      const rise = ground.at(x - dx * 110, z - dz * 110) - level
      const share = local.at(x, z), sight = broad.at(x + dx * 500, z + dz * 500)
      const score = -hypot(x - aim.x, z - aim.z) / 1700 - clamp((rise - 7) / 9, 0, 3) - 5 * abs(share - 0.47) - 4 * max(0, 0.42 - sight) -
        2 * max(0, 0.75 - local.at(x + dx * 330, z + dz * 330)) - 1.2 * smooth(0.5, 0.95, close.at(x - dx * 130, z - dz * 130))
      if (score > best) [best, spot] = [score, { x, z, dx, dz }]
    }
  }
  if (!spot) return
  // More sea than land, with the beach still on the finest part of the map.
  let middle = moved(centre, spot.x + spot.dx * 300, spot.z + spot.dz * 300)
  for (let go = 0; ; go++) {
    const found = await survey(middle, body, level, spot, tiles, steps)
    if (!found) return
    const { x, z } = found.beach
    const dx = x + spot.dx * 300, dz = z + spot.dz * 300
    // Finer tiles sometimes put the shore elsewhere.
    if (hypot(dx, dz) < 180) return found
    if (go === 2) return
    middle = moved(middle, dx, dz)
  }
}

const CELL = 10

/** Cuts down faults in the maps: towers steeper than 45 degrees on every side, which the ground nowhere has at this size. */
export function mend(heights: Field): Field {
  const { size: n, data } = heights
  const done = heights.map((h) => h)
  for (const r of [12, 24, 42]) {
    const ring = Array.from({ length: 16 }, (_, k) => round(r * Math.sin((k * PI) / 8)) * n + round(r * cos((k * PI) / 8)))
    for (let j = r; j < n - r; j++) for (let i = r; i < n - r; i++) {
      const a = j * n + i, h = data[a]!
      if (h < r * CELL * 0.8) continue
      let high = -Infinity
      for (const d of ring) high = max(high, data[a + d]!)
      if (h - high < r * heights.cell) continue
      for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) if (u * u + v * v < r * r) done.data[a + v * n + u] = Math.min(done.data[a + v * n + u]!, high)
    }
  }
  return done
}

async function survey(middle: Point, body: 'sea' | 'lake', level: number, { dx, dz }: Shore['beach'], tiles: Tiles, steps: (share: number) => void): Promise<Shore | undefined> {
  const { latitude, longitude } = middle
  const [near, around] = await Promise.all([
    sheet(tiles, latitude, longitude, zoomFor(19, latitude), FAR + 250),
    sheet(tiles, latitude, longitude, zoomFor(150, latitude), 42000),
  ])
  steps(0.8)
  const seed = seedOf(`${latitude.toFixed(4)},${longitude.toFixed(4)}`)
  const raw = mend(Field.of(FAR, CELL, near.at))
  const mask = wet(raw, level, 1500)
  if (!mask) return
  const n = mask.size
  const wiggle = bumps(seed ^ 0x51)
  const sharp = raw.map((h, a) => (mask.data[a] ? 0 : max(0.8, h - level))).blur(1, 2)
  // Heights come in whole metres, which would show as steps on gentle hills.
  const gentle = sharp.blur(4, 2)
  const land = sharp.map((h, a) => mix(gentle.data[a]!, h, smooth(1.5, 7, abs(h - gentle.data[a]!))))
  // Steps of thirty metres are how the satellite saw it. The true line is taken to be smooth, with small bends of its own.
  const soft = mask.blur(3, 2)
  const line = Field.of(FAR, CELL, (x, z) => {
    const v = soft.at(x, z)
    if (v < 0.02 || v > 0.98) return v - 0.5
    const rock = smooth(4, 16, land.at(x, z))
    return v - 0.5 + (0.03 + 0.13 * rock) * (wiggle(x / 67, z / 67) + 0.6 * wiggle(x / 29 + 9, z / 29))
  })
  const { seeds, nearest } = reach(line)
  if (!seeds.length) return
  const out = new Field(FAR, CELL)
  for (let j = 0, a = 0; j < n; j++) {
    for (let i = 0; i < n; i++, a++) {
      const s = nearest[a]! * 2
      const d = hypot(i * CELL - FAR - seeds[s]!, j * CELL - FAR - seeds[s + 1]!)
      out.data[a] = line.data[a]! > 0 ? -d : d
    }
  }
  const shape = mask.blur(11, 2)
  const normal = mask.blur(5, 2)
  const sandy = new Float32Array(seeds.length / 2)
  const rises = new Float32Array(seeds.length / 2)
  const patch = bumps(seed ^ 0x77)
  for (let s = 0; s < sandy.length; s++) {
    const x = seeds[s * 2]!, z = seeds[s * 2 + 1]!
    const gx = normal.at(x + 20, z) - normal.at(x - 20, z), gz = normal.at(x, z + 20) - normal.at(x, z - 20)
    const g = max(1e-4, hypot(gx, gz))
    const back = (d: number) => land.at(x - (gx / g) * d, z - (gz / g) * d)
    const rise = (back(70) + back(120)) / 2
    rises[s] = max(0, back(260) - 2) / 260
    sandy[s] = 1.25 - max(0, rise - 4) / 11 - 7 * max(0, shape.at(x, z) - 0.53) + 0.45 * patch(x / 260, z / 260)
  }
  const spread = (values: Float32Array) => {
    const sum = new Field(FAR, CELL), count = new Field(FAR, CELL)
    for (let s = 0; s < values.length; s++) {
      const a = round((seeds[s * 2 + 1]! + FAR) / CELL) * n + round((seeds[s * 2]! + FAR) / CELL)
      sum.data[a]! += values[s]!
      count.data[a]! += 1
    }
    const [top, under] = [sum.blur(5, 2), count.blur(5, 2)]
    const along = Float32Array.from(values, (_, s) => top.at(seeds[s * 2]!, seeds[s * 2 + 1]!) / max(1e-6, under.at(seeds[s * 2]!, seeds[s * 2 + 1]!)))
    return new Field(FAR, CELL, Float32Array.from(nearest, (s) => along[s]!)).blur(3, 2)
  }
  // The beach itself, where the line across it meets the water.
  let beach: Shore['beach'] | undefined
  let least = Infinity
  for (let s = 0; s < sandy.length; s++) {
    const x = seeds[s * 2]!, z = seeds[s * 2 + 1]!
    const d = hypot(x + dx * 300, z + dz * 300)
    if (d < least) [least, beach] = [d, { x, z, dx, dz }]
  }
  const { x: bx, z: bz } = beach!
  const sand = spread(sandy)
  for (let j = 0, a = 0; j < n; j++) {
    for (let i = 0; i < n; i++, a++) {
      const landing = 1.6 * smooth(330, 90, hypot(i * CELL - FAR - bx, j * CELL - FAR - bz))
      sand.data[a] = smooth(0.25, 0.8, sand.data[a]! + landing)
    }
  }
  // The nearest shore changes at once half way between two, which would leave a step in the sea floor.
  const eased = (f: Field) => {
    const wide = f.blur(14, 2), wider = f.blur(40, 2)
    return f.map((v, a) => {
      const s = -out.data[a]!
      const t = smooth(20, 190, s)
      return s <= 20 ? v : v + (wide.data[a]! + (wider.data[a]! - wide.data[a]!) * smooth(250, 700, s) - v) * t
    })
  }
  const depth = Field.of(FAR, 80, (x, z) => (body === 'lake' ? 0 : max(0, -around.at(x, z))))
  let widest = 0
  for (const d of out.data) widest = max(widest, -d)
  steps(1)
  return { middle, body, altitude: level, out: out.blur(1, 1), sand: eased(sand), steep: eased(spread(rises)), land, depth, around, beach: beach!, widest }
}

/** Every point where the line crosses between two cells, and for each cell the number of the nearest one. */
function reach(line: Field) {
  const { size: n, data } = line
  const seeds: number[] = []
  const nearest = new Int32Array(n * n).fill(-1)
  const away = new Float32Array(n * n).fill(Infinity)
  const offer = (a: number, s: number) => {
    if (s < 0) return
    const d = hypot((a % n) * CELL - FAR - seeds[s * 2]!, Math.floor(a / n) * CELL - FAR - seeds[s * 2 + 1]!)
    if (d < away[a]!) {
      away[a] = d
      nearest[a] = s
    }
  }
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i
      for (const [b, x, z] of [[a + 1, 1, 0], [a + n, 0, 1]] as const) {
        if (data[a]! > 0 === data[b]! > 0) continue
        const t = data[a]! / (data[a]! - data[b]!)
        seeds.push((i + x * t) * CELL - FAR, (j + z * t) * CELL - FAR)
        offer(a, seeds.length / 2 - 1)
        offer(b, seeds.length / 2 - 1)
      }
    }
  }
  if (!seeds.length) return { seeds, nearest }
  for (let round = 0; round < 2; round++) {
    for (const way of [1, -1]) {
      for (let k = 0; k < n * n; k++) {
        const a = way > 0 ? k : n * n - 1 - k
        const i = a % n, j = (a - i) / n
        const back = i - way, before = j - way
        const side = back >= 0 && back < n, line = before >= 0 && before < n
        if (side) offer(a, nearest[a - way]!)
        if (line) {
          offer(a, nearest[a - way * n]!)
          if (side) offer(a, nearest[a - way * n - way]!)
          if (i + way >= 0 && i + way < n) offer(a, nearest[a - way * n + way]!)
        }
      }
      // And once along each row the other way.
      for (let k = 0; k < n * n; k++) {
        const a = way > 0 ? n * n - 1 - k : k
        if (way > 0 ? a % n < n - 1 : a % n > 0) offer(a, nearest[a + way]!)
      }
    }
  }
  return { seeds, nearest }
}
