/** What the game knows of the whole world by itself: its shores to a twentieth of a degree, and the climate by the degree. See scripts/world/build.py. */

const STEP = 20
const W = 360 * STEP
const H = 180 * STEP
const { floor, ceil, cos, hypot, max, min, sin, asin, sqrt, PI } = Math
const RAD = PI / 180

export interface Point {
  latitude: number
  longitude: number
}

export const turned = (longitude: number) => ((((longitude + 180) % 360) + 360) % 360) - 180

/** Kilometres over the globe. */
export function apart(a: Point, b: Point): number {
  const h = sin(((b.latitude - a.latitude) * RAD) / 2) ** 2 + cos(a.latitude * RAD) * cos(b.latitude * RAD) * sin(((b.longitude - a.longitude) * RAD) / 2) ** 2
  return 2 * 6371 * asin(min(1, sqrt(h)))
}

/** The way from one point to another, as people say it. */
export function bearing(a: Point, b: Point): string {
  const x = turned(b.longitude - a.longitude) * cos(((a.latitude + b.latitude) / 2) * RAD)
  const at = Math.atan2(x, b.latitude - a.latitude) / RAD
  return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][(Math.round(at / 45) + 8) % 8]!
}

export interface Climate {
  /** Degrees of the sea at the surface in its coldest and its warmest month, and which month that is. */
  cold: number
  warm: number
  peak: number
  /** Degrees fifty metres down, over the year. */
  deep: number
  /** Millimetres of rain in a year, and the share of it that falls in the warmer half. */
  rain: number
  summer: number
}

export class World {
  constructor(private readonly shores: Uint8Array, private readonly climate: Uint8Array) {
    if (shores.length !== (2 * W * H) / 8 || climate.length !== 6 * 180 * 360) throw new Error('The map of the world is damaged')
  }

  private has(layer: number, i: number, j: number): boolean {
    const n = (layer * H + j) * W + i
    return !!(this.shores[n >> 3]! & (1 << (n & 7)))
  }

  /** The nearest square with a shore of the sea, or of a lake, and how many kilometres off its middle is. */
  nearest(from: Point, of: 'sea' | 'lake', within = 21000): (Point & { away: number }) | undefined {
    const layer = of === 'sea' ? 0 : 1
    const row = min(H - 1, floor((90 - from.latitude) * STEP))
    const column = floor((turned(from.longitude) + 180) * STEP)
    let best: (Point & { away: number }) | undefined
    const look = (j: number, di: number) => {
      const i = (((column + di) % W) + W) % W
      if (!this.has(layer, i, j)) return
      const at = { latitude: 90 - (j + 0.5) / STEP, longitude: (i + 0.5) / STEP - 180 }
      const away = apart(from, at)
      if (away < (best?.away ?? within)) best = { ...at, away }
    }
    const KM = 111.2 / STEP
    for (let ring = 0; ring < H; ring++) {
      // Rows further off than the best so far cannot hold a nearer one.
      if ((ring - 1) * KM > (best?.away ?? within)) break
      for (const j of ring ? [row - ring, row + ring] : [row]) {
        if (j < 0 || j >= H) continue
        const narrow = max(0.01, cos((90 - (j + 0.5) / STEP) * RAD))
        const reach = min(W / 2, ceil((best?.away ?? within) / KM / narrow) + 1)
        for (let di = 0; di <= reach; di++) {
          if ((di * KM * narrow) / 2 > (best?.away ?? within)) break
          look(j, di)
          if (di) look(j, -di)
        }
      }
    }
    return best
  }

  private read(layer: number, i: number, j: number): number | undefined {
    if (j < 0 || j > 179) return
    const v = this.climate[(layer * 180 + j) * 360 + (((i % 360) + 360) % 360)]!
    return v === 255 ? undefined : v
  }

  /** The mean of what is known around a point, nearer squares counting for more. */
  private around(layer: number, { latitude, longitude }: Point): number | undefined {
    const u = longitude + 180 - 0.5
    const v = 90 - latitude - 0.5
    for (const reach of [1, 2, 4, 9]) {
      let sum = 0
      let weight = 0
      for (let j = ceil(v - reach); j <= v + reach; j++) {
        for (let i = ceil(u - reach); i <= u + reach; i++) {
          const value = this.read(layer, i, j)
          if (value === undefined) continue
          const w = 1 / (0.15 + hypot(i - u, j - v) ** 2)
          sum += value * w
          weight += w
        }
      }
      if (weight) return sum / weight
    }
    return
  }

  climateAt(p: Point): Climate {
    const degrees = (layer: number) => {
      const v = this.around(layer, p)
      return v === undefined ? undefined : v / 7 - 3
    }
    const fallback = 28 - 30 * (Math.abs(p.latitude) / 90) ** 1.4
    const cold = degrees(0) ?? fallback
    const warm = max(cold, degrees(1) ?? fallback)
    return {
      cold, warm,
      // Months go round, so they are not averaged.
      peak: this.month(p),
      deep: degrees(3) ?? cold, rain: (this.around(4, p) ?? 40) * 20, summer: (this.around(5, p) ?? 100) / 200,
    }
  }

  private month({ latitude, longitude }: Point): number {
    let best = Infinity
    let month = latitude < 0 ? 2 : 8
    const u = longitude + 179.5
    const v = 89.5 - latitude
    for (let j = ceil(v - 4); j <= v + 4; j++) {
      for (let i = ceil(u - 4); i <= u + 4; i++) {
        const m = this.read(2, i, j)
        const d = hypot(i - u, j - v)
        if (m !== undefined && d < best) [best, month] = [d, m]
      }
    }
    return month
  }

  /** Kilometres of open water in each of sixteen directions, the first to the north and then clockwise. */
  fetches({ latitude, longitude }: Point): number[] {
    const until = (a: number) => {
      for (let d = 9; d < 4000; d += d < 400 ? 4 : 7) {
        const lat = latitude + (cos(a) * d) / 111.2
        const lon = longitude + (sin(a) * d) / (111.2 * max(0.1, cos(lat * RAD)))
        if (Math.abs(lat) > 78 || this.has(0, floor((turned(lon) + 180) * STEP) % W, floor((90 - lat) * STEP))) return d
      }
      return 4000
    }
    return Array.from({ length: 16 }, (_, n) => [-0.13, -0.05, 0.05, 0.13].reduce((sum, off) => sum + until((n * PI) / 8 + off), 0) / 4)
  }
}
