import type { Frustum, Sphere, Vector3 } from 'three/webgpu'
import type { Head } from './reef'

/** Cells along the side of a chunk. */
const SIDE = 6
const ROW = 20
/** Share of the way in over which a thing grows to its full size. */
const GROWTH = 0.4
/** Seconds for a chunk that was made late to rise. */
const RISE = 1.5

/** How much of its size a thing of radius `r` has at a distance. It starts when it is only a speck, `sight` radii away. */
export function grown(r: number, distance: number, sight: number): number {
  const limit = r * sight
  return Math.min(1, Math.max(0, (limit - distance) / (limit * GROWTH)))
}

interface Chunk {
  /** Largest first: a matrix, then the radius and the colour. */
  rows: Float32Array
  kinds: Uint8Array
  forms: Uint8Array
  x: number
  z: number
  low: number
  high: number
  age: number
}

export type Put = (kind: number, form: number, rows: Float32Array, at: number, scale: number) => void

/** Everything on the bottom too far off to be drawn finely, kept as rows of numbers. */
export class Afar {
  private readonly chunks = new Map<string, Chunk>()
  private growing = false
  private readonly size: number

  constructor(
    cell: number,
    private readonly populate: (i: number, j: number) => Head[],
    private readonly colour: (hex: number) => { r: number; g: number; b: number },
  ) {
    this.size = cell * SIDE
  }

  clear(): void {
    this.chunks.clear()
  }

  /** Makes the nearest missing chunks within `reach`, for about `budget` ms. True if there is something new to draw. */
  build(eye: Vector3, reach: number, dt: number, budget: number, settled: boolean): boolean {
    const { chunks, size } = this
    const began = performance.now()
    const ci = Math.floor(eye.x / size)
    const cj = Math.floor(eye.z / size)
    let changed = this.growing
    this.growing = false
    for (const [key, c] of chunks) {
      if (c.age < 1) {
        c.age = Math.min(1, c.age + dt / RISE)
        this.growing = true
      }
      if (Math.hypot(c.x - eye.x, c.z - eye.z) > reach + size * 3) chunks.delete(key)
    }
    const span = Math.ceil(reach / size)
    for (let ring = 0; ring <= span; ring++) {
      for (let i = ci - ring; i <= ci + ring; i++) {
        const edge = Math.abs(i - ci) === ring
        for (let j = cj - ring; j <= cj + ring; j += edge || !ring ? 1 : 2 * ring) {
          const key = `${i},${j}`
          if (chunks.has(key)) continue
          const away = Math.hypot((i + 0.5) * size - eye.x, Math.max(0, eye.y - 4), (j + 0.5) * size - eye.z)
          if (away > reach + size * 0.71) continue
          if (performance.now() - began > budget) return changed
          const chunk = this.make(i, j)
          if (!settled) {
            chunk.age = 0
            this.growing = true
          }
          chunks.set(key, chunk)
          changed = true
        }
      }
    }
    return changed
  }

  private make(i: number, j: number): Chunk {
    const { size } = this
    const heads: Head[] = []
    for (let a = 0; a < SIDE; a++) for (let b = 0; b < SIDE; b++) heads.push(...this.populate(i * SIDE + a, j * SIDE + b))
    heads.sort((a, b) => b.r - a.r)
    const rows = new Float32Array(heads.length * ROW)
    let low = Infinity
    let high = -Infinity
    heads.forEach((h, n) => {
      const c = Math.cos(h.angle)
      const s = Math.sin(h.angle)
      const deep = h.r * h.aspect
      const { r, g, b } = this.colour(h.colour)
      rows.set([c * h.r, 0, -s * h.r, 0, 0, h.h, 0, 0, s * deep, 0, c * deep, 0, h.x, h.y, h.z, 1, h.r, r, g, b], n * ROW)
      low = Math.min(low, h.y)
      high = Math.max(high, h.y)
    })
    return {
      rows, kinds: Uint8Array.from(heads, (h) => h.kind), forms: Uint8Array.from(heads, (h) => h.form ?? 0),
      x: (i + 0.5) * size, z: (j + 0.5) * size, low, high, age: 1,
    }
  }

  /** Hands over all between `from` and `to` metres away that is large enough to see. */
  draw(eye: Vector3, from: number, to: number, sight: (kind: number) => number, most: number, frustum: Frustum, sphere: Sphere, put: Put): void {
    const half = this.size / 2
    for (const { rows, kinds, forms, x, z, low, high, age } of this.chunks.values()) {
      if (!kinds.length || !age) continue
      const near = Math.hypot(Math.max(0, Math.abs(eye.x - x) - half), Math.max(0, eye.y - high, low - eye.y), Math.max(0, Math.abs(eye.z - z) - half))
      if (near > to || rows[16]! * most <= near) continue
      sphere.center.set(x, (low + high) / 2, z)
      sphere.radius = Math.hypot(half, half, (high - low) / 2) + 2
      if (!frustum.intersectsSphere(sphere)) continue
      for (let n = 0, at = 0; n < kinds.length; n++, at += ROW) {
        const r = rows[at + 16]!
        if (r * most <= near) break
        const d = Math.hypot(rows[at + 12]! - eye.x, rows[at + 13]! - eye.y, rows[at + 14]! - eye.z)
        if (d < from || d > to) continue
        const scale = grown(r, d, sight(kinds[n]!)) * age
        if (scale > 0) put(kinds[n]!, forms[n]!, rows, at, scale)
      }
    }
  }
}
