import type { GearEffects } from '../game/gear'
import type { Demand } from '../ui/settings'
import { TICK, type Environment, type Swimmer, type Vec3, type Vitals } from './types'
import type { SiteInfo } from '../site/site'
import type { Body } from '../site/waters'
import { injure } from './vitals'
import { offshore } from './currents'

export function jellySeason(epochDays: number) {
  // Mean lunar month from the full moon on 21 January 2000.
  const phase = (epochDays - 10977.196) % 29.53059
  return phase >= 8 && phase < 11
}

interface Jelly extends Vec3 {
  homeX: number
  homeZ: number
}

export function jellies({ jellyfish: first }: Pick<SiteInfo, 'jellyfish'>, epochDays: number): Jelly[] {
  if (!first || !jellySeason(epochDays)) return []
  return Array.from({ length: 5 }, (_, i) => {
    const x = first.x + i * 2 + 1.8 * Math.sin(i * 4)
    const z = first.z + i * first.row + Math.sin(i * 6)
    return { x, y: -0.5, z, homeX: x, homeZ: z }
  })
}

export function drift(jellies: Jelly[], env: Environment, time: number) {
  for (let i = 0; i < jellies.length; i++) {
    const j = jellies[i]!
    j.x = j.homeX + 0.6 * Math.sin(time * 0.19 + i)
    j.z = j.homeZ + 0.4 * Math.cos(time * 0.26 + i)
    const floor = env.terrain.heightAt(j.x, j.z)
    const level = env.sea.height(j.x, j.z, time, floor)
    j.y = Math.max(floor + 0.25, level - 0.55 + 0.18 * Math.sin(time * 1.7 + i))
    if (j.y > level - 0.1) j.y = floor - 1
  }
}

/** Water below this, in degrees Celsius, chills a swimmer without a suit. */
export const CHILLY = 21

export function exposure() {
  return { cold: 0, reef: 0, wash: 0, jelly: 0, tumble: 0, nextHit: 0, nextRip: 0 }
}

interface Water {
  running?: boolean
  shoreBreak?: boolean | undefined
  /** Reef and urchins grow in the sea only. */
  body?: Body
  /** Degrees Celsius around the swimmer. */
  warmth?: number
  floor: number
  surface: number
  flow: { x: number; z: number }
  broken: number
  jellies: Vec3[]
  sea: Environment['sea']
}

export function hazards(
  state: ReturnType<typeof exposure>, s: Swimmer, v: Vitals, kit: GearEffects,
  demand: Demand, time: number, water: Water,
): string | undefined {
  const { shoreBreak, body = 'sea', warmth = 25, floor, surface, flow, broken, jellies, sea } = water
  const { x, y, z } = s.position
  const still = sea.level - floor
  const wet = demand > 1 && !s.passage && !s.crew && s.mode !== 'walk'
  const cold = wet && warmth < CHILLY && kit.warmth < 0.8
  const reef = wet && body === 'sea' && !s.gear?.fins && still > 0.25 && y - floor < 1.2 && broken > 0.52
  const wash = wet && shoreBreak && s.mode === 'wade' && still > 0.1
  if (wash && time < state.tumble) {
    // The torso rolls forward about the hips, then the swimmer finds their feet again.
    const fall = 0.82 * Math.sin(Math.PI * (state.tumble - time) / 1.2)
    if (fall > s.prone) {
      s.position.y += (fall - s.prone) * s.height * 0.55
      s.prone = fall
    }
  }
  let distance = Infinity
  if (wet) for (const j of jellies) {
    if (j.y < floor - 0.4) continue
    distance = Math.min(distance, Math.hypot(x - j.x, z - j.z, s.prone * (y - j.y)))
  }
  const warnCold = cold && state.cold < 60
  state.cold = cold ? state.cold + TICK * (1 - kit.warmth) * (1 + Math.max(0, 18 - warmth) / 12) : Math.max(0, state.cold - TICK * 4)
  state.reef = reef && water.running ? state.reef + TICK : 0
  state.wash = wash ? state.wash + TICK : 0
  state.jelly = distance < 4 ? state.jelly + TICK : 0
  v.unsafe = state.jelly > 0 ? 'jellyfish' : state.wash > 0 || time < state.tumble ? 'shore break' : state.reef > 0 && 'reef'
  if (!wet) return
  if (state.jelly === TICK) return 'Box jellyfish nearby. Give them room.'
  if (state.wash === TICK) return 'Heavy shore break. Watch the next set.'
  if (state.reef === TICK) return 'Sharp reef and urchins. Walk slowly or wear fins.'
  if (warnCold && state.cold >= 60) return 'Getting cold. Warm up ashore or try a wetsuit.'
  if (sea.rip && time >= state.nextRip && offshore(sea.rip, x, y, z, time, floor, sea.level) > 0.24) {
    state.nextRip = time + 45
    return 'Rip current. Swim across it to leave the flow.'
  }
  if (time < state.nextHit) return
  if (state.wash > 1 && surface - sea.level > 0.22 && Math.hypot(flow.x, flow.z) > 0.65) {
    s.velocity.x += 3 * flow.x
    s.velocity.z += 3 * flow.z
    s.velocity.y = 2
    s.grounded = false
    state.tumble = time + 1.2
    injure(v, 0.06, 'shore break', time, demand)
    state.nextHit = time + 12
    return 'The wave swept you off your feet.'
  }
  if (state.jelly > 0.9 && distance < 0.62) {
    injure(v, 0.1, 'box jellyfish', time, demand)
    state.nextHit = time + 12
    return 'A jellyfish sting. Move away from the tentacles.'
  }
  if (state.reef > 1 && s.grounded && s.effort > 0.25) {
    const spines = broken > 0.75 && still > 0.8
    injure(v, spines ? 0.065 : 0.035, spines ? 'urchin' : 'sharp rock', time, demand, true)
    state.nextHit = time + 9
    return spines ? 'Urchin spines. Swim clear of the bottom.' : 'You scraped a foot on the rocks.'
  }
  if (cold && state.cold > 105) {
    v.stamina = Math.max(0, v.stamina - 0.12)
    injure(v, 0.035, 'cold', time, demand)
    state.nextHit = time + 24
    return 'The cold is tiring you out. Head back to shore.'
  }
}
