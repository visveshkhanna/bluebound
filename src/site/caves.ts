import type { Grid, HeightGrid } from './site'

/** A tunnel worn into a cliff. */
export interface CaveInfo {
  /** From open water inwards: x, z, half the width, height of the floor and of the roof. */
  line: [number, number, number, number, number][]
  /** Shape of the arch: 1.3 is a pointed cleft, 2 an ellipse, and more is squarer. */
  arch?: number
  /** Lies under ground that people walk on or water they swim in, and is a place of its own there. All caves of a place do, or none. */
  deep?: true
  /** Cubic metres of water a second that come out of it. */
  flow?: number
  /** Metres in from open water at which a sign asks for training, a line and lights. */
  sign?: number
  /** Closed at its inner end by a grate. */
  grate?: true
}

interface Station {
  x: number
  z: number
  half: number
  floor: number
  roof: number
  arch: number
  flow: number
  /** Metres from the mouth of the line. */
  along: number
}

/** A place as seen from the nearest cave. */
export interface Section extends Station {
  /** 0 on the middle line, 1 at the wall. */
  q: number
  distance: number
  /** Unit direction inwards. */
  dx: number
  dz: number
}

const { min, max, hypot, sin, exp, floor } = Math
const CELL = 0.5
/** What a swimmer meets lies this far inside the rock that is drawn, so nobody's arms or eyes reach into it. */
export const PADDING = 0.45
/** Metres of rock round a cave that count as part of it. */
const RIM = 2
/** Rock thinner than this over the floor is a boulder to climb, not a roof. */
const THIN = 1.2
/** Heights of the land between which a channel in the seabed turns into a gap between walls. */
const FOOT = [-0.5, 0.5] as const

/** Caves in a land that is otherwise one height per place: the rock that is taken out of it, and the roof over the gap. */
export class Caves {
  readonly box: Grid
  /** Height of the untouched land. */
  readonly top: Float32Array
  /** Underside of the rock as drawn. Falls away steeply outside the walls. */
  readonly vault: Float32Array
  /** Floor of the gap, or far above where there is none. */
  readonly base: Float32Array
  /** Below this, and near a cave, things are in it. */
  readonly lid: Float32Array
  /** How much daylight gets in, 0 to 1. */
  readonly open: Float32Array
  readonly lines: Station[][]
  /** Where each line first has rock over it. */
  readonly mouths: number[]
  readonly deep: boolean
  /** How far along each line its sign stands. */
  readonly signs: (number | undefined)[]

  constructor(
    caves: readonly CaveInfo[],
    readonly land: HeightGrid,
  ) {
    const { grid } = land
    this.lines = caves.map(smooth)
    this.deep = caves.some((c) => c.deep)
    this.mouths = this.lines.map((line) => line.find((p) => land.heightAt(p.x, p.z) > p.roof)?.along ?? 0)
    this.signs = caves.map(({ sign }, i) => sign === undefined ? undefined : this.mouths[i]! + sign)
    const every = this.lines.flat()
    const room = max(...every.map((p) => p.half)) * 1.3 + 9
    const west = floor(min(...every.map((p) => p.x)) - room - grid.x) + grid.x
    const north = floor(min(...every.map((p) => p.z)) - room - grid.z) + grid.z
    const width = Math.ceil((max(...every.map((p) => p.x)) + room - west) / CELL)
    const height = Math.ceil((max(...every.map((p) => p.z)) + room - north) / CELL)
    this.box = { width, height, cell: CELL, x: west, z: north, base: 0 }
    const blank = (v: number) => new Float32Array(width * height).fill(v)
    this.top = blank(0)
    this.vault = blank(-100)
    this.base = blank(1000)
    this.lid = blank(-100)
    this.open = blank(1)
    for (let j = 0, a = 0; j < height; j++) {
      for (let i = 0; i < width; i++, a++) {
        const x = west + i * CELL
        const z = north + j * CELL
        this.top[a] = land.heightAt(x, z)
        const s = this.section(x, z)
        if (!s) continue
        this.vault[a] = arch(s)
        this.base[a] = this.bed(s, this.top[a]!)
        this.lid[a] = s.roof + 1.5
        this.open[a] = max(0.05, exp(-max(0, s.along - this.mouths[s.cave]!) / (1.9 * s.half)))
      }
    }
  }

  /** Ground at a place in or by a cave. Out at sea a channel leads in, whose sides come up to what the survey found. */
  bed(s: Section, land: number): number {
    const wall = smoothstep(...FOOT, land)
    const dug = wall + (1 - wall) * (1 - smoothstep(0.45, 1, s.q))
    return min(land, land + (bottom(s) - land) * dug)
  }

  /** The cave at a place or within reach of it, if any. */
  section(x: number, z: number, rim = RIM): (Section & { cave: number }) | undefined {
    let best: (Section & { cave: number }) | undefined
    for (const [cave, line] of this.lines.entries()) {
      const first = line[0]!
      if (hypot(x - first.x, z - first.z) > line.at(-1)!.along + 12) continue
      const s = nearest(line, x, z)
      if (s.distance < s.half + rim && (!best || s.q < best.q)) best = { ...s, cave }
    }
    return best
  }

  /** The middle of a cave, `along` metres from the start of its line. */
  spot(cave: number, along: number): Pick<Station, 'x' | 'z' | 'half' | 'floor' | 'roof'> {
    const line = this.lines[cave]!
    const j = max(1, line.findIndex((p) => p.along >= along))
    const i = along >= line.at(-1)!.along ? line.length - 1 : j
    const a = line[i - 1]!, b = line[i]!
    const t = min(1, max(0, (along - a.along) / max(1e-6, b.along - a.along)))
    const mix = (key: 'x' | 'z' | 'half' | 'floor' | 'roof') => a[key] + (b[key] - a[key]) * t
    return { x: mix('x'), z: mix('z'), half: mix('half'), floor: mix('floor'), roof: mix('roof') }
  }

  /** The ground as the swell feels it. With more room than there is, each wave runs in whole and not in shreds. */
  openFloor(x: number, z: number, ground: number): number {
    const s = this.covers(x, z) ? this.section(x, z, 9) : undefined
    return s && s.along > this.mouths[s.cave]! - 3 ? min(ground, bottom(s)) : ground
  }

  /** The land with the caves cut out of it, down to their floors. */
  cut(): Float32Array {
    const { land } = this
    const { grid } = land
    const heights = land.heights.slice()
    const { box } = this
    const i0 = Math.round((box.x - grid.x) / grid.cell)
    const j0 = Math.round((box.z - grid.z) / grid.cell)
    for (let j = j0; j < j0 + (box.height * CELL) / grid.cell; j++) {
      for (let i = i0; i < i0 + (box.width * CELL) / grid.cell; i++) {
        const s = this.section(grid.x + i * grid.cell, grid.z + j * grid.cell)
        if (!s) continue
        const a = j * grid.width + i
        // Further in, the gap goes on behind the walls, so that the water by them does not notice the cliff: the roof
        // comes down there. At the mouth it stays within them, or one could get behind the face of the cliff.
        if (s.along > this.mouths[s.cave]! + 3 || s.distance < s.half - 0.6 * smoothstep(...FOOT, heights[a]!)) heights[a] = this.bed(s, heights[a]!)
      }
    }
    return heights
  }

  private at(field: Float32Array, x: number, z: number): number {
    const { box } = this
    const u = (x - box.x) / CELL
    const v = (z - box.z) / CELL
    const i = floor(u)
    const j = floor(v)
    const a = j * box.width + i
    const north = field[a]! + (field[a + 1]! - field[a]!) * (u - i)
    const south = field[a + box.width]! + (field[a + box.width + 1]! - field[a + box.width]!) * (u - i)
    return north + (south - north) * (v - j)
  }

  private covers(x: number, z: number): boolean {
    const { box } = this
    return x >= box.x && z >= box.z && x < box.x + (box.width - 1) * CELL && z < box.z + (box.height - 1) * CELL
  }

  /** Underside of the rock that a swimmer can touch, or infinite under the open sky. `ground` is the floor there. */
  roofAt(x: number, z: number, ground: number): number {
    if (!this.covers(x, z)) return Infinity
    const top = this.at(this.top, x, z)
    if (top - ground < THIN) return Infinity
    const s = this.section(x, z)
    if (!s || top <= arch(s)) return Infinity
    return arch({ ...s, q: s.distance / (s.half - PADDING), roof: s.roof - PADDING })
  }

  /** Height of the ground as drawn, or nothing away from the caves. */
  floorAt(x: number, z: number): number | undefined {
    return this.covers(x, z) ? min(this.at(this.top, x, z), this.at(this.base, x, z)) : undefined
  }

  /** Whether a place is in or over the gap of a cave. */
  holdsColumn(x: number, z: number): boolean {
    return this.covers(x, z) && this.at(this.lid, x, z) > -99
  }

  /** Whether a point is in a cave, and not over one. */
  holds(x: number, y: number, z: number): boolean {
    return this.covers(x, z) && y < this.at(this.lid, x, z)
  }

  /** Share of daylight at a point. */
  openAt(x: number, y: number, z: number): number {
    return this.covers(x, z) && y < this.at(this.lid, x, z) ? this.at(this.open, x, z) : 1
  }
}

function smoothstep(from: number, to: number, x: number): number {
  const t = min(1, max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** Height of the arch above a place. Past the walls it goes on down, so that it always leads back to the middle. */
export function arch({ q, half, floor, roof, arch: n }: Pick<Section, 'q' | 'half' | 'floor' | 'roof' | 'arch'>): number {
  return q < 1 ? floor + (roof - floor) * (1 - q ** n) ** (1 / n) : floor - (q - 1) * half * 2
}

/** The floor is a shallow bowl. */
export function bottom({ q, floor }: Pick<Section, 'q' | 'floor'>): number {
  return floor + 0.7 * min(1, q) ** 4
}

/** Nearest point of a line, with the wall pushed in and out as rock is. */
export function nearest(line: readonly Station[], x: number, z: number): Section {
  let found: Section | undefined
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const dx = b.x - a.x
    const dz = b.z - a.z
    const t = min(1, max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)))
    const distance = hypot(x - a.x - t * dx, z - a.z - t * dz)
    if (found && distance >= found.distance) continue
    const mix = (key: keyof Station) => a[key] + (b[key] - a[key]) * t
    found = { x: mix('x'), z: mix('z'), half: mix('half'), floor: mix('floor'), roof: mix('roof'), arch: a.arch, along: mix('along'), distance, q: 0, flow: a.flow, dx, dz }
  }
  const s = found!
  const long = hypot(s.dx, s.dz)
  s.dx /= long
  s.dz /= long
  s.half *= 1 + 0.13 * sin(x * 0.61 + z * 0.37) + 0.07 * sin(x * 1.33 - z * 1.07)
  s.roof += (s.roof - s.floor) * (0.07 * sin(x * 0.47 - z * 0.71) + 0.06 * sin(x * 1.21 + z * 0.33) + 0.03 * sin(x * 2.3 - z * 0.9))
  s.q = s.distance / s.half
  return s
}

/** Rounds the corners off a line by passing a curve through its points. */
function smooth({ line, arch = 2.4, flow = 0 }: CaveInfo): Station[] {
  const out: Station[] = []
  const STEPS = 6
  for (let i = 0; i < line.length - 1; i++) {
    const [p, q, r, s] = [line[max(0, i - 1)]!, line[i]!, line[i + 1]!, line[min(line.length - 1, i + 2)]!]
    for (let k = 0; k < STEPS + Number(i === line.length - 2); k++) {
      const t = k / STEPS
      const at = (n: number) =>
        q[n]! + 0.5 * t * (r[n]! - p[n]! + t * (2 * p[n]! - 5 * q[n]! + 4 * r[n]! - s[n]! + t * (3 * (q[n]! - r[n]!) + s[n]! - p[n]!)))
      const last = out.at(-1)
      const [x, z] = [at(0), at(1)]
      out.push({ x, z, half: at(2), floor: at(3), roof: at(4), arch, flow, along: last ? last.along + hypot(x - last.x, z - last.z) : 0 })
    }
  }
  return out
}
