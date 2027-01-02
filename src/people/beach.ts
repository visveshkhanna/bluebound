import type { Environment } from '../sim/types'

export interface Spot {
  x: number
  z: number
}

const CELL = 2
/** Half the width of the mapped square, in metres. */
const REACH = 124
const SIDE = Math.round((2 * REACH) / CELL)
const { floor, hypot, max, min, sqrt, abs } = Math

/** People keep to sand above this height unless they mean to get wet. */
export const DRY = 0.3
const STEEP = 0.5

/** A coarse map of the sand and the shallows around one entry, for choosing places and ways. */
export class Beach {
  /** Height of the ground over still water in each cell. */
  private readonly ground = new Float32Array(SIDE * SIDE)
  private readonly fits = new Uint8Array(SIDE * SIDE)
  /** 0 where nobody goes. */
  private readonly open = new Uint8Array(SIDE * SIDE)
  /** Extra cost of walking over things people have put down. */
  readonly clutter = new Float32Array(SIDE * SIDE)
  /** Metres to the water's edge: positive on sand, negative in the sea. */
  private readonly shore = new Float32Array(SIDE * SIDE)
  /** Where the sea stands. Every height here is measured from it. */
  level: number
  private readonly x0: number
  private readonly z0: number

  /** Whether a pool's wall lies between the cells beside each other here. */
  private readonly walled: boolean

  constructor(
    readonly env: Environment,
    readonly home: Spot,
  ) {
    this.x0 = home.x - REACH
    this.z0 = home.z - REACH
    this.level = env.sea.level
    this.walled = !!env.lido
    this.survey()
  }

  /** Call when the sea has moved. */
  rise(level: number): void {
    this.level = level
    this.survey()
  }

  private survey(): void {
    const { env: { terrain, bounds, quiet = [] }, home, level } = this
    const n = { x: 0, y: 1, z: 0 }
    const fit = this.fits
    for (let i = 0; i < fit.length; i++) {
      const { x, z } = this.middle(i)
      const h = (this.ground[i] = terrain.heightAt(x, z) - level)
      terrain.normalAt(x, z, n)
      const slope = hypot(n.x, n.z) / n.y
      if (h > DRY) fit[i] = Number(h + level < bounds.maxLandHeight - 0.6 && slope < STEEP)
      else fit[i] = Number(h > -4 && edgeDistance(x, z, bounds.water) > bounds.soften)
      if (terrain.walls?.keepOut({ x, z }, CELL / 2)) fit[i] = 0
      if (this.env.ice && this.env.ice.cover(x, z) > -3) fit[i] = 0
      if (terrain.roofAt && terrain.roofAt(x, z) < Infinity && this.env.ice) fit[i] = 0
      if (quiet.some((q) => hypot(x - q.x, z - q.z) < q.r)) fit[i] = 0
    }
    // Only what can be reached from the entry counts.
    this.open.fill(0)
    const queue = [this.cell(home.x, home.z)]
    this.open[queue[0]!] = 1
    for (let k = 0; k < queue.length; k++) {
      for (const j of this.around(queue[k]!)) {
        if (fit[j] && !this.open[j] && !this.drops(queue[k]!, j)) {
          this.open[j] = 1
          queue.push(j)
        }
      }
    }
    this.measure()
  }

  /** True across the edge of a pool, which people do not walk over. */
  private drops(i: number, j: number): boolean {
    return this.walled && this.ground[i]! > DRY !== this.ground[j]! > DRY && abs(this.ground[i]! - this.ground[j]!) > 1.15
  }

  /** The same between two places. */
  edgeBetween(ax: number, az: number, bx: number, bz: number): boolean {
    return this.walled && this.drops(this.cell(ax, az), this.cell(bx, bz))
  }

  cell(x: number, z: number): number {
    const i = min(SIDE - 1, max(0, floor((x - this.x0) / CELL)))
    const j = min(SIDE - 1, max(0, floor((z - this.z0) / CELL)))
    return j * SIDE + i
  }

  middle(cell: number): Spot {
    return { x: this.x0 + ((cell % SIDE) + 0.5) * CELL, z: this.z0 + (floor(cell / SIDE) + 0.5) * CELL }
  }

  private around(cell: number): number[] {
    const i = cell % SIDE
    const j = floor(cell / SIDE)
    const out: number[] = []
    if (i > 0) out.push(cell - 1)
    if (i < SIDE - 1) out.push(cell + 1)
    if (j > 0) out.push(cell - SIDE)
    if (j < SIDE - 1) out.push(cell + SIDE)
    return out
  }

  /** Distance to the edge of the water, by two sweeps. */
  private measure(): void {
    const { ground, shore } = this
    const wet = (i: number) => ground[i]! < 0
    for (let i = 0; i < shore.length; i++) shore[i] = this.around(i).some((j) => wet(j) !== wet(i)) ? CELL / 2 : 1e6
    const relax = (i: number, j: number, d: number) => {
      if (shore[j]! + d < shore[i]!) shore[i] = shore[j]! + d
    }
    const D = CELL * Math.SQRT2
    for (const back of [false, true]) {
      for (let k = 0; k < shore.length; k++) {
        const i = back ? shore.length - 1 - k : k
        const s = back ? 1 : -1
        const x = (i % SIDE) + s
        const row = floor(i / SIDE) + s
        if (x >= 0 && x < SIDE) relax(i, i + s, CELL)
        if (row < 0 || row >= SIDE) continue
        relax(i, i + s * SIDE, CELL)
        if (x >= 0 && x < SIDE) relax(i, i + s * SIDE + s, D)
        if (x - 2 * s >= 0 && x - 2 * s < SIDE) relax(i, i + s * SIDE - s, D)
      }
    }
    for (let i = 0; i < shore.length; i++) if (wet(i)) shore[i] = -shore[i]!
  }

  isOpen(x: number, z: number): boolean {
    if (abs(x - this.home.x) > REACH - 3 || abs(z - this.home.z) > REACH - 3) return false
    return this.open[this.cell(x, z)] === 1
  }

  heightAt(x: number, z: number): number {
    return this.env.terrain.heightAt(x, z) - this.level
  }

  toShore(x: number, z: number): number {
    return this.shore[this.cell(x, z)]!
  }

  /** The way to face to look out to sea. */
  seaward(x: number, z: number): number {
    const d = 6
    const gx = this.toShore(x + d, z) - this.toShore(x - d, z)
    const gz = this.toShore(x, z + d) - this.toShore(x, z - d)
    return Math.atan2(gx, gz)
  }

  /** Every open cell that passes, nearest to `from` first. */
  find(from: Spot, test: (height: number, toShore: number, at: Spot) => boolean): Spot[] {
    const out: { at: Spot; d: number }[] = []
    for (let i = 0; i < this.open.length; i++) {
      if (!this.open[i]) continue
      const at = this.middle(i)
      if (!this.isOpen(at.x, at.z) || !test(this.ground[i]!, this.shore[i]!, at)) continue
      out.push({ at, d: hypot(at.x - from.x, at.z - from.z) })
    }
    return out.sort((a, b) => a.d - b.d).map((o) => o.at)
  }

  private cost(i: number, dry: boolean): number {
    if (!this.open[i]) return 0
    const h = this.ground[i]!
    if (h > DRY) return 1 + this.clutter[i]!
    if (dry) return h > 0.15 ? 3 : 0
    // Wading far over the reef is slow and hard on the feet.
    return h > -0.25 ? 1.3 : 1.8
  }

  /** True if a straight walk stays on open ground, and on dry sand if asked. */
  clear(a: Spot, b: Spot, dry: boolean): boolean {
    const d = hypot(b.x - a.x, b.z - a.z)
    const steps = Math.ceil(d / 1)
    let last = this.cell(a.x, a.z)
    for (let k = 1; k <= steps; k++) {
      const i = this.cell(a.x + ((b.x - a.x) * k) / steps, a.z + ((b.z - a.z) * k) / steps)
      const c = this.cost(i, dry)
      if (c === 0 || this.clutter[i]! > 0 || this.drops(last, i)) return false
      last = i
    }
    // The corner of a pool is smaller than a cell, but not than a foot.
    if (dry) for (let t = 0.25; t < d; t += 0.25) if (this.heightAt(a.x + ((b.x - a.x) * t) / d, a.z + ((b.z - a.z) * t) / d) < -0.3) return false
    return true
  }

  /** A way between two places as a list of points, or nothing if there is none. */
  path(from: Spot, to: Spot, dry: boolean): Spot[] | undefined {
    const start = this.cell(from.x, from.z)
    const goal = this.cell(to.x, to.z)
    const gx = goal % SIDE
    const gz = floor(goal / SIDE)
    const cost = new Float32Array(SIDE * SIDE).fill(Infinity)
    const came = new Int32Array(SIDE * SIDE).fill(-1)
    const heap = new Heap()
    const ahead = (i: number) => sqrt(((i % SIDE) - gx) ** 2 + (floor(i / SIDE) - gz) ** 2)
    cost[start] = 0
    heap.push(start, ahead(start))
    const done = new Uint8Array(SIDE * SIDE)
    for (let i = heap.pop(); i >= 0 && i !== goal; i = heap.pop()) {
      if (done[i]) continue
      done[i] = 1
      const x = i % SIDE
      const z = floor(i / SIDE)
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dz) || x + dx < 0 || x + dx >= SIDE || z + dz < 0 || z + dz >= SIDE) continue
          const j = i + dx + dz * SIDE
          if (this.drops(i, j)) continue
          const c = this.cost(j, dry) || (j === goal ? 2 : 0)
          if (!c || (dx && dz && (!this.open[i + dx] || !this.open[i + dz * SIDE]))) continue
          const total = cost[i]! + c * (dx && dz ? Math.SQRT2 : 1)
          if (total >= cost[j]!) continue
          cost[j] = total
          came[j] = i
          heap.push(j, total + ahead(j))
        }
      }
    }
    if (came[goal]! < 0 && goal !== start) return undefined
    const way = [{ x: to.x, z: to.z }]
    for (let i = came[goal]!; i >= 0 && i !== start; i = came[i]!) way.push(this.middle(i))
    return way.reverse()
  }

  /** Marks or clears the ground that something put down takes up. */
  litter(x: number, z: number, amount: number): void {
    this.clutter[this.cell(x, z)]! += amount
  }
}

/** Smallest first. */
class Heap {
  private readonly ids: number[] = []
  private readonly keys: number[] = []

  push(id: number, key: number): void {
    const { ids, keys } = this
    let i = ids.length
    while (i > 0) {
      const up = (i - 1) >> 1
      if (keys[up]! <= key) break
      ids[i] = ids[up]!
      keys[i] = keys[up]!
      i = up
    }
    ids[i] = id
    keys[i] = key
  }

  /** The smallest entry, or -1. */
  pop(): number {
    const { ids, keys } = this
    if (!ids.length) return -1
    const first = ids[0]!
    const id = ids.pop()!
    const key = keys.pop()!
    const n = ids.length
    if (n) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= n) break
        if (c + 1 < n && keys[c + 1]! < keys[c]!) c++
        if (keys[c]! >= key) break
        ids[i] = ids[c]!
        keys[i] = keys[c]!
        i = c
      }
      ids[i] = id
      keys[i] = key
    }
    return first
  }
}

/** Metres inside a polygon, or below zero outside it. */
function edgeDistance(x: number, z: number, edge: readonly (readonly [number, number])[]): number {
  let inside = false
  let near = Infinity
  edge.forEach(([ax, az], i) => {
    const [bx, bz] = edge[(i + 1) % edge.length]!
    if (az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az)) inside = !inside
    const t = max(0, min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)))
    near = min(near, hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)))
  })
  return inside ? near : -near
}
