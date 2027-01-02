import type { Grid } from './site'

/** Numbers kept for each boulder: x, z, height of the ground it lies on, radius, and how far it stands above that. */
export const STONE = 5
/** Kinds of boulder. */
export const SHAPES = 6
/** How sharply the worn faces of a boulder meet. */
const EDGE = 9
/** Samples along the side of a map of tops, which reaches this many radii out. */
const ACROSS = 41
const WIDE = 1.3

interface Face {
  x: number
  y: number
  z: number
  /** Distance of the face from the middle. */
  d: number
}

/** Granite splits along flat joints, and weather then rounds the edges: a few flat faces, smoothly joined. */
const faces: readonly (readonly Face[])[] = Array.from({ length: SHAPES }, (_, shape) => {
  let seed = 977 + shape * 7919
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const list: Face[] = [{ x: 0.12 * (random() - 0.5), y: 1, z: 0.12 * (random() - 0.5), d: 0.9 }, { x: 0, y: -1, z: 0, d: 0.9 }]
  const count = 9 + Math.floor(random() * 4)
  for (let i = 0; i < count; i++) {
    const a = (i / count) * 2 * Math.PI + random() * 0.6
    const y = random() * 1.3 - 0.5
    const r = Math.sqrt(1 - Math.min(0.9, y * y))
    list.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, d: 0.72 + random() * 0.28 })
  }
  return list
})

/** Below 1 inside a boulder of this shape, 1 on its face. Grows evenly with the distance from its middle. */
export function within(shape: number, x: number, y: number, z: number): number {
  let sum = 0
  for (const f of faces[shape]!) {
    const along = (x * f.x + y * f.y + z * f.z) / f.d
    if (along > 0) sum += along ** EDGE
  }
  return sum ** (1 / EDGE)
}

/** Heights of the top of each shape over its middle. 0 where there is none. */
const tops = Array.from({ length: SHAPES }, (_, shape) => {
  const map = new Float32Array(ACROSS * ACROSS)
  for (let j = 0; j < ACROSS; j++) {
    for (let i = 0; i < ACROSS; i++) {
      const x = ((i / (ACROSS - 1)) * 2 - 1) * WIDE
      const z = ((j / (ACROSS - 1)) * 2 - 1) * WIDE
      if (within(shape, x, 0, z) >= 1) continue
      let low = 0
      let high = 1.6
      for (let k = 0; k < 14; k++) {
        const y = (low + high) / 2
        if (within(shape, x, y, z) < 1) low = y
        else high = y
      }
      map[j * ACROSS + i] = low
    }
  }
  return map
})
const peak = tops.map((map) => map.reduce((a, b) => Math.max(a, b), 0))

/** How one boulder lies. */
export interface Lie {
  x: number
  z: number
  /** Height of its middle. */
  y: number
  /** What its shape is stretched by, sideways and upward. */
  r: number
  h: number
  shape: number
  /** Radians it is turned by about the upright. */
  turn: number
}

/** The boulder in this row of the list. What the survey does not tell follows from its place in it. */
export function lieOf(stones: Float32Array, n: number, out: Lie): Lie {
  const a = n * STONE
  const r = stones[a + 3]!
  const tall = stones[a + 4]!
  out.shape = (n * 5 + (n >> 3)) % SHAPES
  out.x = stones[a]!
  out.z = stones[a + 1]!
  out.r = r * 1.06
  out.h = Math.max(0.58 * tall, 0.74 * r)
  out.y = stones[a + 2]! + tall - out.h * peak[out.shape]!
  out.turn = (n * 2.399) % (2 * Math.PI)
  return out
}

/** Height of the top of a boulder at a place, or nothing beside it. */
export function topAt({ x, z, y, r, h, shape, turn }: Lie, px: number, pz: number): number {
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  const dx = (px - x) / r
  const dz = (pz - z) / r
  // Against the turn that the picture gives it.
  const u = ((dx * c - dz * s) / WIDE + 1) * 0.5 * (ACROSS - 1)
  const v = ((dx * s + dz * c) / WIDE + 1) * 0.5 * (ACROSS - 1)
  if (u < 0 || v < 0 || u >= ACROSS - 1 || v >= ACROSS - 1) return -Infinity
  const top = tops[shape]![Math.round(v) * ACROSS + Math.round(u)]!
  return top ? y + top * h : -Infinity
}

/** Raises the ground to the tops of the boulders, so that people stand on them and swim round them. */
export function lay(stones: Float32Array, grid: Grid, heights: Float32Array): void {
  const lie = {} as Lie
  for (let n = 0; n < stones.length / STONE; n++) {
    lieOf(stones, n, lie)
    const u = (lie.x - grid.x) / grid.cell
    const v = (lie.z - grid.z) / grid.cell
    const reach = (lie.r * WIDE) / grid.cell
    // The outermost row stays as it is, where the wider ground takes over.
    for (let j = Math.max(1, Math.ceil(v - reach)); j <= Math.min(grid.height - 2, v + reach); j++) {
      for (let i = Math.max(1, Math.ceil(u - reach)); i <= Math.min(grid.width - 2, u + reach); i++) {
        const top = topAt(lie, grid.x + i * grid.cell, grid.z + j * grid.cell)
        const a = j * grid.width + i
        if (top > heights[a]!) heights[a] = top
      }
    }
  }
}
