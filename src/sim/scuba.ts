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
  narcosis?: number
}

export function newDive() {
  return {
    depth: 0, bottomTime: 0, tank: 1, ascentRate: 0, noStop: Infinity,
    safetyStop: 0, narcosis: 0, ill: false, over: false, rushed: 0, tooFast: false, exposure: 0, deepest: 0, lastFill: 0,
  }
}

/** Meter air into the jacket while the valve is held. Releasing both trims for a hover. */
export function trim(s: Swimmer, vertical: number, forward: number, pitch: number, fast: boolean): void {
  const fill = vertical > 0 ? (fast ? 2.8 : 0.725) : (fast ? 5.25 : 3.25)
  const empty = s.vitals?.tank === 0 && !s.vitals.sharing
  const target = empty && vertical > 0 ? 0 : vertical * fill
  const air = s.jacket ?? 0
  s.jacket = air + (target - air) * 4 * TICK
  const kick = forward * Math.sin(pitch) * (fast ? 0.87 : 0.52)
  const rise = s.jacket * 0.2 + (!vertical ? kick : empty && vertical > 0 ? 0.35 : 0)
  s.velocity.y += (rise - s.velocity.y) * 2.4 * TICK
}

/** A guide who sets the pace also sees to the stops on the way up. */
export function paced(d: ReturnType<typeof newDive>): void {
  d.tooFast = d.over = false
  d.rushed = d.safetyStop = 0
  d.exposure = Math.min(d.exposure, 0.8)
}

// Metric Recreational Dive Planner, table 1. Only the single-depth times are tabulated.
// Mixed depths and repeat dives below are game approximations, never a dive plan.
const limits = [[10, 219], [12, 147], [14, 98], [16, 72], [18, 56], [20, 45], [22, 37], [25, 29], [30, 20], [35, 14], [40, 9], [42, 8]] as const

export function allowance(depth: number) {
  if (depth < 9) return Infinity
  for (const [metres, minutes] of limits) if (depth <= metres) return minutes * 60
  return 0
}

/**
 * Game pacing only. Exposure is a fraction of the time budget at the current depth. `air` is the pressure
 * above the water in bar: where it is thin, a dive counts as a deeper one in the sea.
 */
export function logDive(d: ReturnType<typeof newDive>, s: Swimmer, water: number, unlimited: boolean, demand = 3, air = 1): void {
  const below = s.mode === 'underwater'
  d.depth = below ? Math.max(0, water - s.position.y) : 0
  d.ascentRate += ((below ? 60 * s.velocity.y : 0) - d.ascentRate) * TICK * 2
  d.tooFast = !unlimited && below && d.ascentRate > (d.tooFast ? 8 : 10)
  d.ill = false
  d.narcosis = unlimited ? 0 : Math.max(0, Math.min(1, (d.depth - 24) / 18)) * demand / 5
  if (unlimited) {
    d.exposure = d.rushed = d.safetyStop = 0
    d.over = false
  }
  if (!below) {
    d.ill = demand >= 3 && !unlimited && (d.over || (d.safetyStop > 0 &&
      (d.deepest >= 30 || d.exposure > 0.9 || d.rushed > 14 - 2 * demand)))
    if (d.ill) d.exposure = 0
    d.over = false
    d.rushed = 0
    d.exposure *= Math.exp(-TICK / 900)
    d.safetyStop = d.bottomTime = d.deepest = d.lastFill = 0
    d.noStop = Infinity
    if (s.mode === 'walk' && !s.passage) d.tank = 1
    return
  }
  d.bottomTime += TICK
  if (unlimited) {
    d.noStop = Infinity
    return
  }
  if (d.tooFast && d.depth > 2) d.rushed += TICK
  if (d.depth >= 10 && (d.deepest < 10 || !d.safetyStop)) d.safetyStop = 180
  d.deepest = Math.max(d.deepest, d.depth)
  if (d.depth >= 3 && d.depth <= 6) d.safetyStop = Math.max(0, d.safetyStop - TICK)

  const budget = allowance(d.depth / air)
  if (!budget) d.exposure = 1
  else if (Number.isFinite(budget)) d.exposure += TICK / budget
  else d.exposure *= Math.exp(-TICK / 1200)
  if (d.exposure >= 1) d.over = true
  d.noStop = d.over ? 0 : (1 - d.exposure) * budget
  // A 12 litre cylinder at 200 bar. Both work and ambient pressure raise the draw.
  const pressure = air + d.depth / 10
  const inflation = Math.max(0, (s.jacket ?? 0) - d.lastFill)
  d.lastFill = s.jacket ?? 0
  const litres = ((16 + 22 * s.effort) * TICK / 60 + inflation) * pressure
  if (s.activity === 'scuba' && !s.vitals?.sharing) d.tank = Math.max(0, d.tank - litres / 2400)
}
