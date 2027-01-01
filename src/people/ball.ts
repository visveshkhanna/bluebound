import type { Vec3 } from '../sim/types'
import type { Chance } from './chance'

const { hypot, sin, max } = Math

/** Seconds from drawing the arm back to letting go. */
export const WINDUP = 0.42
const GRAVITY = 9.81

/** A ball being thrown about by a few people. Plain data. */
export interface Ball {
  players: string[]
  /** Who has it in their hands. */
  holder: string | undefined
  /** Who it is on its way to, or who goes to fetch it. */
  to: string | undefined
  /** World time at which the holder throws. */
  at: number
  flight: { from: Vec3; end: Vec3; at: number; lasts: number; wide: boolean } | undefined
  /** Where it lies once dropped. */
  lies: Vec3
  seed: number
}

export const createBall = (players: string[], time: number, chance: Chance): Ball => ({
  players, holder: players[0], to: undefined, at: time + chance.between(1, 3), flight: undefined, lies: { x: 0, y: 0, z: 0 }, seed: chance.next(),
})

/** Lets go of the ball towards `to`, now and then a little wide. */
export function launch(ball: Ball, from: Vec3, to: string, hands: Vec3, time: number, chance: Chance): void {
  const far = hypot(hands.x - from.x, hands.z - from.z)
  const wide = chance.next() < 0.14 + far * 0.012
  const miss = wide ? chance.between(0.9, 1.9) : chance.between(0, 0.14)
  const a = chance.between(0, 6.28)
  ball.flight = {
    from: { ...from },
    end: { x: hands.x + miss * sin(a), y: hands.y + (wide ? 0.2 : 0), z: hands.z + miss * sin(a + 1.57) },
    at: time, lasts: 0.5 + far * 0.085 + chance.between(0, 0.25), wide,
  }
  ball.holder = undefined
  ball.to = to
}

/** Where a flying ball is. Past the end of its flight it falls on. */
export function flying({ from, end, at, lasts }: NonNullable<Ball['flight']>, time: number, out: Vec3): Vec3 {
  const t = max(0, time - at)
  const k = t / lasts
  const rise = (end.y - from.y) / lasts + 0.5 * GRAVITY * lasts
  out.x = from.x + (end.x - from.x) * k
  out.y = from.y + rise * t - 0.5 * GRAVITY * t * t
  out.z = from.z + (end.z - from.z) * k
  return out
}
