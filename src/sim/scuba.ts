import { TICK, type Swimmer } from './types'

export interface DiveData {
  depth: number
  bottomTime: number
  tank: number
  /** Metres per minute, positive going up. */
  ascentRate: number
  /** Seconds remaining at this depth, or Infinity in the shallows. */
  noStop: number
  safetyStop: number
  tooFast: boolean
}

export function newDive() {
  return {
    depth: 0, bottomTime: 0, tank: 1, ascentRate: 0, noStop: Infinity,
    safetyStop: 0, tooFast: false, exposure: 0, deepest: 0, lastFill: 0,
  }
}

/** Meter air into the jacket while the valve is held. Releasing both trims for a hover. */
export function trim(s: Swimmer, vertical: number, forward: number, pitch: number, fast: boolean): void {
  const fill = vertical > 0 ? (fast ? 2.8 : 0.725) : (fast ? 5.25 : 3.25)
  const empty = s.vitals?.tank === 0
  const target = empty && vertical > 0 ? 0 : vertical * fill
  const air = s.jacket ?? 0
  s.jacket = air + (target - air) * 4 * TICK
  const kick = forward * Math.sin(pitch) * (fast ? 0.87 : 0.52)
  const rise = s.jacket * 0.2 + (!vertical ? kick : empty && vertical > 0 ? 0.35 : 0)
  s.velocity.y += (rise - s.velocity.y) * 2.4 * TICK
}

/**
 * Game pacing only. Exposure is a fraction of the time budget at the current depth. `air` is the pressure
 * above the water in bar: where it is thin, a dive counts as a deeper one in the sea.
 */
export function logDive(d: ReturnType<typeof newDive>, s: Swimmer, water: number, unlimited: boolean, air = 1): void {
  const below = s.mode === 'underwater'
  d.depth = below ? Math.max(0, water - s.position.y) : 0
  d.ascentRate += ((below ? 60 * s.velocity.y : 0) - d.ascentRate) * TICK * 2
  d.tooFast = below && d.ascentRate > (d.tooFast ? 8 : 10)
  if (!below) {
    d.exposure *= Math.exp(-TICK / 900)
    d.safetyStop = d.bottomTime = d.deepest = d.lastFill = 0
    d.noStop = Infinity
    if (s.mode === 'walk' && !s.passage) d.tank = 1
    return
  }
  d.bottomTime += TICK
  if (d.depth >= 10 && d.deepest < 10) d.safetyStop = 180
  d.deepest = Math.max(d.deepest, d.depth)
  if (d.depth >= 3 && d.depth <= 6) d.safetyStop = Math.max(0, d.safetyStop - TICK)

  const counted = d.depth / air
  const budget = counted < 9 ? Infinity : 3600 * (18 / counted) ** 2.7
  if (Number.isFinite(budget)) d.exposure += TICK / budget
  else d.exposure *= Math.exp(-TICK / 1200)
  d.noStop = d.exposure >= 1 ? 0 : (1 - d.exposure) * budget
  // A 12 litre cylinder at 200 bar. Both work and ambient pressure raise the draw.
  const pressure = air + d.depth / 10
  const inflation = Math.max(0, (s.jacket ?? 0) - d.lastFill)
  d.lastFill = s.jacket ?? 0
  const litres = ((16 + 22 * s.effort) * TICK / 60 + inflation) * pressure
  if (!unlimited) d.tank = Math.max(0, d.tank - litres / 2400)
}
