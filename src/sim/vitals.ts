import type { GearEffects } from '../game/gear'
import type { Profile } from '../game/profile'
import type { Demand } from '../ui/settings'
import { chest, limber } from './cold'
import { TICK, type Swimmer, type Vitals } from './types'

type Skills = Profile['skills']

const unit = (x: number) => Math.min(1, Math.max(0, x))
const load = [0, 0, 0.45, 1, 1.1, 1.2] as const

export function practice(level: number, seconds: number): number {
  return unit(1 - (1 - level) * Math.exp(-Math.max(0, seconds) / 900))
}

export function fresh(): Vitals {
  return { health: 1, air: 40, airFull: 40, stamina: 1 }
}

export function strain(v: Vitals): number {
  return Math.max(unit(1 - v.air / (0.38 * v.airFull)), unit(1 - v.health / 0.48), 0.45 * unit(1 - v.stamina / 0.25))
}

export function pressure(depth: number, trained: number): number {
  if (depth <= trained) return 0
  return unit((depth - trained) / (3 + trained * 0.3))
}

export function abilities(s: Swimmer, v: Vitals, skills: Skills, kit: GearEffects, demand: Demand, depth: number, air = 1) {
  const a = s.abilities
  const able = demand === 1 ? 1 : (0.65 + 0.35 * v.health) * (0.6 + 0.4 * unit(v.stamina / 0.32)) * limber(v.heat)
  const swim = able * kit.speed
  a.walkSpeed = 1.5
  a.runSpeed = Math.max(a.walkSpeed, (4 + skills.stamina) * able)
  a.swimSpeed = (1.3 + 0.4 * skills.swimming) * swim
  a.fastSwimSpeed = (1.9 + 0.45 * skills.swimming) * swim
  // A lungful of thin air holds less oxygen.
  a.breath = demand === 1 ? Infinity : ((40 + 240 * skills.breath) / load[demand]) * (0.5 + 0.5 * air) * chest(v.heat)
  a.maxDepth = demand === 1 ? Infinity : s.activity === 'scuba' ? 40 : (7 + 45 * skills.depth + kit.depth) / Math.sqrt(load[demand])
  // Compression of the lungs and neoprene eventually overcomes a freediver's buoyancy.
  const free = s.activity === 'freedive'
  a.lift = (free ? 0.015 - 0.17 * unit((depth - 11.5) / 6) : 0.24) + 0.09 * kit.warmth / (1 + depth / 10) - 0.025 * kit.weight
  // Keep meters finite, including when changing difficulty in mid-dive.
  const full = Number.isFinite(a.breath) ? a.breath : 40 + 240 * skills.breath
  if (v.airFull !== full) {
    v.air = full * unit(v.air / v.airFull)
    v.airFull = full
  }
}

/** `cut` is for what breaks the skin, which animals can smell. */
export function injure(v: Vitals, harm: number, by: string, time: number, demand: Demand, cut = false) {
  if (demand === 1 || v.out || harm <= 0) return
  v.health = unit(v.health - harm * load[demand])
  v.hurt = { at: time, by }
  if (cut) v.bled = time
}

export interface Exertion {
  depth: number
  fast: boolean
  against: number
  treading: boolean
}

/** One fixed step. The tank belongs to the regulator, even when empty. */
export function breathe(s: Swimmer, v: Vitals, skills: Skills, kit: GearEffects, demand: Demand, time: number, work: Exertion) {
  if (demand === 1) {
    v.health = v.stamina = 1
    v.air = v.airFull
    v.hurt = v.out = v.bled = undefined
    return
  }
  if (v.out) return
  const swimming = !s.passage && (s.mode === 'surface' || s.mode === 'underwater')
  const under = swimming && s.mode === 'underwater'
  const effort = s.passage ? 0 : s.effort
  const cost = effort * (swimming ? kit.effort : 1)
  const push = swimming ? cost * (0.18 + work.against * 1.5) + (work.treading ? 0.6 : 0) : 0
  const sprint = work.fast ? cost * 1.45 : 0
  const recovery = !work.treading && !under && effort < 0.08 ? 1 / 24 : 0
  v.stamina = unit(v.stamina + TICK * (recovery - (push + sprint) * load[demand] / (58 + skills.stamina * 125)))

  const squeeze = under ? pressure(work.depth, s.abilities.maxDepth) : 0
  if (swimming && !under && v.flooded === 'tube') {
    // Lift the face for a breath before there is any risk of going out.
    if (v.air < 4) delete v.flooded
    else v.air -= TICK
  } else if ((under || (swimming && v.holding)) && !v.sharing && !(s.activity === 'scuba' && (v.tank ?? 0) > 0)) {
    const panic = unit(1 - v.air / (v.airFull * 0.32)) * (1 - skills.calm)
    const drain = 1 + cost * 0.5 + sprint * 0.45 + push * 0.35 + work.depth * 0.009 + squeeze * 1.6 + panic * 0.35
    v.air = Math.max(0, v.air - TICK * drain)
  } else {
    v.air = Math.min(v.airFull, v.air + TICK * v.airFull / (13 + 6 * effort + 7 * (1 - v.stamina)))
  }

  if (squeeze > 0.4) {
    v.health = unit(v.health - TICK * (squeeze - 0.4) * load[demand] * 0.024)
  } else if (v.health > 0 && !under && (!swimming || recovery > 0) && time - (v.hurt?.at ?? -Infinity) > 6) {
    v.health = unit(v.health + TICK / (swimming ? 240 : 95))
  }
  if (!v.air || !v.health) {
    const by = !v.air ? 'breath' : squeeze > 0.4 ? 'pressure' : v.hurt?.by ?? 'injury'
    v.out = { at: time, by }
  }
}

export function revive(v: Vitals) {
  v.out = v.hurt = v.bled = undefined
  v.health = Math.max(0.75, v.health)
  v.stamina = 1
  v.air = v.airFull
  if (v.heat !== undefined) v.heat = Math.max(0.7, v.heat)
}
