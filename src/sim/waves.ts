import { offshore, type Rip } from './currents'
import type { Grid } from '../site/site'

/**
 * The moving surface of the sea. The simulation and the picture both read it, so they agree.
 *
 * Two swells run in from the open sides of a place. How long each takes to reach every spot is
 * worked out once from the depth, so crests bend round the headlands and turn to face the beach.
 * Wind chop is a few plain travelling waves on top.
 */

const { PI, sqrt, sin, cos, min, max, hypot, exp, sinh, cosh } = Math
const TAU = 2 * PI
const G = 9.81

export type Side = 'north' | 'east' | 'south' | 'west'

export interface Swell {
  /** Seconds. */
  period: number
  /** Degrees from north that it travels towards in open water. */
  heading: number
  /** Metres from rest to crest in open water. */
  amplitude: number
  phase: number
  /** Edges of the map that it comes in over, if not simply those it travels away from. */
  from?: readonly Side[]
}

function upstream({ heading, from }: Swell): readonly Side[] {
  if (from) return from
  const { dx, dz } = towards(heading)
  return [dz > 0.02 ? 'north' : 'south', dx > 0.02 ? 'west' : 'east'].filter((_, n) => Math.abs(n ? dx : dz) > 0.02) as Side[]
}

/** Unit direction of a compass heading. */
function towards(heading: number) {
  const a = (heading * PI) / 180
  return { dx: sin(a), dz: -cos(a) }
}

/** Swell arrives in sets: each train swells and fades once every this many waves. */
export const SET = 5
export const SET_DEPTH = 0.4
/** Seconds between the trade-wind waves that the numbers below were first tuned to. */
const SHORT = 8.3
/** Radians by which a set runs ahead, per metre along a crest. Crests rise and fall along their length. */
function setAlong({ heading, period }: Swell) {
  const a = (heading * PI) / 180
  // Longer waves have longer crests.
  const k = (0.052 * SHORT) / period
  return { x: k * cos(a), z: k * sin(a), wander: 1.1, bend: 1.9, start: 3 }
}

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
  const k = TAU / length
  return { ...towards(heading), amplitude, k, omega: sqrt(G * k), phase }
}

/** What reaches a place from open water. Its own depths do the rest. */
export interface SeaInfo {
  /** What a day like this is called, and what it means for a swimmer, where there is a choice. */
  name?: string
  note?: string
  /** The main swell, then a lesser one. */
  swells: [Swell, Swell]
  /** Metres from rest to crest of the smallest wave that reaches the sand, 0.115 if not given. */
  lap?: number
  /** Short waves raised by the local wind: heading in degrees, then metres. */
  chop: [Ripple, Ripple, Ripple, Ripple]
}
interface Ripple {
  heading: number
  length: number
  amplitude: number
  phase: number
}

/** Metres between samples of the swell field. */
const CELL = 2
/** Breaking is measured against a sea of this amplitude, in metres. */
const USUAL = 0.59
/** Broken waves are at most this tall for the water they run over, measured from rest to crest. */
const LIMIT = 0.4
/** Smallest swell anywhere, from rest to crest, unless the place says otherwise. */
const LAP = 0.115
/** Ground up to this height gets a swell field, so a wave can run up the sand. */
const DRY = 2.5

/** Swell at each grid point, interpolated between them. */
export interface SwellField {
  swells: SeaInfo['swells']
  chop: [Wave, Wave, Wave, Wave]
  along: ReturnType<typeof setAlong>
  ridge: Ridge
  /** Takes over outside this one. It has as many samples, further apart. */
  far?: SwellField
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

/** 0 below `from`, 1 above `to`, eased between. */
function ramp(from: number, to: number, v: number): number {
  const t = min(1, max(0, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

function smooth(source: Float32Array, width: number, height: number, passes: number, open: (a: number) => boolean) {
  const mask = new Uint8Array(source.length)
  for (let a = 0; a < mask.length; a++) mask[a] = Number(open(a))
  let from: Float32Array<ArrayBufferLike> = source
  let to: Float32Array<ArrayBufferLike> = new Float32Array(from)
  for (let p = 0; p < passes; p++) {
    for (let j = 1; j < height - 1; j++) {
      for (let a = j * width + 1, end = a + width - 2; a < end; a++) {
        if (!mask[a]) continue
        let sum = 2 * from[a]!
        let n = 2
        if (mask[a - 1]) {
          sum += from[a - 1]!
          n++
        }
        if (mask[a + 1]) {
          sum += from[a + 1]!
          n++
        }
        if (mask[a - width]) {
          sum += from[a - width]!
          n++
        }
        if (mask[a + width]) {
          sum += from[a + width]!
          n++
        }
        to[a] = sum / n
      }
    }
    const last = from
    from = to
    to = last === source ? new Float32Array(from) : last
  }
  return from
}

/** Arrival time everywhere, spreading from open water (fast marching). Also lists cells in order. */
function arrivals(ground: Float32Array, width: number, height: number, CELL: number, swell: Swell, rim?: (i: number, j: number) => number) {
  const omega = TAU / swell.period
  const open = speed(40, omega)
  const { dx, dz } = towards(swell.heading)
  const px = (dx * CELL) / open
  const pz = (dz * CELL) / open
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
    if (rim ? ground[c]! > DRY : ground[c]! > -6) return
    const t = rim ? rim(i, j) : i * px + j * pz
    if (!Number.isFinite(t)) return
    time[c] = t
    push(c, t)
  }
  const sides = upstream(swell)
  const comes = (side: Side) => !!rim || sides.includes(side)
  for (let i = 0; i < width; i++) {
    if (comes('south')) seed(i, height - 1)
    if (comes('north')) seed(i, 0)
  }
  for (let j = 0; j < height; j++) {
    if (comes('east')) seed(width - 1, j)
    if (comes('west')) seed(0, j)
  }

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

/** Builds the swell field for a place. Takes a fraction of a second. `size` scales the swell that arrives. */
export function buildSwell(grid: Grid, heightAt: (x: number, z: number) => number, sea: SeaInfo, size = 1, far?: Grid): SwellField {
  const around = ({ x, z, width, height, cell }: Grid, step: number): Lattice => ({
    x: x + step / 2, z: z + step / 2, cell: step,
    width: Math.floor(((width - 1) * cell) / step), height: Math.floor(((height - 1) * cell) / step),
  })
  const near = around(grid, CELL)
  if (!far) return solve(near, heightAt, sea, size).field
  const wide = around(far, (CELL * far.cell) / grid.cell)
  // The fine samples have to fall on the lines between the coarse ones, or the two would part along the seam.
  wide.x -= (((wide.x - near.x) % CELL) + CELL) % CELL
  wide.z -= (((wide.z - near.z) % CELL) + CELL) % CELL
  const outer = solve(wide, heightAt, sea, size)
  return { ...solve(near, heightAt, sea, size, outer).field, far: outer.field }
}

/** Where the samples of a field are. */
interface Lattice {
  x: number
  z: number
  cell: number
  width: number
  height: number
}

interface Solved {
  field: SwellField
  reached(a: number): boolean
  /** Height of the swell before the shallows made it taller. */
  flux: Float32Array
}

/** Samples over which a fine field turns into the wider one. */
const RIM = 12

function solve(at: Lattice, heightAt: (x: number, z: number) => number, sea: SeaInfo, size: number, outer?: Solved): Solved {
  const { swells, chop, lap = LAP } = sea
  const { width, height, cell: step, x: x0, z: z0 } = at
  const cells = width * height
  const raw = new Float32Array(cells)
  for (let j = 0, a = 0; j < height; j++) for (let i = 0; i < width; i++, a++) raw[a] = heightAt(x0 + i * step, z0 + j * step)
  // The same width in metres however far apart the samples are.
  const passes = (n: number) => max(1, Math.round(n * (CELL / step) ** 2))
  // Waves feel the general depth, not each coral head.
  const ground = smooth(raw, width, height, passes(6), () => true)

  /** Place among the samples of the wider field, and a value there. Infinite where the swell never got to. */
  const wide = outer?.field
  const beyond = (from: Float32Array, i: number, j: number, stride = 1, slot = 0) => {
    const u = (x0 + i * step - wide!.x) / wide!.cell
    const v = (z0 + j * step - wide!.z) / wide!.cell
    const c = Math.floor(v) * wide!.width + Math.floor(u)
    const f = u - Math.floor(u)
    const g = v - Math.floor(v)
    const read = (b: number) => from[b * stride + slot]!
    return (read(c) * (1 - f) + read(c + 1) * f) * (1 - g) + (read(c + wide!.width) * (1 - f) + read(c + wide!.width + 1) * f) * g
  }
  const rim = (n: 0 | 1) =>
    outer &&
    ((i: number, j: number) => {
      const c = Math.round((z0 + j * step - wide!.z) / wide!.cell) * wide!.width + Math.round((x0 + i * step - wide!.x) / wide!.cell)
      return outer.reached(c) ? beyond(wide!.waves, i, j, 4, n) : Infinity
    })
  const first = arrivals(ground, width, height, step, swells[0], rim(0))
  const second = arrivals(ground, width, height, step, swells[1], rim(1))
  const met = [first, second].map(({ time }) => (a: number) => Number.isFinite(time[a]!))
  const reached = met[0]!
  const times = [first, second].map(({ time }, n) => smooth(time, width, height, passes(8), met[n]!))

  // Where wave fronts meet over the sand they leave creases, which the edge of the wash would trace.
  for (const [n, t] of times.entries()) {
    const soft = smooth(t, width, height, passes(36), met[n]!)
    for (let a = 0; a < cells; a++) if (met[n]!(a)) t[a] = t[a]! + (soft[a]! - t[a]!) * ramp(-1.4, -0.3, ground[a]!)
  }

  const waves = new Float32Array(cells * 4)
  const slopes = new Float32Array(cells * 4)
  const breaking = new Float32Array(cells)
  const late = [first, second].map(({ order }) => (times[0]![order[order.length - 1] ?? -1] ?? 0) + 1)
  for (let n = 0; n < 2; n++) {
    const t = times[n]!
    for (let a = 0; a < cells; a++) if (!Number.isFinite(t[a]!)) t[a] = late[n]!
    for (let j = 0, a = 0; j < height; j++) {
      for (let i = 0; i < width; i++, a++) {
        if (!met[n]!(a)) continue
        const side = (b: number, inside: boolean) => (inside && met[n]!(b) ? b : a)
        const w = side(a - 1, i > 0)
        const e = side(a + 1, i < width - 1)
        const s = side(a + width, j < height - 1)
        const m = side(a - width, j > 0)
        const gx = e === w ? 0 : (t[e]! - t[w]!) / ((e - w) * step)
        const gz = s === m ? 0 : (t[s]! - t[m]!) / (((s - m) / width) * step)
        slopes[a * 4 + n * 2] = gx
        slopes[a * 4 + n * 2 + 1] = gz
      }
    }
  }

  // Height follows each wave inwards: it spreads round corners, grows as it slows, and breaks.
  const omega = TAU / swells[0].period
  const base = swells[0].amplitude * size
  const unit = (a: number, axis: 0 | 1) => {
    const gx = slopes[a * 4]!
    const gz = slopes[a * 4 + 1]!
    return (axis ? gz : gx) / max(1e-6, hypot(gx, gz))
  }
  const flux = new Float32Array(cells)
  const amplitude = new Float32Array(cells)
  const reference = sqrt(speed(40, omega) * group(40, omega))
  // Foam goes by the height lost over each metre.
  const churn = (7 * CELL * base) / (step * USUAL * size)
  for (const a of first.order) {
    const i = a % width
    const j = (a - i) / width
    const depth = -ground[a]!
    const shoal = reference / sqrt(speed(depth, omega) * group(depth, omega))
    if (i < 1 || j < 1 || i > width - 2 || j > height - 2) {
      const came = outer ? beyond(outer.flux, i, j) : 1
      flux[a] = came
      amplitude[a] = outer ? came * shoal : 1
      continue
    }
    const nx = unit(a, 0)
    const nz = unit(a, 1)
    const fromX = nx > 0 ? a - 1 : a + 1
    const fromZ = nz > 0 ? a - width : a + width
    const wx = Math.abs(nx) * Number(reached(fromX))
    const wz = Math.abs(nz) * Number(reached(fromZ))
    const upstream = wx + wz > 0 ? (wx * flux[fromX]! + wz * flux[fromZ]!) / (wx + wz) : 0
    const spread = (unit(a + 1, 0) - unit(a - 1, 0) + unit(a + width, 1) - unit(a - width, 1)) / (2 * step)
    const path = step / max(0.7, Math.abs(nx) + Math.abs(nz))
    const drag = 0.006 * (1 - min(1, max(0, depth / 2.2)))
    let f = upstream * exp(-path * (0.2 * min(0.02, max(-0.006, spread)) + drag))
    const most = (LIMIT * max(0.34, depth)) / (base * 1.25)
    const grown = f * shoal
    if (grown > most) {
      breaking[a] = min(1, (grown - most) * churn)
      f = most / shoal
    }
    flux[a] = f
    amplitude[a] = f * shoal
  }
  // Enough always gets through to lap at the sand.
  // It stands up once more before it falls on the beach.
  for (let a = 0; a < cells; a++) {
    const shoal = ramp(-1.9, -0.8, ground[a]!) * (1 - ramp(-0.3, 0.5, ground[a]!))
    amplitude[a] = max(amplitude[a]!, (lap * min(2, size) * (1 + 0.65 * shoal)) / base)
  }
  const height1 = smooth(amplitude, width, height, passes(10), reached)
  const foam = smooth(breaking, width, height, passes(5), reached)
  for (let a = 0; a < cells; a++) {
    const tall = (height1[a]! * base) / max(0.3, -ground[a]!)
    waves.set([times[0]![a]!, times[1]![a]!, height1[a]! * size, ramp(0.06, 0.26, tall)], a * 4)
    breaking[a] = min(1, foam[a]! * 2)
  }
  if (wide) {
    for (let j = 0, a = 0; j < height; j++) {
      for (let i = 0; i < width; i++, a++) {
        const t = min(i, j, width - 1 - i, height - 1 - j) / RIM
        if (t >= 1) continue
        const ease = (from: Float32Array, stride: number, slot: number, into: Float32Array) => {
          const there = beyond(from, i, j, stride, slot)
          into[a * stride + slot] = there + (into[a * stride + slot]! - there) * t * t * (3 - 2 * t)
        }
        for (let n = 0; n < 4; n++) {
          ease(wide.waves, 4, n, waves)
          ease(wide.slopes, 4, n, slopes)
        }
        ease(wide.breaking, 1, 0, breaking)
      }
    }
  }
  const field: SwellField = {
    swells,
    chop: chop.map((w) => wave(w.heading, w.length, w.amplitude, w.phase)) as SwellField['chop'],
    along: setAlong(swells[0]),
    ridge: ridgeOf(swells[0]),
    width, height, cell: step, x: x0, z: z0, waves, slopes, breaking,
  }
  return { field, reached, flux }
}

/** Chop dies out over shallow ground: 0 on dry land, 1 from 3 m depth. */
export function chopScale(ground: number): number {
  const t = min(1, max(0, -ground / 3))
  return t * (2 - t)
}

/** Slow lobes in the thin wash on the sand, which never runs up in a straight line. Metres, then radians per metre and second. */
export const LOBES = [
  { height: 0.026, x: 0.61, z: -0.38, rate: 0.31 },
  { height: 0.02, x: -0.47, z: -1.03, rate: -0.43 },
  { height: 0.012, x: 1.72, z: 0.94, rate: 0.57 },
] as const

/** Full at the water's edge, gone where it is knee deep. */
export function lobeScale(ground: number): number {
  return ramp(-0.55, -0.12, ground)
}

/** In open water crests are a little sharper than troughs. */
export const PEAK = 0.18
/** Near breaking a wave is a lone ridge with flat water between. */
export interface Ridge {
  /** How far its front and its back reach, in radians of the cycle. */
  front: number
  back: number
  /** Height of the flat water below rest level, so that the average stays at zero. */
  sag: number
}

/** A ridge passes in the same few seconds however long the wait for the next one. */
function ridgeOf({ period }: Swell): Ridge {
  const share = min(1, SHORT / period)
  const front = 0.5 * share
  const back = 1.05 * share
  return { front, back, sag: ((front + back) * sqrt(PI)) / TAU }
}

/** About -1 to 1 over one wave. `angle` grows with time and the crest passes at 0. */
function waveShape(angle: number, steep: number, { front, back, sag }: Ridge): number {
  const swell = cos(angle + PEAK * sin(angle)) + PEAK / 2
  const a = angle - TAU * Math.round(angle / TAU)
  const r = a / (a < 0 ? front : back)
  return swell + (2 * exp(-r * r) - sag - swell) * steep
}

/** Share of its full height that a wave has here, as sets come and go. */
function setShare(angle: number, x: number, z: number, set: SwellField['along']): number {
  const along = x * set.x + z * set.z
  return 1 - SET_DEPTH * (1 - cos(angle / SET + set.start + along + set.wander * sin(along * set.bend)))
}

const at: [number, number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0, 0]

/** Plain data and lookups for one place. */
export class Sea {
  rip?: Rip

  constructor(public field: SwellField) {}

  /** The finest field that reaches a place. */
  fieldAt(x: number, z: number): SwellField {
    const { far, width, height, cell, x: x0, z: z0 } = this.field
    if (!far) return this.field
    const u = (x - x0) / cell
    const v = (z - z0) / cell
    return u >= 0 && v >= 0 && u <= width - 1.001 && v <= height - 1.001 ? this.field : far
  }

  /** Fills `at` with the two arrivals, amplitude, steepness and the four slopes. */
  private sample(x: number, z: number): void {
    const field = this.fieldAt(x, z)
    const { width, height, cell, waves, slopes } = field
    const px = (x - field.x) / cell
    const pz = (z - field.z) / cell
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

  private train(n: 0 | 1, x: number, z: number, time: number, steep = at[3]): number {
    const { period, amplitude, phase } = this.field.swells[n]
    const angle = (TAU / period) * (time - at[n]!) + phase
    return amplitude * at[2] * setShare(angle, x, z, this.field.along) * waveShape(angle, steep, this.field.ridge)
  }

  /** Height of the water at a point. Over dry land it is how far the last wave can reach up. */
  height(x: number, z: number, time: number, ground: number): number {
    this.sample(x, z)
    let y = this.train(0, x, z, time) + this.train(1, x, z, time)
    const chop = chopScale(ground)
    const wash = lobeScale(ground)
    if (wash > 0) for (const l of LOBES) y += wash * l.height * sin(l.x * x + l.z * z + l.rate * time)
    if (chop > 0) for (const w of this.field.chop) y += chop * w.amplitude * sin(w.k * (w.dx * x + w.dz * z) - w.omega * time + w.phase)
    return y
  }

  /** Metres from rest to crest of the tallest swell that comes by here. */
  reach(x: number, z: number): number {
    this.sample(x, z)
    return at[2] * this.field.swells[0].amplitude
  }

  /** Writes the sideways speed of the water at height `y` into `out`. */
  flow(x: number, y: number, z: number, time: number, ground: number, out: { x: number; z: number }): void {
    this.sample(x, z)
    out.x = out.z = 0
    if (this.rip) {
      const u = offshore(this.rip, x, y, z, time, ground)
      out.x = this.rip.dx * u
      out.z = this.rip.dz * u
    }
    const depth = max(0.4, -ground)
    for (const n of [0, 1] as const) {
      const gx = at[4 + n * 2]!
      const gz = at[5 + n * 2]!
      const slow = hypot(gx, gz)
      if (slow < 1e-5) continue
      const omega = TAU / this.field.swells[n].period
      const kh = min(8, omega * slow * depth)
      const reach = cosh(kh * min(1, max(0, (y - ground) / depth))) / sinh(kh)
      // The whole wave carries a swimmer along, not the sharp ridge on it, which would jerk.
      const rise = this.train(n, x, z, time, 0)
      const u = (min(0.9, omega * reach * Math.abs(rise)) * Math.sign(rise)) / slow
      out.x += u * gx
      out.z += u * gz
      if (n === 0) this.surge(x, y, z, time, out)
    }
    const chop = chopScale(ground)
    for (const w of this.field.chop) {
      const u = chop * w.amplitude * w.omega * exp(w.k * min(0, y)) * sin(w.k * (w.dx * x + w.dz * z) - w.omega * time + w.phase)
      out.x += w.dx * u
      out.z += w.dz * u
    }
  }
  /** The white water of a breaking wave rushes forward with it, near the surface. */
  private surge(x: number, y: number, z: number, time: number, out: { x: number; z: number }): void {
    const field = this.fieldAt(x, z)
    const { width, height, cell, breaking, swells, along, ridge } = field
    const i = Math.round((x - field.x) / cell)
    const j = Math.round((z - field.z) / cell)
    if (i < 1 || j < 1 || i > width - 2 || j > height - 2) return
    const a = j * width + i
    const broken = (2 * breaking[a]! + breaking[a - 1]! + breaking[a + 1]! + breaking[a - width]! + breaking[a + width]!) / 6
    if (broken < 0.01) return
    const angle = (TAU / swells[0].period) * (time - at[0]) + swells[0].phase
    const share = setShare(angle, x, z, along)
    const near = angle - TAU * Math.round(angle / TAU)
    const r = near * (0.5 / ridge.front)
    const front = ramp(-0.75, -0.2, r) * (1 - ramp(0.1, 1, r))
    const tall = 2 * swells[0].amplitude * at[2] * share
    const slow = max(0.12, hypot(at[4], at[5]))
    const push = (broken * front * min(1, tall / 0.5) * 0.45 * exp(2.5 * min(0, y + 0.2))) / slow
    out.x += (push * at[4]) / slow
    out.z += (push * at[5]) / slow
  }
}
