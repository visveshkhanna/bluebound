import { Sphere, Vector3, type Frustum, type Mesh } from 'three/webgpu'
import { uniform } from 'three/tsl'
import type { Head } from './reef'
import { GROWTH, RISE, type Standing, type View } from './standing'

/** Cells along the side of a chunk. */
const SIDE = 6
const ROW = 20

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
  standing: { in: Standing; mesh: Mesh }[]
}

export type Put = (kind: number, form: number, rows: Float32Array, at: number, scale: number) => void

/** Everything on the bottom too far off to be drawn finely, kept as rows of numbers. */
export class Afar {
  private readonly chunks = new Map<string, Chunk>()
  private growing = false
  /** A chunk in the making, which takes longer than one frame can spare. */
  private begun: { key: string; heads: Head[]; cells: number } | undefined
  readonly view: View = { eye: uniform(new Vector3()), from: uniform(0), to: uniform(0), time: uniform(0) }
  private readonly size: number

  constructor(
    cell: number,
    private readonly populate: (i: number, j: number) => Head[],
    private readonly colour: (hex: number) => { r: number; g: number; b: number },
    /** What is far more numerous than the rest is drawn by the graphics card alone. */
    private readonly standing: (kind: number) => Standing | undefined = () => undefined,
  ) {
    this.size = cell * SIDE
  }

  clear(): void {
    for (const key of this.chunks.keys()) this.drop(key)
    this.begun = undefined
  }

  private drop(key: string): void {
    for (const s of this.chunks.get(key)!.standing) s.in.drop(s.mesh)
    this.chunks.delete(key)
  }

  /** Makes the nearest missing chunks within `reach`, for about `budget` ms. True if there is something new to draw. */
  build(eye: Vector3, reach: number, dt: number, budget: number, settled: boolean): boolean {
    const { chunks, size } = this
    const began = performance.now()
    const ci = Math.floor(eye.x / size)
    const cj = Math.floor(eye.z / size)
    let changed = this.growing
    this.growing = false
    this.view.time.value += dt
    for (const [key, c] of chunks) {
      if (c.age < 1) {
        c.age = Math.min(1, c.age + dt / RISE)
        this.growing = true
      }
      if (Math.hypot(c.x - eye.x, c.z - eye.z) > reach + size * 3) this.drop(key)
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
          if (this.begun?.key !== key) this.begun = { key, heads: [], cells: 0 }
          const { begun } = this
          for (; begun.cells < SIDE * SIDE; begun.cells++) {
            if (performance.now() - began > budget) return changed
            begun.heads.push(...this.populate(i * SIDE + Math.floor(begun.cells / SIDE), j * SIDE + (begun.cells % SIDE)))
          }
          this.begun = undefined
          const chunk = this.make(i, j, begun.heads, settled ? 1 : 0)
          if (!settled) this.growing = true
          chunks.set(key, chunk)
          changed = true
        }
      }
    }
    return changed
  }

  private make(i: number, j: number, all: Head[], age: number): Chunk {
    const { size } = this
    all.sort((a, b) => b.r - a.r)
    const heads: Head[] = []
    const apart = new Map<Standing, Head[]>()
    let low = Infinity
    let high = -Infinity
    for (const h of all) {
      low = Math.min(low, h.y)
      high = Math.max(high, h.y)
      const standing = this.standing(h.kind)
      const list = standing ? apart.get(standing) : heads
      if (list) list.push(h)
      else apart.set(standing!, [h])
    }
    const x = (i + 0.5) * size
    const z = (j + 0.5) * size
    const around = this.around(x, z, low, high, new Sphere())
    const born = this.view.time.value - age * RISE
    const rows = new Float32Array(heads.length * ROW)
    heads.forEach((h, n) => {
      const c = Math.cos(h.angle)
      const s = Math.sin(h.angle)
      const deep = h.r * h.aspect
      const { r, g, b } = this.colour(h.colour)
      rows.set([c * h.r, 0, -s * h.r, 0, 0, h.h, 0, 0, s * deep, 0, c * deep, 0, h.x, h.y, h.z, 1, h.r, r, g, b], n * ROW)
    })
    return {
      rows, kinds: Uint8Array.from(heads, (h) => h.kind), forms: Uint8Array.from(heads, (h) => h.form ?? 0),
      x, z, low, high, age,
      standing: [...apart].map(([standing, list]) => ({ in: standing, mesh: standing.make(list, born, this.colour, around) })),
    }
  }

  private around(x: number, z: number, low: number, high: number, sphere: Sphere): Sphere {
    const half = this.size / 2
    sphere.center.set(x, (low + high) / 2, z)
    sphere.radius = Math.hypot(half, half, (high - low) / 2) + 2
    return sphere
  }

  /** Hands over all between `from` and `to` metres away that is large enough to see. */
  draw(eye: Vector3, from: number, to: number, sight: (kind: number) => number, most: number, frustum: Frustum, sphere: Sphere, put: Put): void {
    const half = this.size / 2
    this.view.eye.value.copy(eye)
    this.view.from.value = from
    this.view.to.value = Math.min(to, 1e6)
    for (const { rows, kinds, forms, x, z, low, high, age, standing } of this.chunks.values()) {
      const near = Math.hypot(Math.max(0, Math.abs(eye.x - x) - half), Math.max(0, eye.y - high, low - eye.y), Math.max(0, Math.abs(eye.z - z) - half))
      for (const s of standing) s.in.show(s.mesh, near > to ? Infinity : near)
      if (!kinds.length || !age || near > to || rows[16]! * most <= near) continue
      if (!frustum.intersectsSphere(this.around(x, z, low, high, sphere))) continue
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
