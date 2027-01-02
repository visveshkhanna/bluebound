import type { SeaInfo } from './waves'

/** The wind over a place. It blows towards `x`, `z`, a unit direction. */
export interface Wind {
  x: number
  z: number
  /** Metres per second on average. */
  speed: number
  seed: number
}

const { sin, cos, PI } = Math
const RAD = PI / 180

/** The wind that raised the short waves of a day. Clouds and rain bring more of it. */
export function windOf({ chop }: Pick<SeaInfo, 'chop'>, cloud = 0, rain = 0, seed = 7): Wind {
  let x = 0, z = 0, most = 0
  for (const { heading, amplitude } of chop) {
    x += amplitude * sin(heading * RAD)
    z -= amplitude * cos(heading * RAD)
    most = Math.max(most, amplitude)
  }
  const long = Math.hypot(x, z)
  // Flat water, as on a small lake, still gets a light breeze.
  if (long < 1e-6) return { x: 0.8, z: 0.6, speed: (3.2 + cloud + 2 * rain), seed }
  return { x: x / long, z: z / long, speed: (3.1 + 85 * most) * (1 + 0.14 * cloud + 0.26 * rain), seed }
}

/** Writes the wind at a place and moment into `out`, in metres per second. Gusts come down with it in patches. */
export function windAt(w: Wind, x: number, z: number, time: number, out: { x: number; z: number }): { x: number; z: number } {
  const along = x * w.x + z * w.z - w.speed * 0.8 * time
  const across = x * w.z - z * w.x
  const s = w.seed
  const gust = 1 + 0.13 * sin(0.045 * along + 0.021 * across + s) + 0.09 * sin(0.113 * along - 0.06 * across + 2.3 * s) + 0.05 * sin(0.31 * along + 0.11 * across + 4.1 * s)
  const turn = 0.09 * sin(0.019 * along + 1.7 * s) + 0.05 * sin(0.071 * along + 0.03 * across + 3.3 * s)
  const c = cos(turn), q = sin(turn)
  out.x = w.speed * gust * (w.x * c - w.z * q)
  out.z = w.speed * gust * (w.z * c + w.x * q)
  return out
}
