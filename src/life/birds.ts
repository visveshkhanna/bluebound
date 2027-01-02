import type { Flight } from '../site/site'

/** How a bird holds itself: on the wing, or afloat with its wings folded. */
export type Manner = 'string' | 'loose' | 'soar' | 'paddle'

export const WAYS: Readonly<Record<Flight['kind'], { manner: Manner; speed: number; span: number; name?: string; size?: number }>> = {
  pelican: { manner: 'string', speed: 9, span: 1.05 },
  gull: { manner: 'loose', speed: 7.5, span: 0.66 },
  osprey: { manner: 'soar', speed: 9.5, span: 0.8, name: 'Osprey', size: 1.6 },
  merganser: { manner: 'paddle', speed: 0.42, span: 0.31, name: 'Common merganser', size: 0.62 },
}

export interface Perch {
  x: number
  y: number
  z: number
  yaw: number
  bank: number
}

const { sin, cos, max, hypot, atan2 } = Math

/** Where bird n of a flight is. Birds follow the same rounds day after day. Fills `to`. */
export function perch(flight: Flight, n: number, time: number, to: Perch): Perch {
  const { manner, speed } = WAYS[flight.kind]
  const line = manner === 'string' || manner === 'paddle'
  // A string follows its leader. Others circle each in their own way.
  const wide = flight.radius * (line ? 1 : 0.45 + 0.55 * ((n * 0.618) % 1))
  const way = line || n % 3 ? 1 : -1
  const gap = manner === 'paddle' ? 0.62 + 0.1 * sin(n * 2.1 + time * 0.3) : 2.3
  const along = (time * speed) / wide + (line ? (-n * gap) / wide : n * 2.4)
  const wave = line ? 0 : n
  const r = wide * (1 + 0.22 * sin(2 * along + wave))
  const s = wide * (1 + 0.22 * sin(2 * (along + 0.02) + wave))
  to.x = flight.x + cos(along * way) * r
  to.z = flight.z + sin(along * way) * r * 0.62
  to.yaw = atan2(to.x - flight.x - cos((along + 0.02) * way) * s, to.z - flight.z - sin((along + 0.02) * way) * s * 0.62)
  if (manner === 'paddle') {
    // Ducklings weave a little behind their mother.
    const aside = n ? 0.14 * sin(n * 2.7 + time * 0.6) : 0
    to.x += cos(to.yaw) * aside
    to.z -= sin(to.yaw) * aside
    to.y = to.bank = 0
    return to
  }
  const rise = line ? 0.6 * sin(along * 5) : 3.5 * sin(along * 1.7 + n * 1.3)
  to.y = max(1, flight.height + rise + (line ? 0 : (n % 4) * 1.6))
  to.bank = (way * speed ** 2) / (9.8 * hypot(wide, 12))
  return to
}
