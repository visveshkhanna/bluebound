import type { DataTexture } from 'three/webgpu'
import type { Bed } from '../../../life/fish/shoals'
import type { Ground } from '../../ground'
import { CELL, Reef, TURF, type Head } from '../../reef/reef'

const STEPS = 48
const SIDE = STEPS + 1
/** Samples past the edge of a tile that can still bear on it. */
const PAD = 8
const WIDE = SIDE + 2 * PAD
/** Nothing is steeper than this to a fish, so that swimming over an edge never throws it upwards. */
const STEEPEST = 1.25
const SPAN = CELL / STEPS
const MOST = 400

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** The drawn bottom, corals and rocks included, as heights 12 cm apart. Made where it is first asked for. */
export class ReefBed implements Bed {
  private readonly tiles = new Map<number, Float32Array>()
  private readonly heads = new Map<number, Head[]>()
  private readonly broken: Uint8Array
  private readonly relief: Uint8Array
  private readonly size: number
  private lastKey = NaN
  private last!: Float32Array

  constructor(
    private readonly ground: Pick<Ground, 'site' | 'detail'>,
    noise: DataTexture,
  ) {
    this.broken = ground.detail.image.data as Uint8Array
    this.relief = noise.image.data as Uint8Array
    this.size = noise.image.width
  }

  topAt(x: number, z: number): number {
    const i = Math.floor(x / CELL)
    const j = Math.floor(z / CELL)
    const key = i * 65536 + j
    if (key !== this.lastKey) {
      this.last = this.tiles.get(key) ?? this.raise(i, j, key)
      this.lastKey = key
    }
    const u = (x - i * CELL) / SPAN
    const v = (z - j * CELL) / SPAN
    const a = Math.min(STEPS - 1, Math.floor(u))
    const b = Math.min(STEPS - 1, Math.floor(v))
    const at = b * SIDE + a
    const t = this.last
    const north = t[at]! + (t[at + 1]! - t[at]!) * (u - a)
    const south = t[at + SIDE]! + (t[at + SIDE + 1]! - t[at + SIDE]!) * (u - a)
    return north + (south - north) * (v - b)
  }

  reefAt(x: number, z: number): number {
    const { rough, raised } = this.detailAt(x, z)
    const y = Math.min(0, this.ground.site.heightAt(x, z))
    return Math.max(0, Math.min(1, (rough - 0.27 - Math.min(0.19, -y * 0.013)) * 1.9 + (raised - 0.5) * 0.48))
  }

  private detailAt(x: number, z: number) {
    const { grid } = this.ground.site
    const i = Math.min(grid.width - 1, Math.max(0, Math.round((x - grid.x) / grid.cell)))
    const j = Math.min(grid.height - 1, Math.max(0, Math.round((z - grid.z) / grid.cell)))
    const a = (j * grid.width + i) * 4
    return { rough: this.broken[a + 2]! / 255, raised: this.broken[a + 3]! / 255 }
  }

  /** The same gentle unevenness that the land is drawn with. */
  private unevenness(x: number, z: number, y: number): number {
    const { size, relief } = this
    const u = (x / 5) * size - 0.5
    const v = (z / 5) * size - 0.5
    const a = Math.floor(u)
    const b = Math.floor(v)
    const wrap = (n: number) => ((n % size) + size) % size
    const at = (i: number, j: number) => relief[(wrap(j) * size + wrap(i)) * 4 + 2]! / 255
    const north = at(a, b) + (at(a + 1, b) - at(a, b)) * (u - a)
    const south = at(a, b + 1) + (at(a + 1, b + 1) - at(a, b + 1)) * (u - a)
    return (north + (south - north) * (v - b) - 0.5) * (smooth(1.4, 3, -y) * this.detailAt(x, z).rough * 0.19 + 0.03)
  }

  private raise(i: number, j: number, key: number): Float32Array {
    if (this.tiles.size > MOST) {
      this.tiles.clear()
      this.heads.clear()
    }
    const { site } = this.ground
    const left = i * CELL - PAD * SPAN
    const near = j * CELL - PAD * SPAN
    const wide = new Float32Array(WIDE * WIDE)
    for (let b = 0, at = 0; b < WIDE; b++) {
      for (let a = 0; a < WIDE; a++, at++) {
        const x = left + a * SPAN
        const z = near + b * SPAN
        const y = site.heightAt(x, z)
        wide[at] = y + (y < 0 ? this.unevenness(x, z, y) : 0)
      }
    }
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const head of this.grown(a, b)) cover(wide, head, left, near)
    ease(wide)
    const tile = new Float32Array(SIDE * SIDE)
    for (let b = 0; b < SIDE; b++) tile.set(wide.subarray((b + PAD) * WIDE + PAD, (b + PAD) * WIDE + PAD + SIDE), b * SIDE)
    this.tiles.set(key, tile)
    return tile
  }

  private grown(i: number, j: number): Head[] {
    const key = i * 65536 + j
    let heads = this.heads.get(key)
    if (!heads) {
      heads = Reef.populate(this.ground, i, j).filter((h) => h.kind !== TURF)
      this.heads.set(key, heads)
    }
    return heads
  }
}

/** Lays a slope against everything too steep, in one sweep each way. */
function ease(wide: Float32Array): void {
  const one = STEEPEST * SPAN
  const two = one * Math.SQRT2
  const last = WIDE * WIDE - 1
  for (const way of [1, -1]) {
    for (let n = 0; n <= last; n++) {
      const at = way > 0 ? n : last - n
      const a = n % WIDE
      const b = Math.floor(n / WIDE)
      let y = wide[at]!
      if (a > 0) y = Math.max(y, wide[at - way]! - one)
      if (b > 0) y = Math.max(y, wide[at - way * WIDE]! - one)
      if (b > 0 && a > 0) y = Math.max(y, wide[at - way * (WIDE + 1)]! - two)
      if (b > 0 && a < WIDE - 1) y = Math.max(y, wide[at - way * (WIDE - 1)]! - two)
      wide[at] = y
    }
  }
}

/** Lays the top of a head over a tile, a little large because its real surface is lumpy. */
function cover(tile: Float32Array, head: Head, left: number, near: number): void {
  const r = head.r * 1.14
  const a0 = Math.max(0, Math.ceil((head.x - r - left) / SPAN - 1))
  const a1 = Math.min(WIDE - 1, Math.floor((head.x + r - left) / SPAN + 1))
  const b0 = Math.max(0, Math.ceil((head.z - r - near) / SPAN - 1))
  const b1 = Math.min(WIDE - 1, Math.floor((head.z + r - near) / SPAN + 1))
  const c = Math.cos(head.angle)
  const s = Math.sin(head.angle)
  for (let b = b0; b <= b1; b++) {
    for (let a = a0; a <= a1; a++) {
      const dx = left + a * SPAN - head.x
      const dz = near + b * SPAN - head.z
      const u = Math.max(0, Math.abs(c * dx - s * dz) - SPAN * 0.4) / r
      const v = Math.max(0, Math.abs(s * dx + c * dz) - SPAN * 0.4) / (r * Math.max(0.3, head.aspect))
      const d = u * u + v * v
      if (d >= 1) continue
      const at = b * WIDE + a
      tile[at] = Math.max(tile[at]!, head.y + head.h * 1.14 * Math.sqrt(1 - d))
    }
  }
}
