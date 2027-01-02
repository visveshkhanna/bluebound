import type { IcePiece, IceShapes, PolarPlan, SheetPlan } from '../site/polar'
import type { Environment, Swimmer, Terrain, Vec3 } from './types'

const { min, max, hypot, sin, cos } = Math

/** How far in from its edge a sheet reaches its full thickness. */
const RIM = 0.7

/** Metres from the nearest edge of the sheet, more than 0 on it. */
export function coverOf({ edge, hole }: SheetPlan, x: number, z: number): number {
  let inside = false
  let near = Infinity
  for (let i = 0, j = edge.length - 1; i < edge.length; j = i++) {
    const [a, b] = edge[i]!
    const [c, d] = edge[j]!
    if (b > z !== d > z && x < a + ((z - b) * (c - a)) / (d - b)) inside = !inside
    const u = c - a, v = d - b
    const t = min(1, max(0, ((x - a) * u + (z - b) * v) / (u * u + v * v)))
    near = min(near, hypot(x - a - t * u, z - b - t * v))
  }
  // Swell and thaw have gnawed at it.
  const ragged = 0.55 * sin(x * 0.61 + 1.3 * sin(z * 0.37)) + 0.35 * sin(z * 0.93 + x * 0.48)
  return min((inside ? near : -near) + ragged, hypot(x - hole.x, z - hole.z) - hole.r)
}

interface Solid extends IcePiece {
  c: number
  s: number
  field: Int8Array
  low: [number, number, number]
  top: number
  deep: number
  flat: boolean
}

/** Everything frozen that a body can meet: the sheet by the shore, and whatever is afloat. */
export class Ice {
  readonly sheet: SheetPlan
  /** The ground for whoever is on top of the sheet. */
  readonly over: Terrain
  private readonly solids: Solid[]
  private above?: Environment
  /** West, east, north and south of the sheet, with room for its ragged edge. */
  private readonly around: readonly [number, number, number, number]

  constructor(
    readonly plan: PolarPlan,
    private readonly shapes: IceShapes,
    bed: Pick<Terrain, 'heightAt'>,
  ) {
    this.sheet = plan.sheet
    const xs = plan.sheet.edge.map(([x]) => x), zs = plan.sheet.edge.map(([, z]) => z)
    this.around = [min(...xs) - 4, max(...xs) + 4, min(...zs) - 4, max(...zs) + 4]
    this.solids = [...plan.bergs, ...plan.floes].map((p) => {
      const { field, low, top, deep, kind } = shapes.shapes[p.shape]!
      return { ...p, c: cos(p.turn), s: sin(p.turn), field, low, top, deep, flat: kind === 'floe' }
    })
    const heightAt = (x: number, z: number) => max(bed.heightAt(x, z), this.topAt(x, z))
    this.over = {
      heightAt,
      normalAt(x, z, out) {
        const d = 0.25
        const nx = heightAt(x - d, z) - heightAt(x + d, z), nz = heightAt(x, z - d) - heightAt(x, z + d)
        const long = hypot(nx, 2 * d, nz)
        out.x = nx / long
        out.y = (2 * d) / long
        out.z = nz / long
        return out
      },
    }
  }

  cover(x: number, z: number): number {
    return coverOf(this.sheet, x, z)
  }

  /** Whether a place is clear of the sheet, which is far quicker to tell than how far off it is. */
  private beyond(x: number, z: number): boolean {
    const [west, east, north, south] = this.around
    return x < west || x > east || z < north || z > south
  }

  /** Top of the sheet, or nothing where there is none. */
  topAt(x: number, z: number): number {
    return !this.beyond(x, z) && this.cover(x, z) > 0 ? this.sheet.top : -Infinity
  }

  /** Its underside, which curves up towards the edge. */
  underAt(x: number, z: number): number {
    const d = this.beyond(x, z) ? 0 : this.cover(x, z)
    if (d <= 0) return Infinity
    const t = max(0, 1 - d / RIM)
    return this.sheet.under + t * t * 0.6
  }

  /** Whether the sheet is ground to somebody rather than a roof. */
  holds({ position: { x, y, z }, mode, prone }: Pick<Swimmer, 'position' | 'mode' | 'prone'>): boolean {
    if (this.beyond(x, z)) return false
    // Swimmers can haul themselves out, and walkers take no higher a step than they would on land.
    return mode !== 'underwater' && y > (prone > 0.5 ? -0.95 : this.sheet.top - 0.5) && this.cover(x, z) > -2.5
  }

  /** The world as it is for those on top. */
  onTop(env: Environment): Environment {
    return (this.above ??= { ...env, terrain: this.over })
  }

  /** Top of a floe under a place, for whatever rests there. */
  deckAt(x: number, z: number): number | undefined {
    for (const p of this.solids) if (p.flat && hypot(x - p.x, z - p.z) < p.size * 0.6) {
      let y = p.top * p.size
      while (y > 0 && this.distance(p, x, y, z) > 0) y -= 0.04
      return y
    }
    return undefined
  }

  private distance(p: Solid, x: number, y: number, z: number): number {
    const { cells, size } = this.shapes
    const dx = (x - p.x) / p.size, dz = (z - p.z) / p.size
    const at = (v: number, low: number, long: number) => min(cells - 1.001, max(0, ((v - low) / long) * (cells - 1)))
    const u = at(dx * p.c - dz * p.s, p.low[0], size[0])
    const v = at(y / p.size, p.low[1], size[1])
    const w = at(dx * p.s + dz * p.c, p.low[2], size[2])
    const i = Math.floor(u), j = Math.floor(v), k = Math.floor(w)
    const a = u - i, b = v - j, c = w - k
    const n = (i * cells + j) * cells + k
    const f = p.field
    const X = cells * cells
    const line = (m: number) => f[m]! + (f[m + 1]! - f[m]!) * c
    const low = line(n) + (line(n + X) - line(n)) * a
    const high = line(n + cells) + (line(n + X + cells) - line(n + cells)) * a
    return ((low + (high - low) * b) / 64) * p.size
  }

  /** Metres to the nearest floating ice within `far`, for eyes and ears. */
  nearest(p: Vec3, far: number): number {
    let best = far
    for (const q of this.solids) {
      if (hypot(p.x - q.x, p.z - q.z) > q.size * 1.3 + far) continue
      best = min(best, this.distance(q, p.x, p.y, p.z))
    }
    return best
  }

  /** Moves a body of radius `r` out of any floating ice, and takes away the speed it had into it. Returns whether it touched. */
  keepOut(p: Vec3, r: number, v?: Vec3): boolean {
    let touched = false
    for (const q of this.solids) {
      const dx = p.x - q.x, dz = p.z - q.z, reach = q.size * 1.3 + r
      if (dx * dx + dz * dz > reach * reach || p.y > q.top * q.size + r || p.y < q.deep * q.size - r) continue
      const d = this.distance(q, p.x, p.y, p.z)
      if (d >= r) continue
      const e = 0.05 * q.size
      const nx = this.distance(q, p.x + e, p.y, p.z) - this.distance(q, p.x - e, p.y, p.z)
      const ny = this.distance(q, p.x, p.y + e, p.z) - this.distance(q, p.x, p.y - e, p.z)
      const nz = this.distance(q, p.x, p.y, p.z + e) - this.distance(q, p.x, p.y, p.z - e)
      const long = hypot(nx, ny, nz) || 1
      const push = min(0.12, r - d) / long
      p.x += nx * push
      p.y = min(max(p.y, -0.1), p.y + ny * push)
      p.z += nz * push
      touched = true
      if (!v) continue
      const into = min(0, v.x * nx + v.y * ny + v.z * nz) / (long * long)
      v.x -= nx * into
      v.y -= ny * into
      v.z -= nz * into
    }
    return touched
  }
}
