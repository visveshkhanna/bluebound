import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three/webgpu'
import { standing, station, STOREY, type Building, type TownInfo } from '../../site/town'
import { randomAt } from '../reef/reef'

/** What a face is made of, for the shader. */
export const WALL = 0
export const TILES = 1
export const SHINGLES = 2
export const GRAVEL = 3
export const PLAIN = 4
export const GLASS = 5

/** Metres a pitched roof stands out over the walls, and how much it rises with each metre. */
const EAVES = 0.55
const PITCH = 0.36
const PARAPET = 0.5

type Rgb = readonly [number, number, number]
type Point = readonly [number, number, number]

const STUCCO: readonly Rgb[] = [
  [0.78, 0.77, 0.66], [0.66, 0.63, 0.48], [0.82, 0.84, 0.79], [0.58, 0.52, 0.37], [0.74, 0.69, 0.5], [0.5, 0.55, 0.53], [0.66, 0.51, 0.35], [0.4, 0.46, 0.4], [0.84, 0.83, 0.72], [0.8, 0.82, 0.78], [0.36, 0.33, 0.27],
]
const CLAY: readonly Rgb[] = [[0.36, 0.135, 0.07], [0.4, 0.17, 0.09], [0.31, 0.13, 0.085]]
const SLATE: readonly Rgb[] = [[0.12, 0.115, 0.11], [0.17, 0.14, 0.115], [0.2, 0.19, 0.175], [0.1, 0.11, 0.125]]
const WHITE: Rgb = [0.72, 0.72, 0.7]
const ROOF: Rgb = [0.44, 0.42, 0.39]

/** Faces of many buildings in one mesh. */
export class Block {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly tint: number[] = []
  /** Metres along and up a face, its length, and a number from 0 to 1 that sets a building apart. */
  private readonly face: number[] = []
  /** Material, height of the walls, height of the ground, and use, with heights counted from the ground floor. */
  private readonly look: number[] = []
  private readonly index: number[] = []

  private vertex(p: Point, n: Point, tint: Rgb, face: readonly number[], look: readonly number[]): number {
    this.position.push(...p)
    this.normal.push(...n)
    this.tint.push(...tint)
    this.face.push(...face)
    this.look.push(...look)
    return this.position.length / 3 - 1
  }

  /** A flat face from its corners, with u and v of each. */
  polygon(points: readonly Point[], uvs: readonly (readonly [number, number])[], tint: Rgb, kind: number, seed = 0, long = 1, look: readonly number[] = [0, 0, 0], grounds?: readonly number[]): void {
    const [a, b, c] = [points[0]!, points[1]!, points[2]!]
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const size = Math.hypot(n[0]!, n[1]!, n[2]!) || 1
    const normal: Point = [n[0]! / size, n[1]! / size, n[2]! / size]
    const at = points.map((p, i) => this.vertex(p, normal, tint, [...uvs[i]!, long, seed], [kind, look[0]!, grounds?.[i] ?? look[1]!, look[2]!]))
    for (let i = 2; i < at.length; i++) this.index.push(at[0]!, at[i - 1]!, at[i]!)
  }

  /** A box standing on `y`, turned about the vertical. Its bottom is left out unless it hangs in the air. */
  box(x: number, y: number, z: number, wide: number, tall: number, deep: number, turn: number, tint: Rgb, kind = PLAIN, seed = 0, hangs = false): void {
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const at = (i: number, j: number, k: number): Point => [x + (i * wide * c - k * deep * s) / 2, y + j * tall, z + (i * wide * s + k * deep * c) / 2]
    const round = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const
    round.forEach(([i, k], n) => {
      const [l, m] = round[(n + 1) % 4]!
      const long = n % 2 ? deep : wide
      this.polygon([at(i, 0, k), at(l, 0, m), at(l, 1, m), at(i, 1, k)], [[0, 0], [long, 0], [long, tall], [0, tall]], tint, kind, seed, long, [tall, -9, 0])
    })
    this.polygon([at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1)], [[0, 0], [wide, 0], [wide, deep], [0, deep]], tint, PLAIN)
    if (hangs) this.polygon([at(-1, 0, -1), at(1, 0, -1), at(1, 0, 1), at(-1, 0, 1)], [[0, 0], [wide, 0], [wide, deep], [0, deep]], tint, PLAIN)
  }

  get empty(): boolean {
    return !this.index.length
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3))
    g.setAttribute('tint', new BufferAttribute(new Float32Array(this.tint), 3))
    g.setAttribute('face', new BufferAttribute(new Float32Array(this.face), 4))
    g.setAttribute('look', new BufferAttribute(new Float32Array(this.look), 4))
    g.setIndex(this.index)
    return g
  }
}

/** Adds one building. It stands on the land as it finds it, with its lowest floor near the upper side of a slope. */
export function raise(block: Block, building: Building, groundAt: (x: number, z: number) => number): void {
  const { storeys, use, turn, outline, roofs } = building
  const rand = randomAt(Math.round(outline[0]![0] * 10), Math.round(outline[0]![1] * 10))
  rand()
  const seed = rand()
  const pick = <T>(from: readonly T[]) => from[Math.floor(rand() * from.length)]!
  const tint = pick(STUCCO).map((v) => v * (0.9 + 0.2 * rand())) as unknown as Rgb
  // Shapes that run clockwise on the map have their faces outwards.
  const ring = ShapeUtils.area(outline.map(([x, z]) => new Vector2(x, z))) > 0 ? outline.slice().reverse() : outline
  const ground = ring.map(([x, z]) => groundAt(x, z))
  const { floor, tall, eaves } = standing(building, groundAt)
  const top = roofs.length ? 0 : PARAPET
  ring.forEach(([x, z], i) => {
    const j = (i + 1) % ring.length
    const [X, Z] = ring[j]!
    const long = Math.hypot(X - x, Z - z)
    const [g, G] = [ground[i]! - floor, ground[j]! - floor]
    block.polygon(
      [[x, ground[i]! - 0.7, z], [X, ground[j]! - 0.7, Z], [X, eaves + top, Z], [x, eaves + top, z]],
      [[0, g - 0.7], [long, G - 0.7], [long, tall + top], [0, tall + top]],
      tint, WALL, seed, long, [tall, 0, use], [g, G, G, g],
    )
    if (top && long > 2) {
      // A coping along the parapet.
      const [nx, nz] = [(-(Z - z) / long) * 0.12, ((X - x) / long) * 0.12]
      block.polygon([[x - nx, eaves + top, z - nz], [X - nx, eaves + top, Z - nz], [X + nx, eaves + top, Z + nz], [x + nx, eaves + top, z + nz]], [[0, 0], [long, 0], [long, 1], [0, 1]], WHITE, PLAIN)
    }
    if (storeys > 1 && long > 6.5 && (use === 2 ? rand() < 0.75 : rand() < 0.16)) {
      const [cx, cz] = [(x + X) / 2, (z + Z) / 2]
      const [nx, nz] = [(-(Z - z) / long) * 0.7, ((X - x) / long) * 0.7]
      const way = Math.atan2(Z - z, X - x)
      for (let k = 1; k < storeys; k++) block.box(cx + nx, floor + k * STOREY - 0.2, cz + nz, long * 0.82, 1.1, 1.4, way, tint, PLAIN, 0, true)
    }
  })
  const flat = ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), [])
  for (const [a, b, c] of flat as [number, number, number][]) {
    const corner = (i: number): Point => [ring[i]![0], eaves + 0.02, ring[i]![1]]
    block.polygon([corner(a), corner(b), corner(c)], [ring[a]!, ring[b]!, ring[c]!], ROOF, GRAVEL, seed)
  }
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const clay = rand() < 0.42
  const cover = pick(clay ? CLAY : SLATE)
  const gabled = rand() < 0.4
  roofs.forEach(([west, north, east, south], n) => {
    const [wide, deep] = [east - west, south - north]
    const across = wide < deep
    const [long, short] = across ? [deep, wide] : [wide, deep]
    const [mx, mz] = [(west + east) / 2, (north + south) / 2]
    /** From along and across the ridge, in metres from its middle, to the world. */
    const at = (a: number, b: number, y: number): Point => {
      const [X, Z] = across ? [mx - b, mz + a] : [mx + a, mz + b]
      return [X * c - Z * s, y, X * s + Z * c]
    }
    const half = short / 2 + EAVES
    const end = long / 2 + EAVES
    const foot = eaves + 0.12 - EAVES * PITCH + n * 0.03
    const ridge = foot + half * PITCH
    const gable = gabled && n > 0
    const inner = gable ? end : Math.max(0, long / 2 - short / 2)
    const slope = half * Math.hypot(1, PITCH)
    const kind = clay ? TILES : SHINGLES
    for (const side of [1, -1]) {
      const [a, b] = [-end * side, end * side]
      block.polygon([at(a, half * side, foot), at(b, half * side, foot), at(inner * side, 0, ridge), at(-inner * side, 0, ridge)], [[0, 0], [2 * end, 0], [end + inner, slope], [end - inner, slope]], cover, kind, seed)
      block.polygon([at(a, half * side, foot - 0.2), at(b, half * side, foot - 0.2), at(b, half * side, foot), at(a, half * side, foot)], [[0, 0], [1, 0], [1, 1], [0, 1]], WHITE, PLAIN)
      if (gable) {
        const wall = long / 2
        block.polygon([at(wall * side, short / 2 * side, eaves), at(wall * side, -short / 2 * side, eaves), at(wall * side, 0, ridge - 0.05)], [[0, 0], [short, 0], [short / 2, 1]], tint, PLAIN)
      } else {
        block.polygon([at(b, half * side, foot), at(b, -half * side, foot), at(inner * side, 0, ridge)], [[0, 0], [2 * half, 0], [half, slope]], cover, kind, seed)
        block.polygon([at(b, half * side, foot - 0.2), at(b, -half * side, foot - 0.2), at(b, -half * side, foot), at(b, half * side, foot)], [[0, 0], [1, 0], [1, 1], [0, 1]], WHITE, PLAIN)
      }
    }
    if (n === 0 && !use && rand() < 0.35) {
      const [x, , z] = at(long * (rand() * 0.5 - 0.25), short * 0.18, 0)
      block.box(x, eaves, z, 1, half * PITCH + 0.9, 0.7, turn, tint)
    }
  })
  if (!roofs.length) {
    for (let k = 0; k < (use ? 3 : 1); k++) {
      const t = flat[Math.floor(rand() * flat.length)]
      if (!t) continue
      const x = t.reduce((sum, i) => sum + ring[i]![0], 0) / 3
      const z = t.reduce((sum, i) => sum + ring[i]![1], 0) / 3
      block.box(x, eaves, z, 1.2 + rand() * 1.6, 0.7 + rand() * 0.7, 1 + rand(), turn, [0.4, 0.4, 0.39])
    }
  }
}

/** A lifeguard station: a low base with a glazed lookout on it, under a wide flat roof. */
export function watch(block: Block, place: NonNullable<TownInfo['watch']>[number], groundAt: (x: number, z: number) => number): void {
  const { x, z, turn } = place
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const at = (a: number, b: number) => [x + a * c - b * s, z + a * s + b * c] as const
  const levels = station(place).map(([X, Z]) => groundAt(X, Z))
  const low = Math.min(...levels) - 0.6
  const deck = Math.max(...levels) + 2.9
  const put = (a: number, y: number, b: number, w: number, h: number, d: number, tint: Rgb, kind = PLAIN, hangs = false) => block.box(at(a, b)[0], y, at(a, b)[1], w, h, d, turn, tint, kind, 0.31, hangs)
  const sand: Rgb = [0.6, 0.53, 0.43]
  const steel: Rgb = [0.5, 0.53, 0.55]
  put(0, low, 0, 5, deck - low, 4.4, sand)
  put(0, deck, 0, 6.2, 0.18, 5.6, WHITE, PLAIN, true)
  put(0, deck + 0.18, 0.4, 3.9, 0.95, 3.5, WHITE)
  put(0, deck + 1.13, 0.4, 3.8, 1.25, 3.4, WHITE, GLASS)
  put(0, deck + 2.38, 0.3, 5.2, 0.2, 4.8, WHITE, PLAIN, true)
  put(1.2, deck + 2.58, 0.8, 0.06, 2.4, 0.06, steel)
  for (const h of [0.55, 1]) {
    for (const b of [-2.72, 2.72]) put(0, deck + 0.14 + h, b, 6.1, 0.05, 0.05, steel, PLAIN, true)
    for (const a of [-3.02, 3.02]) put(a, deck + 0.14 + h, 0, 0.05, 0.05, 5.5, steel, PLAIN, true)
  }
  for (let k = 0; k <= 4; k++) {
    for (const b of [-2.72, 2.72]) put(-3.02 + k * 1.51, deck + 0.18, b, 0.05, 1, 0.05, steel)
    if (k) for (const a of [-3.02, 3.02]) put(a, deck + 0.18, -2.72 + k * 1.36, 0.05, 1, 0.05, steel)
  }
}
