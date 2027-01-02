export interface Fall {
  /** World time at which the ice lets go. */
  at: number
  x: number
  z: number
  /** 0 to 1. */
  size: number
}

/** Metres per second of sound in cold air, and of the wave that runs out over the bay. */
const SOUND = 328
const WAVE = 11

const { sin, hypot, floor, max, min, exp } = Math
const luck = (n: number) => {
  const s = sin(n * 127.1 + 11.7) * 43758.5453
  return s - floor(s)
}

/** Every fall of ice from a glacier, one after the other. `n` counts from 0. */
export function fall(front: readonly (readonly [number, number])[], n: number): Fall {
  const along = luck(n * 3 + 1) * (front.length - 1)
  const i = Math.min(front.length - 2, floor(along)), t = along - i
  const [a, b] = front[i]!, [c, d] = front[i + 1]!
  return { at: 75 + n * 165 + 70 * luck(n * 3 + 2), x: a + (c - a) * t, z: b + (d - b) * t, size: 0.35 + 0.65 * luck(n * 3 + 3) ** 1.5 }
}

/** The fall that is under way or was last, if there has been one. */
export function latest(front: readonly (readonly [number, number])[], time: number): { n: number; fall: Fall } | undefined {
  for (let n = floor((time - 75) / 165); n >= 0; n--) {
    const f = fall(front, n)
    if (f.at <= time) return { n, fall: f }
  }
  return undefined
}

/** Metres to the part of the front that breaks. */
export function frontAt(front: readonly (readonly [number, number])[], x: number, z: number): number {
  let near = Infinity
  for (let i = 1; i < front.length; i++) {
    const [a, b] = front[i - 1]!, [c, d] = front[i]!
    const u = c - a, v = d - b, t = max(0, min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v)))
    near = min(near, hypot(x - a - t * u, z - b - t * v))
  }
  return near
}

/** Seconds after a fall at which it is heard, and at which its wave arrives. */
export const heardAfter = (f: Fall, x: number, z: number) => 0.9 + hypot(x - f.x, z - f.z) / SOUND
export const waveAfter = (f: Fall, x: number, z: number) => 3 + hypot(x - f.x, z - f.z) / WAVE
/** Height of that wave by the time it arrives, in metres. */
export const waveOf = (f: Fall, x: number, z: number) => (WAVES.high * f.size) / max(1, hypot(x - f.x, z - f.z) / WAVES.full)

/**
 * The train of waves that a fall sends out: long ones first and shorter ones behind them, over `last` seconds.
 * The same numbers draw it in view/water/swell.ts.
 */
export const WAVES = { high: 1.5, full: 70, after: 3, speed: WAVE, rises: 2.5, fades: 8, rate: 0.75, quickens: 0.045, last: 45 } as const

/** Metres by which the waves of a fall lift the water `since` seconds after it, and the speed they give it outwards. */
export function surge(f: Pick<Fall, 'x' | 'z' | 'size'>, x: number, z: number, since: number, out: { rise: number; speed: number }): void {
  const away = hypot(x - f.x, z - f.z)
  const u = since - WAVES.after - away / WAVES.speed
  out.rise = out.speed = 0
  if (u <= 0 || u > WAVES.last) return
  const t = min(1, u / WAVES.rises)
  const high = ((WAVES.high * f.size) / max(1, away / WAVES.full)) * t * t * (3 - 2 * t) * exp(-u / WAVES.fades)
  const turn = u * (WAVES.rate + WAVES.quickens * u)
  out.rise = high * sin(turn)
  out.speed = high * sin(turn) * (WAVES.rate + 2 * WAVES.quickens * u)
}
