import type { SiteInfo } from '../site/site'

/**
 * The moving surface of the sea. The simulation and the picture both read it, so they agree.
 *
 * Two swells run in from the open south-east. How long each takes to reach every spot is worked
 * out once from the depth, so crests bend round the headlands and turn to face the beach. Wind
 * chop is a few plain travelling waves on top.
 */

const { PI, sqrt, sin, cos, min, max, hypot, exp, sinh, cosh } = Math
const TAU = 2 * PI
const G = 9.81

interface Swell {
  /** Seconds. */
  period: number
  /** Degrees from north that it travels towards in open water. */
  heading: number
  /** Metres from rest to crest in open water. */
  amplitude: number
  phase: number
}

export const SWELLS: readonly [Swell, Swell] = [
  { period: 8, heading: -42, amplitude: 0.42, phase: 0 },
  { period: 5.1, heading: -58, amplitude: 0.19, phase: 2 },
]
/** Swell arrives in sets: each train swells and fades once every this many waves. */
export const SET = 5
export const SET_DEPTH = 0.3

export interface Wave {
  /** Unit direction of travel. */
  dx: number
  dz: number
  amplitude: number
  /** Radians per metre. */
  k: number
  /** Radians per second. */
  omega: number
  phase: number
}

function wave(heading: number, length: number, amplitude: number, phase: number): Wave {
  const a = (heading * PI) / 180
  const k = TAU / length
  return { dx: sin(a), dz: -cos(a), amplitude, k, omega: sqrt(G * k), phase }
}

/** Trade wind over the crater rim, blowing towards the west-south-west. */
export const CHOP: readonly [Wave, Wave, Wave, Wave] = [
  wave(-112, 8.7, 0.034, 0.4),
  wave(-88, 5.9, 0.024, 2.1),
  wave(-131, 4.1, 0.015, 4.4),
  wave(-101, 2.9, 0.009, 1.2),
]

/** Metres between samples of the swell field. */
const CELL = 2
/** Broken waves are at most this tall for the water they run over, measured from rest to crest. */
const LIMIT = 0.4
/** Smallest swell anywhere in the bay, from rest to crest. */
const LAP = 0.115
/** Ground up to this height gets a swell field, so a wave can run up the sand. */
const DRY = 2.5

/** Swell at each grid point, interpolated between them. */
export interface SwellField {
  width: number
  height: number
  cell: number
  /** Centre of the first sample. */
  x: number
  z: number
  /** Four numbers per sample: arrival of each swell in seconds, amplitude factor, how close to breaking (0 to 1). */
  waves: Float32Array<ArrayBuffer>
  /** Four per sample: change of arrival per metre along x and z for each swell. */
  slopes: Float32Array<ArrayBuffer>
  /** Energy lost to breaking, 0 to 1. This is where foam is made. */
  breaking: Float32Array<ArrayBuffer>
}

/** Waves never slow below the pace of a wash running up sand, or it would break into puddles. */
const THIN = 0.7

function speed(depth: number, omega: number): number {
  const h = min(40, max(THIN, depth))
  // Hunt's approximation of the wavenumber, good to 0.1 %.
  const y = (omega * omega * h) / G
  const d = 1 + y * (0.6522 + y * (0.4622 + y * y * (0.0864 + 0.0675 * y)))
  return sqrt((G * h) / (y + 1 / d))
}

/** Speed at which energy travels, relative to the crests. */
function group(depth: number, omega: number): number {
  const h = min(40, max(THIN, depth))
  const kh = (omega / speed(h, omega)) * h
  return 0.5 + kh / sinh(2 * kh)
}

function smooth(source: Float32Array, width: number, height: number, passes: number, open: (a: number) => boolean) {
  let from = source
  for (let p = 0; p < passes; p++) {
    const to = new Float32Array(from)
    for (let j = 1; j < height - 1; j++) {
      for (let i = 1; i < width - 1; i++) {
        const a = j * width + i
        if (!open(a)) continue
        let sum = 2 * from[a]!
        let n = 2
        for (const b of [a - 1, a + 1, a - width, a + width]) {
          if (!open(b)) continue
          sum += from[b]!
          n++
        }
        to[a] = sum / n
      }
    }
    from = to
  }
  return from
}

/** Arrival time everywhere, spreading from open water (fast marching). Also lists cells in order. */
function arrivals(ground: Float32Array, width: number, height: number, swell: Swell) {
  const omega = TAU / swell.period
  const a = (swell.heading * PI) / 180
  const open = speed(40, omega)
  const px = (sin(a) * CELL) / open
  const pz = (-cos(a) * CELL) / open
  const time = new Float32Array(width * height).fill(Infinity)
  const done = new Uint8Array(width * height)
  const order = new Int32Array(width * height)
  let count = 0
  const heap: number[] = []
  const key: number[] = []
  const push = (cell: number, t: number) => {
    let i = heap.length
    while (i > 0) {
      const up = (i - 1) >> 1
      if (key[up]! <= t) break
      heap[i] = heap[up]!
      key[i] = key[up]!
      i = up
    }
    heap[i] = cell
    key[i] = t
  }
  const pop = () => {
    const first = heap[0]!
    const cell = heap.pop()!
    const t = key.pop()!
    const n = heap.length
    if (n) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= n) break
        if (c + 1 < n && key[c + 1]! < key[c]!) c++
        if (key[c]! >= t) break
        heap[i] = heap[c]!
        key[i] = key[c]!
        i = c
      }
      heap[i] = cell
      key[i] = t
    }
    return first
  }
  const seed = (i: number, j: number) => {
    const c = j * width + i
    if (ground[c]! > -6) return
    time[c] = i * px + j * pz
    push(c, time[c]!)
  }
  for (let i = 0; i < width; i++) seed(i, height - 1)
  for (let j = 0; j < height; j++) seed(width - 1, j)

  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= width || j >= height ? Infinity : time[j * width + i]!)
  while (heap.length) {
    const c = pop()
    if (done[c]) continue
    done[c] = 1
    order[count++] = c
    const i = c % width
    const j = (c - i) / width
    for (let n = 0; n < 4; n++) {
      const u = i + (n === 0 ? 1 : n === 1 ? -1 : 0)
      const v = j + (n === 2 ? 1 : n === 3 ? -1 : 0)
      if (u < 0 || v < 0 || u >= width || v >= height) continue
      const b = v * width + u
      if (done[b] || ground[b]! > DRY) continue
      const step = CELL / speed(-ground[b]!, omega)
      const tx = min(at(u - 1, v), at(u + 1, v))
      const tz = min(at(u, v - 1), at(u, v + 1))
      const gap = Math.abs(tx - tz)
      const t = gap >= step ? min(tx, tz) + step : (tx + tz + sqrt(2 * step * step - gap * gap)) / 2
      if (t < time[b]!) {
        time[b] = t
        push(b, t)
      }
    }
  }
  return { time, order: order.subarray(0, count) }
}

/** Builds the swell field for a place. Takes a fraction of a second, once per visit. */
export function buildSwell(grid: SiteInfo['grid'], heightAt: (x: number, z: number) => number): SwellField {
  const width = Math.floor(((grid.width - 1) * grid.cell) / CELL)
  const height = Math.floor(((grid.height - 1) * grid.cell) / CELL)
  const x0 = grid.x + CELL / 2
  const z0 = grid.z + CELL / 2
  const size = width * height
  const raw = new Float32Array(size)
  for (let j = 0, a = 0; j < height; j++) for (let i = 0; i < width; i++, a++) raw[a] = heightAt(x0 + i * CELL, z0 + j * CELL)
  // Waves feel the general depth, not each coral head.
  const ground = smooth(raw, width, height, 6, () => true)
  const reached = (a: number) => Number.isFinite(first.time[a]!)

  const first = arrivals(ground, width, height, SWELLS[0])
  const second = arrivals(ground, width, height, SWELLS[1])
  const times = [smooth(first.time, width, height, 8, reached), smooth(second.time, width, height, 8, reached)]

  const waves = new Float32Array(size * 4)
  const slopes = new Float32Array(size * 4)
  const breaking = new Float32Array(size)
  const late = [first, second].map(({ order }) => times[0]![order[order.length - 1]!]! + 1)
  for (let n = 0; n < 2; n++) {
    const t = times[n]!
    for (let a = 0; a < size; a++) if (!Number.isFinite(t[a]!)) t[a] = late[n]!
    for (let j = 0, a = 0; j < height; j++) {
      for (let i = 0; i < width; i++, a++) {
        if (!reached(a)) continue
        const side = (b: number, inside: boolean) => (inside && reached(b) ? b : a)
        const w = side(a - 1, i > 0)
        const e = side(a + 1, i < width - 1)
        const s = side(a + width, j < height - 1)
        const m = side(a - width, j > 0)
        const gx = e === w ? 0 : (t[e]! - t[w]!) / ((e - w) * CELL)
        const gz = s === m ? 0 : (t[s]! - t[m]!) / (((s - m) / width) * CELL)
        slopes[a * 4 + n * 2] = gx
        slopes[a * 4 + n * 2 + 1] = gz
      }
    }
  }

  // Height follows each wave inwards: it spreads round corners, grows as it slows, and breaks.
  const omega = TAU / SWELLS[0].period
  const base = SWELLS[0].amplitude
  const unit = (a: number, axis: 0 | 1) => {
    const gx = slopes[a * 4]!
    const gz = slopes[a * 4 + 1]!
    return (axis ? gz : gx) / max(1e-6, hypot(gx, gz))
  }
  const flux = new Float32Array(size)
  const amplitude = new Float32Array(size)
  const reference = sqrt(speed(40, omega) * group(40, omega))
  for (const a of first.order) {
    const i = a % width
    const j = (a - i) / width
    if (i < 1 || j < 1 || i > width - 2 || j > height - 2) {
      flux[a] = 1
      amplitude[a] = 1
      continue
    }
    const nx = unit(a, 0)
    const nz = unit(a, 1)
    const fromX = nx > 0 ? a - 1 : a + 1
    const fromZ = nz > 0 ? a - width : a + width
    const wx = Math.abs(nx) * Number(reached(fromX))
    const wz = Math.abs(nz) * Number(reached(fromZ))
    const upstream = wx + wz > 0 ? (wx * flux[fromX]! + wz * flux[fromZ]!) / (wx + wz) : 0
    const spread = (unit(a + 1, 0) - unit(a - 1, 0) + unit(a + width, 1) - unit(a - width, 1)) / (2 * CELL)
    const path = CELL / max(0.7, Math.abs(nx) + Math.abs(nz))
    const depth = -ground[a]!
    const drag = 0.006 * (1 - min(1, max(0, depth / 2.2)))
    let f = upstream * exp(-path * (0.2 * min(0.02, max(-0.006, spread)) + drag))
    const shoal = reference / sqrt(speed(depth, omega) * group(depth, omega))
    const most = (LIMIT * max(0.34, depth)) / (base * 1.25)
    const grown = f * shoal
    if (grown > most) {
      breaking[a] = min(1, (grown - most) * 7)
      f = most / shoal
    }
    flux[a] = f
    amplitude[a] = f * shoal
  }
  // Enough always gets through to lap at the sand.
  for (let a = 0; a < size; a++) amplitude[a] = max(amplitude[a]!, LAP / base)
  const height1 = smooth(amplitude, width, height, 10, reached)
  const foam = smooth(breaking, width, height, 5, reached)
  for (let a = 0; a < size; a++) {
    const tall = (height1[a]! * base) / max(0.3, -ground[a]!)
    const t = min(1, max(0, (tall - 0.06) / 0.2))
    waves.set([times[0]![a]!, times[1]![a]!, height1[a]!, t * t * (3 - 2 * t)], a * 4)
    breaking[a] = min(1, foam[a]! * 2)
  }
  return { width, height, cell: CELL, x: x0, z: z0, waves, slopes, breaking }
}

/** Chop dies out over shallow ground: 0 on dry land, 1 from 3 m depth. */
export function chopScale(ground: number): number {
  const t = min(1, max(0, -ground / 3))
  return t * (2 - t)
}

/** How a wave leans as it nears breaking: a narrower crest, and a front steeper than its back. */
export const PEAK = [0.18, 0.3] as const
export const LEAN = 0.72

/** -1 to 1 over one wave. `angle` grows with time and the crest passes near 0. */
export function waveShape(angle: number, steep: number): number {
  const peak = PEAK[0] + PEAK[1] * steep
  // The last term keeps the average at zero.
  return cos(angle + peak * sin(angle) + LEAN * steep * cos(angle)) + (peak / 2) * (1 - 0.3 * steep)
}

const at: [number, number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0, 0]

/** Plain data and lookups for one place. */
export class Sea {
  constructor(readonly field: SwellField) {}

  /** Fills `at` with the two arrivals, amplitude, steepness and the four slopes. */
  private sample(x: number, z: number): void {
    const { width, height, cell, waves, slopes } = this.field
    const px = (x - this.field.x) / cell
    const pz = (z - this.field.z) / cell
    const u = min(width - 1.001, max(0, px))
    const v = min(height - 1.001, max(0, pz))
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = (j * width + i) * 4
    const f = u - i
    const g = v - j
    for (let n = 0; n < 8; n++) {
      const from = n < 4 ? waves : slopes
      const c = a + (n & 3)
      const north = from[c]! + (from[c + 4]! - from[c]!) * f
      const south = from[c + width * 4]! + (from[c + width * 4 + 4]! - from[c + width * 4]!) * f
      at[n] = north + (south - north) * g
    }
    if (px !== u || pz !== v) {
      at[0] += ((px - u) * at[4] + (pz - v) * at[5]) * cell
      at[1] += ((px - u) * at[6] + (pz - v) * at[7]) * cell
    }
  }

  private train(n: 0 | 1, time: number): number {
    const { period, amplitude, phase } = SWELLS[n]
    const angle = (TAU / period) * (time - at[n]!) + phase
    const set = 1 - SET_DEPTH * (1 - cos(angle / SET))
    return amplitude * at[2] * set * waveShape(angle, at[3])
  }

  /** Height of the water at a point. Over dry land it is how far the last wave can reach up. */
  height(x: number, z: number, time: number, ground: number): number {
    this.sample(x, z)
    let y = this.train(0, time) + this.train(1, time)
    const chop = chopScale(ground)
    if (chop > 0) for (const w of CHOP) y += chop * w.amplitude * sin(w.k * (w.dx * x + w.dz * z) - w.omega * time + w.phase)
    return y
  }

  /** Writes the sideways speed of the water at height `y` into `out`. */
  flow(x: number, y: number, z: number, time: number, ground: number, out: { x: number; z: number }): void {
    this.sample(x, z)
    out.x = out.z = 0
    const depth = max(0.4, -ground)
    for (const n of [0, 1] as const) {
      const gx = at[4 + n * 2]!
      const gz = at[5 + n * 2]!
      const slow = hypot(gx, gz)
      if (slow < 1e-5) continue
      const omega = TAU / SWELLS[n].period
      const kh = min(8, omega * slow * depth)
      const reach = cosh(kh * min(1, max(0, (y - ground) / depth))) / sinh(kh)
      const u = (min(0.9, omega * reach * Math.abs(this.train(n, time))) * Math.sign(this.train(n, time))) / slow
      out.x += u * gx
      out.z += u * gz
    }
    const chop = chopScale(ground)
    for (const w of CHOP) {
      const u = chop * w.amplitude * w.omega * exp(w.k * min(0, y)) * sin(w.k * (w.dx * x + w.dz * z) - w.omega * time + w.phase)
      out.x += w.dx * u
      out.z += w.dz * u
    }
  }
}
