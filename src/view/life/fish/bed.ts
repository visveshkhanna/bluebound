import type { DataTexture } from 'three/webgpu'
import type { Bed } from '../../../life/fish/shoals'
import type { Ground } from '../../ground'
import { GRASS } from '../../reef/caribbean'
import { CELL, Reef, TURF, type Head } from '../../reef/reef'

const STEPS = 48
const SIDE = STEPS + 1
/** Samples past the edge of a tile that can still bear on it. */
const PAD = 8
const WIDE = SIDE + 2 * PAD
/** Nothing is steeper than this to a fish, so that swimming over an edge never throws it upwards. */
const STEEPEST = 1.25
const SPAN = CELL / STEPS
const SHORE = 0.5
const MOST = 600
/** Tiles each way that stay when the store is full. Fish and animals ask no further off than this. */
const KEPT = 9

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** The drawn bottom, corals and rocks included, as heights 12 cm apart. Made where it is first asked for. Dry land counts as level. */
export class ReefBed implements Bed {
  private readonly tiles = new Map<number, Float32Array>()
  private readonly heads = new Map<number, Head[]>()
  private readonly relief: Uint8Array
  private readonly size: number
  private lastKey = NaN
  private last!: Float32Array

  constructor(
    private readonly ground: Pick<Ground, 'site' | 'brokenAt' | 'raisedAt' | 'sandy' | 'reef'>,
    noise: DataTexture,
  ) {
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

  /** Top of what is drawn at one place, without the slopes that lead up to it. */
  solidAt(x: number, z: number): number {
    const ground = this.ground.site.heightAt(x, z)
    let top = ground < 0 ? ground + this.unevenness(x, z, ground) : ground
    const i = Math.floor(x / CELL)
    const j = Math.floor(z / CELL)
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const head of this.grown(a, b)) top = Math.max(top, over(head, Math.cos(head.angle), Math.sin(head.angle), x, z, 0))
    return top
  }

  reefAt(x: number, z: number): number {
    const rough = this.ground.brokenAt(x, z)
    const raised = this.ground.raisedAt(x, z)
    const y = Math.min(0, this.ground.site.heightAt(x, z))
    return Math.max(0, Math.min(1, (rough - 0.27 - Math.min(0.19, -y * 0.013)) * 1.9 + (raised - 0.5) * 0.48))
  }

  /** The same gentle unevenness that the land is drawn with. */
  private unevenness(x: number, z: number, y: number): number {
    const { size, relief } = this
    const u = (x / 5) * size - 0.5
    const v = (z / 5) * size - 0.5
    const a = Math.floor(u)
    const b = Math.floor(v)
    const west = ((a % size) + size) % size
    const east = west + 1 === size ? 0 : west + 1
    const top = (((b % size) + size) % size) * size
    const low = top + size === size * size ? 0 : top + size
    const nw = relief[(top + west) * 4 + 2]! / 255
    const sw = relief[(low + west) * 4 + 2]! / 255
    const north = nw + (relief[(top + east) * 4 + 2]! / 255 - nw) * (u - a)
    const south = sw + (relief[(low + east) * 4 + 2]! / 255 - sw) * (u - a)
    return (north + (south - north) * (v - b) - 0.5) * (smooth(1.4, 3, -y) * this.ground.brokenAt(x, z) * 0.19 + 0.03)
  }

  private raise(i: number, j: number, key: number): Float32Array {
    if (this.tiles.size >= MOST) {
      // Dropping them all would have everything around the swimmer made again within one tick.
      for (const store of [this.tiles, this.heads]) {
        for (const k of store.keys()) {
          const a = Math.round(k / 65536)
          if (Math.max(Math.abs(a - i), Math.abs(k - a * 65536 - j)) > KEPT) store.delete(k)
        }
      }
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
        // The slope laid against a whole cliff would fill any cave in it.
        wide[at] = y < 0 ? y + this.unevenness(x, z, y) : Math.min(y, SHORE)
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
      heads = Reef.populate(this.ground, i, j).filter((h) => h.kind !== TURF && h.kind !== GRASS)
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
      const at = b * WIDE + a
      tile[at] = Math.max(tile[at]!, over(head, c, s, left + a * SPAN, near + b * SPAN, SPAN * 0.4))
    }
  }
}

/** Height of a head turned by the cosine `c` and sine `s` above a place, as far as `slack` past its edge. */
function over(head: Head, c: number, s: number, x: number, z: number, slack: number): number {
  const r = head.r * 1.14
  const dx = x - head.x
  const dz = z - head.z
  if (Math.abs(dx) > r + slack * 2 || Math.abs(dz) > r + slack * 2) return -Infinity
  const u = Math.max(0, Math.abs(c * dx - s * dz) - slack) / r
  const v = Math.max(0, Math.abs(s * dx + c * dz) - slack) / (r * Math.max(0.3, head.aspect))
  const d = u * u + v * v
  return d < 1 ? head.y + head.h * 1.14 * Math.sqrt(1 - d) : -Infinity
}
