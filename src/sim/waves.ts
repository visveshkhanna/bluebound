import { offshore, type Rip } from './currents'
import { latest, surge, type Fall } from './calving'
import type { River } from '../site/river'
import { standing, type Pool } from './pools'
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

/** Where a wave breaks for surfers: it peels along a line that lies at a slant to its crest. */
export interface Break {
  /** Where the lip first falls, and where the last of the wave runs out into deep water. */
  from: [number, number]
  to: [number, number]
  /** Degrees from north that the waves travel towards here. */
  heading: number
  /** Metres from trough to crest of the largest waves of a set. */
  height: number
  /** 0 for a crumbling wave on sand, 1 for one that throws its lip clear of the face. */
  hollow: number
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
  /** Share of the usual ripple of thin water running over sand, 1 if not given. */
  wash?: number
  /** Short waves raised by the local wind: heading in degrees, then metres. */
  chop: [Ripple, Ripple, Ripple, Ripple]
  break?: Break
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
  size: number
  swells: SeaInfo['swells']
  chop: [Wave, Wave, Wave, Wave]
  /** As in `SeaInfo`. */
  wash: number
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
  /** Four numbers per sample: arrival of each swell in seconds, amplitude factor, height of the ground as waves feel it. */
  waves: Float32Array<ArrayBuffer>
  /** Four per sample: change of arrival per metre along x and z for each swell. */
  slopes: Float32Array<ArrayBuffer>
  /** Energy lost to breaking, 0 to 1. This is where foam is made. */
  breaking: Float32Array<ArrayBuffer>
  peel?: Peel
  /** What shallower and deeper water makes of the same waves, where there is a tide. */
  tides?: [low: Stage, high: Stage]
}

/** Waves with the sea at another level. Between the two, and the mean, they are mixed. */
export interface Stage {
  level: number
  /** Amplitude factor of each sample. */
  tall: Float32Array<ArrayBuffer>
  breaking: Float32Array<ArrayBuffer>
  past?: Float32Array<ArrayBuffer>
}

/** The part of a field in which waves can be surfed. */
export interface Peel {
  spot: Break
  /** Two per sample: metres that a wave has come since it broke, negative before, and the mark that `peelAt` gives. */
  past: Float32Array<ArrayBuffer>
  /** The sets here, which are the same all along a crest. */
  sets: Sets
}

/** Metres further out that waves break for each metre that the sea falls. */
export const RETREAT = 14

/** Metres that `past` can hold either side of the line where waves break. */
export const PAST = { from: -128, to: 384 } as const

/** How much of a surfed wave there is, from the mark of a place. */
const surfShare = (mark: number): number => ramp(0.5, 1, mark)

/** Directions of a break: `n` the way the waves go, `l` along the line on which they break. */
export function bearings({ from: [x, z], to: [u, v], heading }: Break) {
  const length = hypot(u - x, v - z)
  const { dx, dz } = towards(heading)
  return { nx: dx, nz: dz, lx: (u - x) / length, lz: (v - z) / length, length }
}

/**
 * Metres past the line, and a mark of 0 to 1. Up to a half, sets come to agree all along a crest. From there on,
 * the wave takes on the shape of one to surf.
 */
function peelAt(spot: Break): (x: number, z: number) => { past: number; weight: number } {
  const { nx, nz, lx, lz, length } = bearings(spot)
  const { from: [x0, z0], height } = spot
  const turn = nx * lz - nz * lx
  const out = { past: 0, weight: 0 }
  return (x, z) => {
    const px = x - x0
    const pz = z - z0
    const along = (nx * pz - nz * px) / turn
    // Past the end of the line the water is too deep for the wave to break.
    const past = (px * lz - pz * lx) / turn - 3 * max(0, along - length)
    out.past = min(PAST.to, max(PAST.from, past))
    const inside = (room: number, ease: number, long: number) =>
      ramp(-room - ease, -room, along) * (1 - ramp(length + room, length + room + ease, along)) *
      ramp(-long - 10 * height, -long, past) * (1 - ramp(24 * height + room, 34 * height + room, past))
    out.weight = 0.5 * inside(10 * height + 15, 45, 22 * height + length) + 0.5 * inside(0, 9 * height, 12 * height)
    return out
  }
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
  // Most cells have four open neighbours on every pass.
  for (let a = width + 1; a < mask.length - width - 1; a++) {
    if (mask[a] && mask[a - 1] && mask[a + 1] && mask[a - width] && mask[a + width]) mask[a] = 2
  }
  let from: Float32Array<ArrayBufferLike> = source
  let to: Float32Array<ArrayBufferLike> = new Float32Array(from)
  for (let p = 0; p < passes; p++) {
    for (let j = 1; j < height - 1; j++) {
      for (let a = j * width + 1, end = a + width - 2; a < end; a++) {
        if (mask[a] === 2) {
          to[a] = (2 * from[a]! + from[a - 1]! + from[a + 1]! + from[a - width]! + from[a + width]!) / 6
          continue
        }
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

/** Samples that times are carried on under the land. */
const INLAND = 6

/**
 * Carries times from the water's edge on under the land, where no wave arrives. Values are read
 * between samples, and next to a time of its own for dry land a whole train of waves would fit in between.
 */
function carryOn(time: Float32Array, width: number, otherwise: number): void {
  const cells = time.length
  const queued = new Uint8Array(cells)
  const sides = [-1, 1, -width, width]
  const beside = (a: number, b: number, k: number) => b >= 0 && b < cells && (k > 1 || Math.floor(a / width) === Math.floor(b / width))
  let edge: number[] = []
  for (let a = 0; a < cells; a++) {
    if (!Number.isFinite(time[a]!)) continue
    for (let k = 0; k < 4; k++) {
      const b = a + sides[k]!
      if (beside(a, b, k) && !queued[b] && !Number.isFinite(time[b]!)) (queued[b] = 1, edge.push(b))
    }
  }
  for (let n = 0; n < INLAND && edge.length; n++) {
    const next: number[] = []
    const means = edge.map((a) => {
      let sum = 0
      let near = 0
      for (let k = 0; k < 4; k++) {
        const b = a + sides[k]!
        if (!beside(a, b, k)) continue
        if (Number.isFinite(time[b]!)) (sum += time[b]!, near++)
        else if (!queued[b]) (queued[b] = 1, next.push(b))
      }
      return sum / near
    })
    edge.forEach((a, k) => (time[a] = means[k]!))
    edge = next
  }
  for (let a = 0; a < cells; a++) if (!Number.isFinite(time[a]!)) time[a] = otherwise
}

/** Builds the swell field for a place. Takes a fraction of a second. `size` scales the swell that arrives, and `tide` is how far the sea rises and falls. */
export function buildSwell(grid: Grid, heightAt: (x: number, z: number) => number, sea: SeaInfo, size = 1, far?: Grid, tide = 0): SwellField {
  const around = ({ x, z, width, height, cell }: Grid, step: number): Lattice => ({
    x: x + step / 2, z: z + step / 2, cell: step,
    width: Math.floor(((width - 1) * cell) / step), height: Math.floor(((height - 1) * cell) / step),
  })
  const near = around(grid, CELL)
  if (!far) return solve(near, heightAt, sea, size, tide).field
  const wide = around(far, (CELL * far.cell) / grid.cell)
  // The fine samples have to fall on the lines between the coarse ones, or the two would part along the seam.
  wide.x -= (((wide.x - near.x) % CELL) + CELL) % CELL
  wide.z -= (((wide.z - near.z) % CELL) + CELL) % CELL
  const outer = solve(wide, heightAt, sea, size, tide)
  return { ...solve(near, heightAt, sea, size, tide, outer).field, far: outer.field }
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
  /** Height of the swell before the shallows made it taller, at mean, low and high water. */
  flux: Float32Array[]
}

/** Samples over which a fine field turns into the wider one. */
const RIM = 12

function solve(at: Lattice, heightAt: (x: number, z: number) => number, sea: SeaInfo, size: number, tide: number, outer?: Solved): Solved {
  const { swells, chop, lap = LAP, wash = 1 } = sea
  const spot = outer ? sea.break : undefined
  const { width, height, cell: step, x: x0, z: z0 } = at
  const cells = width * height
  const raw = new Float32Array(cells)
  for (let j = 0, a = 0; j < height; j++) for (let i = 0; i < width; i++, a++) raw[a] = heightAt(x0 + i * step, z0 + j * step)
  // The same width in metres however far apart the samples are.
  const passes = (n: number) => max(1, Math.round(n * (CELL / step) ** 2))
  // Waves feel the general depth, not each coral head.
  const ground = smooth(raw, width, height, passes(6), () => true)
  const surfing = spot && new Float32Array(cells * 2)
  if (spot) {
    const peel = peelAt(spot)
    // Single boulders do not bend a wave that people line up for.
    const soft = smooth(ground, width, height, passes(70), () => true)
    for (let j = 0, a = 0; j < height; j++) {
      for (let i = 0; i < width; i++, a++) {
        const { past: p, weight } = peel(x0 + i * step, z0 + j * step)
        surfing![a * 2] = p
        surfing![a * 2 + 1] = weight
        const surfed = surfShare(weight * ramp(-0.2, -0.7, ground[a]!))
        ground[a]! += (soft[a]! - ground[a]!) * ramp(0, 0.5, surfed) * ramp(-0.8, -2, ground[a]!)
      }
    }
  }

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
  const late = [first, second].map(({ order }) => (times[0]![order[order.length - 1] ?? -1] ?? 0) + 1)
  for (let n = 0; n < 2; n++) {
    const t = times[n]!
    carryOn(t, width, late[n]!)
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
  // Each tide uses the same directions. The output buffer is free until all three have settled.
  const directions = new Float64Array(waves.buffer)
  for (let a = 0; a < cells; a++) {
    const gx = slopes[a * 4]!
    const gz = slopes[a * 4 + 1]!
    const length = max(1e-6, hypot(gx, gz))
    directions[2 * a] = gx / length
    directions[2 * a + 1] = gz / length
  }
  const unit = (a: number, axis: 0 | 1) => directions[2 * a + axis]!
  const reference = sqrt(speed(40, omega) * group(40, omega))
  // Foam goes by the height lost over each metre.
  const churn = (7 * CELL * base) / (step * USUAL * size)
  // The tide hardly bends the way waves go, so only their height is worked out for each level.
  const settle = (level: number, slot: number) => {
    const flux = new Float32Array(cells)
    const amplitude = new Float32Array(cells)
    const breaking = new Float32Array(cells)
    const past = surfing && new Float32Array(cells * 2)
    if (past) {
      for (let a = 0; a < cells; a++) {
        past[a * 2] = min(PAST.to, max(PAST.from, surfing[a * 2]! - level * RETREAT))
        past[a * 2 + 1] = surfing[a * 2 + 1]! * ramp(-0.2, -0.7, ground[a]! - level)
      }
    }
    for (const a of first.order) {
      const i = a % width
      const j = (a - i) / width
      const depth = level - ground[a]!
      const shoal = reference / sqrt(speed(depth, omega) * group(depth, omega))
      if (i < 1 || j < 1 || i > width - 2 || j > height - 2) {
        const came = outer ? beyond(outer.flux[slot]!, i, j) : 1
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
      const surfed = past ? surfShare(past[a * 2 + 1]!) : 0
      if (surfed > 0) {
        // The shelf gathers each wave up to its full height, and it loses more than half of that once broken.
        const broken = past![a * 2]!
        const full = spot!.height / (2 * swells[0].amplitude * shoal)
        const near = (share: number, reach: number) => (share * full - f) * (1 - exp((-path * surfed) / (reach * spot!.height)))
        f += broken < 2 * spot!.height ? near(1, 5) : min(0, near(0.42, 9))
      }
      const grown = f * shoal
      if (grown > most && surfed < 0.5) {
        breaking[a] = min(1, (grown - most) * churn)
        f = most / shoal
      }
      flux[a] = f
      amplitude[a] = f * shoal
    }
    // Enough always gets through to lap at the sand.
    // It stands up once more before it falls on the beach.
    for (let a = 0; a < cells; a++) {
      const above = ground[a]! - level
      const shoal = ramp(-1.9, -0.8, above) * (1 - ramp(-0.3, 0.5, above))
      amplitude[a] = max(amplitude[a]!, (lap * min(2, size) * (1 + 0.65 * shoal)) / base)
    }
    if (spot) {
      for (let a = 0; a < cells; a++) {
        const since = past![a * 2]! / spot.height
        breaking[a] = max(breaking[a]!, 0.5 * surfShare(past![a * 2 + 1]!) * ramp(0.4, 2.5, since) * (1 - ramp(20, 30, since)))
      }
    }
    const height1 = smooth(amplitude, width, height, passes(10), reached)
    const foam = smooth(breaking, width, height, passes(5), reached)
    const tall = new Float32Array(cells)
    for (let a = 0; a < cells; a++) {
      tall[a] = height1[a]! * size
      breaking[a] = min(1, foam[a]! * 2)
    }
    return { level, flux, tall, breaking, past }
  }
  const mean = settle(0, 0)
  const tides = tide ? ([settle(-tide, 1), settle(tide, 2)] as const) : undefined
  for (let a = 0; a < cells; a++) {
    waves[a * 4] = times[0]![a]!
    waves[a * 4 + 1] = times[1]![a]!
    waves[a * 4 + 2] = mean.tall[a]!
    waves[a * 4 + 3] = ground[a]!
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
        ease(wide.breaking, 1, 0, mean.breaking)
        tides?.forEach((stage, n) => {
          ease(wide.tides![n]!.tall, 1, 0, stage.tall)
          ease(wide.tides![n]!.breaking, 1, 0, stage.breaking)
        })
      }
    }
  }
  const along = setAlong(swells[0])
  // The largest wave of a set is the one that is largest out at sea too.
  const biggest = spot && -Math.round((setAt(spot.from[0], spot.from[1], along) * SET) / TAU)
  const field: SwellField = {
    size, swells,
    chop: chop.map((w) => wave(w.heading, w.length, w.amplitude, w.phase)) as SwellField['chop'],
    wash,
    along,
    ridge: ridgeOf(swells[0]),
    width, height, cell: step, x: x0, z: z0, waves, slopes, breaking: mean.breaking,
    ...(tides && { tides: tides.map(({ level, tall, breaking, past }) => ({ level, tall, breaking, past })) as SwellField['tides'] }),
    ...(spot && { peel: { spot, past: mean.past!, sets: setsOf(wavesOf(swells[0].period), biggest!) } }),
  }
  return { field, reached, flux: [mean, ...(tides ?? [])].map((m) => m.flux) }
}

/** Chop dies out over shallow ground: 0 on dry land, 1 from 3 m depth. `ground` is its height over still water. */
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

/** The sets of a break, as a mean and two waves over the cycle of a set: depth and phase of each. */
export interface Sets {
  mean: number
  once: [depth: number, phase: number]
  twice: [depth: number, phase: number]
}

/** Shares of five waves in a row, the largest first. Learners get one about every 15 to 25 seconds, whatever the period. */
function wavesOf(period: number): readonly number[] {
  if (period < 11) return [1, 0.38, 0.76, 0.36, 0.52]
  return period < 14.5 ? [1, 0.88, 0.62, 0.32, 0.64] : [1, 0.86, 0.66, 0.7, 0.64]
}

/** The smooth curve through the shares of a set, which begins with the wave `first`. */
function setsOf(shares: readonly number[], first: number): Sets {
  const part = (n: number): [number, number] => {
    let c = 0, s = 0
    shares.forEach((v, m) => {
      const a = (TAU * n * (m + first)) / SET
      c += (2 / SET) * v * cos(a)
      s += (2 / SET) * v * sin(a)
    })
    return [hypot(c, s), Math.atan2(-s, c)]
  }
  return { mean: shares.reduce((a, b) => a + b) / SET, once: part(1), twice: part(2) }
}

/** How far a set runs ahead at a place, in radians. */
function setAt(x: number, z: number, set: SwellField['along']): number {
  const along = x * set.x + z * set.z
  return set.start + along + set.wander * sin(along * set.bend)
}

/** Share of its full height that a wave has here, as sets come and go. */
function setShare(angle: number, x: number, z: number, set: SwellField['along'], peel?: Peel): number {
  const turn = angle / SET
  const open = 1 - SET_DEPTH * (1 - cos(turn + setAt(x, z, set)))
  if (!peel || !at[9]) return open
  const { mean, once, twice } = peel.sets
  const surfed = mean + once[0] * cos(turn + once[1]) + twice[0] * cos(2 * turn + twice[1])
  return open + (surfed - open) * ramp(0, 0.5, at[9])
}

/**
 * How a surfed wave is built, in multiples of its height. `swell` to `bore` are lengths of its face: long while it
 * comes in, short as the lip goes over, and a tumbling bank in the end. Each pair is for a hollow of 0 and of 1.
 */
export const FACE = {
  swell: 3.2, steep: [1.7, 0.72], tube: [1.5, 0.42], bore: 0.95, back: 2.5,
  /** The top of the wave is this round, as a share of the length of its face and of its back. */
  round: [0.22, 0.08],
  /** Where along its way each of those takes over, before and after it breaks. */
  rises: [-10, -0.5], curls: [-0.3, 1.2], tumbles: [3.6, 6],
  /** Waves below this share of the full height, and up to this, stay gentle. */
  small: [0.35, 0.75],
  /** A wave without any height breaks this much further in than the largest. */
  late: 6,
  /** Of the second swell, which only ruffles the face. */
  cross: 0.3,
  lumps: 0.05,
} as const
/** The lip leaves the crest level and falls freely, until the tube behind it fills with foam. */
export const LIP = {
  /** Metres per second faster than the wave, for a hollow of 0 and 1 and a wave of one metre. */
  throw: [0.6, 2.15],
  /** Heights travelled when the tube begins to close, and when it has. */
  closes: [3.2, 4.4],
  /** Waves less hollow than this only crumble. */
  least: 0.2,
} as const

/** The falling lip at one point of a crest. */
export interface Lip {
  /** Metres per second by which it outruns the wave. */
  throw: number
  /** Seconds for which its tip has been falling, until it lands. */
  falling: number
  /** Whether the tip has reached the water. */
  landed: boolean
}
export const createLip = (): Lip => ({ throw: 0, falling: 0, landed: false })

/** The lip of a wave of `face`, whose crest has come `since` heights past the break. Returns whether there is one. */
export function lipOf({ tall, speed, share }: Face, since: number, hollow: number, out: Lip): boolean {
  out.throw = (LIP.throw[0] + (LIP.throw[1] - LIP.throw[0]) * hollow) * sqrt(tall) * ramp(FACE.small[0], FACE.small[1], share)
  const lands = sqrt((2 * tall) / G)
  const age = (since * tall) / speed
  out.falling = max(0, min(lands, age))
  out.landed = age >= lands
  return hollow >= LIP.least && age > 0 && since < LIP.closes[1] && out.throw > 0.5
}
/** Metres that the lip has dropped after so many seconds. */
export const dropped = (seconds: number): number => (G / 2) * seconds * seconds

/** White water heaps up in lumps that roll forward with it. Radians per metre and per second. */
export const LUMPS = [
  { x: 1.13, z: 0.83, rate: 2.9 },
  { x: -0.71, z: 1.57, rate: -3.7 },
] as const

/** Heights that a wave has travelled since it broke. */
function since(past: number, share: number, tall: number, { height }: Break): number {
  return (past - FACE.late * height * (1 - share)) / tall
}

/** Length of the face in metres. */
function faceLength(u: number, tall: number, share: number, { hollow, height }: Pick<Break, 'hollow' | 'height'>): number {
  const between = ([a, b]: readonly [number, number]) => a + (b - a) * hollow
  const stands = ramp(FACE.small[0], FACE.small[1], share)
  let k = FACE.swell + (between(FACE.steep) - FACE.swell) * ramp(FACE.rises[0], FACE.rises[1], (u * tall) / height) * stands
  k += (between(FACE.tube) - k) * ramp(FACE.curls[0], FACE.curls[1], u) * stands
  k += (FACE.bore - k) * ramp(FACE.tumbles[0], FACE.tumbles[1], u)
  return k * tall + 0.25
}

/** From 0 in the trough to 1 at the crest, `ahead` metres in front of it. */
function faceShape(ahead: number, length: number, tall: number): number {
  const long = ahead < 0 ? FACE.back * tall + 0.5 : length
  const e = long * FACE.round[ahead < 0 ? 1 : 0]
  return exp((e - hypot(ahead, e)) / long)
}

/** Metres by which the water lies below the crest of `face`, `ahead` metres in front of it. */
export const faceDrop = ({ tall, length }: Readonly<Face>, ahead: number): number => tall * (1 - faceShape(ahead, length, tall))

/** A surfed wave at one place and moment. */
export interface Face {
  /** How much of a surfed wave there is here, 0 to 1. Without any, nothing else here means much. */
  weight: number
  /** Metres to the crest behind, or negative in front of the next one. */
  ahead: number
  /** Trough to crest here and now. */
  tall: number
  /** Share of the largest waves, 0.2 to 1. */
  share: number
  /** Heights travelled since the lip fell, negative before. */
  since: number
  /** Metres from here to where the largest waves break, negative before. */
  past: number
  /** Metres per second, and the way it goes. */
  speed: number
  nx: number
  nz: number
  /** Metres. */
  length: number
  /** Counts the waves, so that each can be given a character of its own. */
  wave: number
}
export const createFace = (): Face => ({ weight: 0, ahead: 0, tall: 0, share: 0, since: 0, past: 0, speed: 1, nx: 0, nz: 1, length: 1, wave: 0 })

/** A wave on its way. */
export interface Arriving {
  seconds: number
  /** Trough to crest in metres, and as a share of the largest waves. */
  tall: number
  share: number
}

/** Arrivals, amplitude, steepness, four slopes, metres past the break and its weight. */
const at: [number, number, number, number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
const face = createFace()
/** Of the surfed wave, with the tide as it is. */
const kind = { hollow: 0, height: 1 }

/** How near a wave is to breaking, 0 to 1, by its height in the water it runs over. */
export const STEEP = { from: 0.06, to: 0.26, least: 0.3 } as const
/** Share by which a surfed wave gets hollower for each metre that the sea falls. */
const SHARPER = 0.25

const pushed = { rise: 0, speed: 0 }

/** Plain data and lookups for one place. */
export class Sea {
  rip?: Rip
  river?: River
  /** Height of still water. The tide moves it, and every height that is asked for includes it. */
  level = 0
  /** Hollows on the shore that keep their water when the tide goes out. */
  pools?: readonly Pool[]
  /** Where ice breaks off and falls into it, which sends waves out. */
  falls?: readonly (readonly [number, number])[]
  /** The fall that `surge` last asked about. */
  private fallen: { at: number; now?: Fall } = { at: NaN }

  constructor(public field: SwellField) {}

  /** The fall of ice whose waves may still be running. */
  fallAt(time: number): Fall | undefined {
    if (!this.falls) return undefined
    if (this.fallen.at !== time) {
      const now = latest(this.falls, time)?.fall
      this.fallen = { at: time, ...(now && { now }) }
    }
    return this.fallen.now
  }

  /** Metres by which waves from falling ice lift the water at a place. */
  heave(x: number, z: number, time: number): number {
    const fall = this.fallAt(time)
    if (!fall) return 0
    surge(fall, x, z, time - fall.at, pushed)
    return pushed.rise
  }

  /** How hollow the surfed waves are with the sea where it is now. */
  get hollow(): number {
    const spot = this.field.peel?.spot
    return spot ? min(1, spot.hollow * max(0.5, 1 - SHARPER * this.level)) : 0
  }

  /** The finest field that reaches a place. */
  fieldAt(x: number, z: number): SwellField {
    const { far, width, height, cell, x: x0, z: z0 } = this.field
    if (!far) return this.field
    const u = (x - x0) / cell
    const v = (z - z0) / cell
    return u >= 0 && v >= 0 && u <= width - 1.001 && v <= height - 1.001 ? this.field : far
  }

  /** Fills `at` for a place. */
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
    const mix = (from: Float32Array, c: number, row: number, next: number) => {
      const north = from[c]! + (from[c + next]! - from[c]!) * f
      const south = from[c + row]! + (from[c + row + next]! - from[c + row]!) * f
      return north + (south - north) * g
    }
    for (let n = 0; n < 8; n++) {
      const from = n < 4 ? waves : slopes
      const c = a + (n & 3)
      const north = from[c]! + (from[c + 4]! - from[c]!) * f
      const south = from[c + width * 4]! + (from[c + width * 4 + 4]! - from[c + width * 4]!) * f
      at[n] = north + (south - north) * g
    }
    const stage = this.level ? field.tides?.[this.level < 0 ? 0 : 1] : undefined
    const share = stage ? min(1, this.level / stage.level) : 0
    if (stage) at[2] += (mix(stage.tall, a / 4, width, 1) - at[2]) * share
    // `at[3]` is the ground until here.
    at[3] = ramp(STEEP.from, STEEP.to, (at[2] * field.swells[0].amplitude) / max(STEEP.least, this.level - at[3]))
    at[8] = at[9] = 0
    if (field.peel) {
      for (let n = 0; n < 2; n++) {
        const c = a / 2 + n
        const mean = mix(field.peel.past, c, width * 2, 2)
        at[8 + n] = stage ? mean + (mix(stage.past!, c, width * 2, 2) - mean) * share : mean
      }
    }
    if (px !== u || pz !== v) {
      at[0] += ((px - u) * at[4] + (pz - v) * at[5]) * cell
      at[1] += ((px - u) * at[6] + (pz - v) * at[7]) * cell
    }
  }

  private train(n: 0 | 1, x: number, z: number, time: number, steep = at[3]): number {
    const { period, amplitude, phase } = this.field.swells[n]
    const { along, ridge, peel } = this.field
    const angle = (TAU / period) * (time - at[n]!) + phase
    const share = setShare(angle, x, z, along, peel)
    const plain = amplitude * at[2] * share * waveShape(angle, steep, ridge)
    const weight = surfShare(at[9])
    if (!weight) return plain
    if (n) return plain * (1 - weight * (1 - FACE.cross))
    this.measure(angle, share)
    const { ahead, tall, length, since: u } = face
    let shape = tall * (faceShape(ahead, length, tall) - ridge.sag / 2)
    const rough = ramp(2.5, 6, u) * exp(-Math.abs(ahead) / (ahead < 0 ? FACE.back * tall + 0.5 : 2 * length))
    if (rough > 0) shape += rough * FACE.lumps * tall * LUMPS.reduce((m, l) => m * sin(l.x * x + l.z * z - l.rate * time), 1)
    return plain + (shape - plain) * weight
  }

  /** Fills `face` from `at`, for the crest nearest to `angle`. */
  private measure(angle: number, share: number): void {
    const { swells: [swell], peel } = this.field
    const slow = max(1e-4, hypot(at[4], at[5]))
    const a = angle - TAU * Math.round(angle / TAU)
    const tall = max(0.05, 2 * swell.amplitude * at[2] * share)
    face.weight = surfShare(at[9])
    face.ahead = (-a * swell.period) / (TAU * slow)
    face.tall = tall
    face.share = share
    face.wave = Math.round(angle / TAU)
    face.past = at[8]!
    face.since = since(at[8], share, tall, peel!.spot)
    face.speed = 1 / slow
    face.nx = at[4] / slow
    face.nz = at[5] / slow
    kind.height = peel!.spot.height
    kind.hollow = this.hollow
    face.length = faceLength(face.since, tall, share, kind)
  }

  /** What a surfer needs to know about the wave at a place. Returns whether there is one to surf. */
  faceAt(x: number, z: number, time: number, out: Face): boolean {
    const { peel, along, swells: [swell] } = this.field
    out.weight = 0
    if (!peel || this.fieldAt(x, z) !== this.field) return false
    this.sample(x, z)
    if (at[9] <= 0.5) return false
    const angle = (TAU / swell.period) * (time - at[0]) + swell.phase
    this.measure(angle, setShare(angle, x, z, along, peel))
    Object.assign(out, face)
    return true
  }

  /** The wave after `n` others, counted from the next one to come to a place. Returns whether there are waves to surf. */
  waveAfter(x: number, z: number, time: number, n: number, out: Arriving): boolean {
    const { peel, along, swells: [swell] } = this.field
    if (!peel || this.fieldAt(x, z) !== this.field) return false
    this.sample(x, z)
    if (at[9] <= 0.5) return false
    const angle = (TAU / swell.period) * (time - at[0]) + swell.phase
    const crest = TAU * (Math.floor(angle / TAU) + 1 + n)
    out.seconds = ((crest - angle) * swell.period) / TAU
    out.share = setShare(crest, x, z, along, peel)
    out.tall = 2 * swell.amplitude * at[2] * out.share
    return true
  }

  /** Height of the water at a point. Over dry land it is how far the last wave can reach up. */
  height(x: number, z: number, time: number, ground: number): number {
    this.sample(x, z)
    let y = this.level + this.train(0, x, z, time) + this.train(1, x, z, time) + this.heave(x, z, time)
    const chop = chopScale(ground - this.level)
    const wash = this.field.wash * lobeScale(ground - this.level)
    if (wash > 0) for (const l of LOBES) y += wash * l.height * sin(l.x * x + l.z * z + l.rate * time)
    if (chop > 0) for (const w of this.field.chop) y += chop * w.amplitude * sin(w.k * (w.dx * x + w.dz * z) - w.omega * time + w.phase)
    return this.pools && ground > this.level - 1 ? standing(this.pools, x, z, ground, y, this.level) : y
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
      const u = offshore(this.rip, x, y, z, time, ground, this.level)
      out.x = this.rip.dx * u
      out.z = this.rip.dz * u
    }
    // From here on, heights are those over still water.
    y -= this.level
    ground -= this.level
    this.river?.add(x, y, z, ground, out)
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
    const fall = this.fallAt(time)
    if (fall) {
      surge(fall, x, z, time - fall.at, pushed)
      const away = hypot(x - fall.x, z - fall.z) || 1
      out.x += ((x - fall.x) / away) * pushed.speed
      out.z += ((z - fall.z) / away) * pushed.speed
    }
    for (const w of this.field.chop) {
      const u = chop * w.amplitude * w.omega * exp(w.k * min(0, y)) * sin(w.k * (w.dx * x + w.dz * z) - w.omega * time + w.phase)
      out.x += w.dx * u
      out.z += w.dz * u
    }
  }
  /** The white water of a breaking wave rushes forward with it, near the surface. */
  private surge(x: number, y: number, z: number, time: number, out: { x: number; z: number }): void {
    const field = this.fieldAt(x, z)
    const { width, height, cell, breaking, swells, along, ridge, tides } = field
    const i = Math.round((x - field.x) / cell)
    const j = Math.round((z - field.z) / cell)
    if (i < 1 || j < 1 || i > width - 2 || j > height - 2) return
    const a = j * width + i
    const around = (from: Float32Array) => (2 * from[a]! + from[a - 1]! + from[a + 1]! + from[a - width]! + from[a + width]!) / 6
    const stage = this.level ? tides?.[this.level < 0 ? 0 : 1] : undefined
    let broken = around(breaking)
    if (stage) broken += (around(stage.breaking) - broken) * min(1, this.level / stage.level)
    if (broken < 0.01) return
    const angle = (TAU / swells[0].period) * (time - at[0]) + swells[0].phase
    const share = setShare(angle, x, z, along, field.peel)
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
