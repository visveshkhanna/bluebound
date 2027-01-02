import type { Flight } from '../site/site'

/** How a bird holds itself: on the wing, afloat with its wings folded, or on foot. */
export type Manner = 'string' | 'loose' | 'soar' | 'paddle' | 'walk'

export const WAYS: Readonly<Record<Flight['kind'], { manner: Manner; speed: number; span: number; name?: string; size?: number }>> = {
  pelican: { manner: 'string', speed: 9, span: 1.05 },
  gull: { manner: 'loose', speed: 7.5, span: 0.66 },
  osprey: { manner: 'soar', speed: 9.5, span: 0.8, name: 'Osprey', size: 1.6 },
  merganser: { manner: 'paddle', speed: 0.42, span: 0.31, name: 'Common merganser', size: 0.62 },
  skua: { manner: 'loose', speed: 9, span: 0.7, name: 'Brown skua', size: 1.4 },
  sheathbill: { manner: 'walk', speed: 0.35, span: 0.4, name: 'Snowy sheathbill', size: 0.4 },
  giantPetrel: { manner: 'soar', speed: 12, span: 1, name: 'Southern giant petrel', size: 2 },
  snowPetrel: { manner: 'loose', speed: 9.5, span: 0.42, name: 'Snow petrel', size: 0.85 },
  tern: { manner: 'loose', speed: 7, span: 0.38, name: 'Antarctic tern', size: 0.76 },
}

export const mannerOf = (flight: Flight): Manner => (flight.ashore ? 'walk' : WAYS[flight.kind].manner)

export interface Perch {
  x: number
  y: number
  z: number
  yaw: number
  bank: number
}

const { sin, cos, max, min, hypot, atan2 } = Math

const chance = (n: number, k: number) => {
  const v = sin(n * 127.1 + k * 311.7) * 43758.5453
  return v - Math.floor(v)
}

/** From one spot to the next on foot, with long stops between. `y` is left at the ground, and `bank` tells how briskly it walks. */
function stroll(flight: Flight, n: number, time: number, to: Perch): Perch {
  const spell = 11 + 9 * chance(n, 3)
  const t = time / spell + chance(n, 5)
  const k = Math.floor(t)
  const spot = (i: number, out: { x: number; z: number }) => {
    const turn = 2 * Math.PI * chance(n + 1, 2), home = 0.75 * flight.radius * Math.sqrt(chance(n + 1, 4))
    const a = 2 * Math.PI * chance(n, i + 11), r = min(2.6, flight.radius * 0.4) * Math.sqrt(chance(n, i + 12.5))
    out.x = flight.x + sin(turn) * home + sin(a) * r
    out.z = flight.z + cos(turn) * home + cos(a) * r
  }
  spot(k, here)
  spot(k + 1, next)
  const gap = hypot(next.x - here.x, next.z - here.z)
  const walk = min(0.8, gap / (0.45 * spell))
  const along = min(1, (t - k) / walk)
  to.x = here.x + (next.x - here.x) * along
  to.z = here.z + (next.z - here.z) * along
  const way = atan2(here.x - next.x, here.z - next.z)
  // Once there it looks about.
  const idle = (t - k - walk) * spell
  to.yaw = way + (along < 1 ? 0 : min(1, idle) * 0.9 * sin(Math.floor(idle * 0.4 + n) * 2.3))
  to.y = 0
  to.bank = along < 1 ? 1 : 0
  return to
}

const here = { x: 0, z: 0 }, next = { x: 0, z: 0 }

/** Where bird n of a flight is. Birds follow the same rounds day after day. Fills `to`. */
export function perch(flight: Flight, n: number, time: number, to: Perch): Perch {
  const { speed } = WAYS[flight.kind]
  const manner = mannerOf(flight)
  if (manner === 'walk') return stroll(flight, n, time, to)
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
