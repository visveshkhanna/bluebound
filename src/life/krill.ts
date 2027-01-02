import type { Vec3 } from '../sim/types'
import type { PolarPlan } from '../site/polar'

/** How many are drawn of a swarm. */
export const KRILL = 1600

const { sin, hypot } = Math

/** 0 to 1: where things that live together have settled. */
export const patch = (x: number, z: number, n: number): number =>
  Math.max(0, 0.5 + 0.28 * sin(x * 0.31 + n * 2.3 + 1.4 * sin(z * 0.17 + n)) + 0.28 * sin(z * 0.37 - n * 1.1 + 1.2 * sin(x * 0.13 - n)))

/** Swarms drift around beside the larger icebergs and along the edge of the sea ice. Fills `to` with the nearest. */
export function swarmAt({ bergs, sheet }: PolarPlan, x: number, z: number, time: number, level: number, to: Vec3): Vec3 {
  let best = Infinity
  const offer = (px: number, pz: number, n: number) => {
    const at = { x: px + 2.5 * sin(time * 0.021 + n), z: pz + 2.5 * sin(time * 0.017 + n * 2) }
    const away = hypot(at.x - x, at.z - z)
    if (away >= best) return
    best = away
    to.x = at.x
    to.y = level - 3.6 + 0.9 * sin(time * 0.05 + n)
    to.z = at.z
  }
  for (const [n, b] of bergs.entries()) if (b.size > 7) offer(b.x + (b.size * 1.05 + 5) * sin(b.turn), b.z + (b.size * 1.05 + 5) * Math.cos(b.turn), n)
  const [a, b] = sheet.edge
  offer((a![0] + b![0]) / 2 - 3, (a![1] + b![1]) / 2 - 7, 50)
  return to
}
