import { standing, station, type Line, type Town, type TownInfo } from './town'

const CELL = 16
const { min, max, floor, hypot } = Math
const key = (i: number, j: number) => i * 65536 + j

interface Footprint {
  outline: Line
  top: number
}

/** The buildings, poles and trunks of a town, as things that nobody can walk through. */
export class Walls {
  private readonly footprints = new Map<number, Footprint[]>()
  private readonly posts = new Map<number, { x: number; z: number; r: number }[]>()

  constructor(town: Town, { watch = [] }: TownInfo, groundAt: (x: number, z: number) => number) {
    for (const b of town.buildings) this.raise(b.outline, standing(b, groundAt).eaves + 1)
    for (const w of watch) {
      const outline = station(w)
      this.raise(outline, max(...outline.map(([x, z]) => groundAt(x, z))) + 5.5)
    }
    for (const { x, z } of town.lamps) this.post(x, z, 0.08)
    for (const [x, z] of town.palms) this.post(x, z, 0.2)
  }

  raise(outline: Line, top: number): void {
    const [west, north, east, south] = boxOf(outline).map((v) => floor(v / CELL)) as [number, number, number, number]
    const footprint = { outline, top }
    // One cell more all round, so that a place only has to look in its own.
    for (let i = west - 1; i <= east + 1; i++) for (let j = north - 1; j <= south + 1; j++) add(this.footprints, key(i, j), footprint)
  }

  private post(x: number, z: number, r: number): void {
    const [I, J] = [floor(x / CELL), floor(z / CELL)]
    for (let i = I - 1; i <= I + 1; i++) for (let j = J - 1; j <= J + 1; j++) add(this.posts, key(i, j), { x, z, r })
  }

  /** Height of the roof over a place, or of one within `room` metres. Minus infinity in the open. */
  topAt(x: number, z: number, room = 0): number {
    let top = -Infinity
    for (const f of this.footprints.get(key(floor(x / CELL), floor(z / CELL))) ?? []) {
      if (f.top > top && (inside(f.outline, x, z) || (room && nearest(f.outline, x, z).off < room))) top = f.top
    }
    return top
  }

  /** The place itself, or one close by where somebody can stand. */
  near(x: number, z: number): { x: number; z: number } {
    for (let r = 0; r < 60; r += 0.5) {
      const around = max(1, floor(r * 6))
      for (let k = 0; k < around; k++) {
        const p = { x: x + r * Math.cos((k / around) * 2 * Math.PI), z: z + r * Math.sin((k / around) * 2 * Math.PI) }
        if (!this.keepOut({ ...p }, 0.5)) return p
      }
    }
    return { x, z }
  }

  /** Moves a place out to `room` metres from everything solid. Returns whether it had to. */
  keepOut(p: { x: number; z: number }, room: number): boolean {
    let moved = false
    // Coming out of one wall can lead into the next, as in a corner.
    for (let pass = 0; pass < 4; pass++) {
      const cell = key(floor(p.x / CELL), floor(p.z / CELL))
      let again = false
      for (const { outline } of this.footprints.get(cell) ?? []) {
        const near = nearest(outline, p.x, p.z)
        const within = inside(outline, p.x, p.z)
        if (!within && near.off >= room - 1e-6) continue
        const out = within ? -1 : 1
        const scale = near.off > 1e-6 ? (out * room) / near.off : 0
        p.x = near.x + (scale ? (p.x - near.x) * scale : near.nx * room)
        p.z = near.z + (scale ? (p.z - near.z) * scale : near.nz * room)
        again = true
      }
      for (const { x, z, r } of this.posts.get(cell) ?? []) {
        const off = hypot(p.x - x, p.z - z)
        if (off >= room + r - 1e-6) continue
        p.x = x + (off ? (p.x - x) / off : 1) * (room + r)
        p.z = z + (off ? (p.z - z) / off : 0) * (room + r)
        again = true
      }
      if (!again) return moved
      moved = true
    }
    return moved
  }
}

function add<T>(to: Map<number, T[]>, at: number, item: T): void {
  const list = to.get(at)
  if (list) list.push(item)
  else to.set(at, [item])
}

/** West, north, east and south. */
export function boxOf(line: Line): [number, number, number, number] {
  const xs = line.map((p) => p[0])
  const zs = line.map((p) => p[1])
  return [min(...xs), min(...zs), max(...xs), max(...zs)]
}

/** Distance from the stretch between two points. */
export function away([ax, az]: Line[number], [bx, bz]: Line[number], x: number, z: number): number {
  const dx = bx - ax
  const dz = bz - az
  const t = min(1, max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
  return hypot(x - ax - t * dx, z - az - t * dz)
}

const found = { off: 0, x: 0, z: 0, nx: 0, nz: 0 }
/** The nearest point of an outline, and a direction square to it there. */
function nearest(ring: Line, x: number, z: number) {
  found.off = Infinity
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!
    const [bx, bz] = ring[(i + 1) % ring.length]!
    const dx = bx - ax
    const dz = bz - az
    const long = hypot(dx, dz) || 1
    const t = min(1, max(0, ((x - ax) * dx + (z - az) * dz) / (long * long)))
    const rx = x - ax - t * dx
    const rz = z - az - t * dz
    if (Math.abs(rx) >= found.off || Math.abs(rz) >= found.off) continue
    const off = hypot(rx, rz)
    if (off < found.off) {
      found.off = off
      found.x = ax + t * dx
      found.z = az + t * dz
      found.nx = dz / long
      found.nz = -dx / long
    }
  }
  return found
}

export function edge(ring: Line, x: number, z: number): number {
  return nearest(ring, x, z).off
}

export function inside(ring: Line, x: number, z: number): boolean {
  let odd = false
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!
    const [bx, bz] = ring[(i + 1) % ring.length]!
    if (az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az)) odd = !odd
  }
  return odd
}
