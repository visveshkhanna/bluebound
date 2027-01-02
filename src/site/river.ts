import type { Caves } from './caves'

/** A river between its banks, with springs that feed it. Everything but the grid is what flow.dat and height.dat were made from. */
export interface RiverInfo {
  /** Grid of flow.dat. x and z are the centre of the north-west cell. */
  width: number
  height: number
  cell: number
  x: number
  z: number
  /** Cubic metres a second that come down the river. */
  discharge: number
  /** x, z, metres over which it wells up, cubic metres a second. */
  springs: [number, number, number, number][]
  /** Trunks that lie across the surface: x and z of both ends, and how thick they are. */
  logs: [number, number, number, number, number][]
  /** What the brown water of the river adds to the look of the clear. */
  stain: { clear: number; look: Rgb; down: Rgb; glow: [Rgb, Rgb] }
}
type Rgb = [number, number, number]

export interface Flow {
  x: number
  z: number
}

const { min, max, hypot, floor } = Math
/** Fastest that water comes out of a cave, in m/s. */
const JET = 0.42

/** Where the water of a river goes, and how much of it is brown. */
export class River {
  private readonly speed: Int8Array
  readonly brown: Uint8Array

  constructor(
    readonly info: RiverInfo,
    bytes: ArrayBuffer,
    private readonly caves?: Caves,
  ) {
    const cells = info.width * info.height
    if (bytes.byteLength !== cells * 3) throw new Error('River data does not match its size')
    this.speed = new Int8Array(bytes, 0, cells * 2)
    this.brown = new Uint8Array(bytes, cells * 2)
  }

  private at(field: ArrayLike<number>, from: number, x: number, z: number): number {
    const { width, height, cell } = this.info
    const u = min(width - 1.001, max(0, (x - this.info.x) / cell))
    const v = min(height - 1.001, max(0, (z - this.info.z) / cell))
    const i = floor(u), j = floor(v)
    const a = from + j * width + i
    const north = field[a]! + (field[a + 1]! - field[a]!) * (u - i)
    const south = field[a + width]! + (field[a + width + 1]! - field[a + width]!) * (u - i)
    return north + (south - north) * (v - j)
  }

  /** Share of brown river water, 0 in a spring and 1 in the river above it. Shafts and caves hold spring water only. */
  brownAt(x: number, z: number, y = 0): number {
    return (this.at(this.brown, 0, x, z) / 255) * min(1, max(0, (y + 7) / 2))
  }

  /** Adds the speed of the water at a point. It is slower near the bottom, where there is something to hide behind. */
  add(x: number, y: number, z: number, ground: number, out: Flow): void {
    if (this.caves?.holds(x, y, z)) return this.inside(x, y, z, out)
    const depth = -ground
    if (depth < 0.05) return
    const up = min(1, max(0, (y - ground) / depth))
    const share = (1.12 * min(1, up * 3 + 0.12) ** 0.4) / 100
    out.x += this.at(this.speed, 0, x, z) * share
    out.z += this.at(this.speed, this.info.width * this.info.height, x, z) * share
  }

  /** All the water of a spring comes out through its cave, fastest down the middle and where it is narrow. */
  private inside(x: number, y: number, z: number, out: Flow): void {
    const s = this.caves!.section(x, z)
    if (!s?.flow) return
    const tall = max(0.4, s.roof - s.floor)
    const middle = (1 - min(1, s.q) ** 3) * max(0, 1 - ((2 * (y - s.floor)) / tall - 1) ** 4)
    const u = min(JET, (1.5 * s.flow) / (1.6 * s.half * tall)) * middle
    out.x -= s.dx * u
    out.z -= s.dz * u
  }

  /** Keeps something `room` wide off the trunks that lie in the water. True when it touched one. */
  keepOff(at: Flow, v: Flow, room: number): boolean {
    for (const [ax, az, bx, bz, thick] of this.info.logs) {
      const dx = bx - ax, dz = bz - az
      const t = min(1, max(0, ((at.x - ax) * dx + (at.z - az) * dz) / (dx * dx + dz * dz)))
      const ox = at.x - ax - t * dx, oz = at.z - az - t * dz
      const away = hypot(ox, oz)
      const over = room + thick - away
      if (over <= 0 || away < 1e-4) continue
      const nx = ox / away, nz = oz / away
      const push = min(0.03, over)
      at.x += nx * push
      at.z += nz * push
      const into = min(0, v.x * nx + v.z * nz)
      v.x -= nx * into
      v.z -= nz * into
      return true
    }
    return false
  }

  /** Places down the middle of the river where it runs fastest, from upstream down, `gap` metres apart. */
  channel(gap: number): Flow[] {
    const { width, height, cell, x, z } = this.info
    const out: Flow[] = []
    const last = width * height
    for (let i = width - 8; i > 8; i--) {
      let best = 0, row = -1
      for (let j = 3; j < height - 3; j++) {
        const a = j * width + i
        const speed = hypot(this.speed[a]!, this.speed[last + a]!) * (this.brown[a]! > 128 ? 1 : 0)
        if (speed > best) {
          best = speed
          row = j
        }
      }
      if (row < 0) continue
      const at = { x: x + i * cell, z: z + row * cell }
      const before = out.at(-1)
      if (!before || hypot(before.x - at.x, before.z - at.z) >= gap) out.push(at)
    }
    return out
  }

  /** Nearest spring, for its sound. */
  springNear(x: number, z: number): { x: number; z: number; away: number; amount: number } | undefined {
    let best: { x: number; z: number; away: number; amount: number } | undefined
    for (const [sx, sz, , amount] of this.info.springs) {
      const away = hypot(x - sx, z - sz)
      if (!best || away < best.away) best = { x: sx, z: sz, away, amount }
    }
    return best
  }
}
