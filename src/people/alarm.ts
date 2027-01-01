import { TRAITS, type Traits } from '../life/traits'
import type { Creature, Vec3 } from '../sim/types'
import type { Chance } from './chance'

const { hypot } = Math

/** How dangerous a kind of animal is, from 0 to 5. */
export type DangerOf = (species: string) => number

export const dangerOf: DangerOf = (species) => (TRAITS as Readonly<Record<string, Traits>>)[species]?.danger ?? 0

/** From this much danger on, people leave the water. */
const FEARED = 3
/** Metres below the surface that can be seen into from above. */
const SEEN = 4.5
/** Metres from someone in the water, or from the sand, at which the most dangerous animals are a threat. */
const CLOSE = { swimmer: 55, shore: 45 }
/** Seconds without a sign of it before it is safe again, and that the all-clear lasts. */
const WAIT = 55
const CLEAR = 9

/** Someone who might see it first. */
export interface Lookout {
  id: string
  x: number
  z: number
  wet: boolean
  guard: boolean
}

export interface Threat extends Vec3 {
  id: string
}

/** Keeps watch for dangerous animals, and remembers the last one seen until the water is safe. */
export class Alarm {
  phase: 'calm' | 'alarm' | 'clear' = 'calm'
  /** World time at which the phase began. */
  since = -Infinity
  /** Where it was last seen. */
  threat: Threat | undefined
  /** World time of the last sign of it. */
  private last = -Infinity
  private lurking = 0

  /** Looks at the water for `dt` seconds. Returns who has just noticed something, if anyone has. */
  look(
    time: number, dt: number, creatures: Readonly<Record<string, Creature>> | undefined, danger: DangerOf,
    lookouts: readonly Lookout[], toShore: (x: number, z: number) => number, chance: Chance,
  ): string | undefined {
    const threat = this.nearest(creatures, danger, lookouts, toShore)
    if (this.phase !== 'calm') {
      if (threat) {
        this.last = time
        this.threat = { id: threat.id, ...threat.position }
        if (this.phase === 'clear') {
          this.phase = 'alarm'
          this.since = time
        }
      } else if (this.phase === 'alarm' && time - this.last > WAIT) {
        this.phase = 'clear'
        this.since = time
      } else if (this.phase === 'clear' && time - this.since > CLEAR) {
        this.phase = 'calm'
        this.since = time
        this.threat = undefined
      }
      return undefined
    }
    if (!threat) {
      this.lurking = 0
      return undefined
    }
    this.lurking += dt
    const by = this.noticer(threat, lookouts, dt, chance)
    if (by === undefined) return undefined
    this.phase = 'alarm'
    this.since = this.last = time
    this.lurking = 0
    this.threat = { id: threat.id, ...threat.position }
    return by
  }

  private nearest(creatures: Readonly<Record<string, Creature>> | undefined, danger: DangerOf, people: readonly Lookout[], toShore: (x: number, z: number) => number): Creature | undefined {
    let best: Creature | undefined
    let least = Infinity
    for (const id in creatures) {
      const c = creatures[id]!
      const { x, y, z } = c.position
      const deadly = danger(c.species)
      if (y < -SEEN || deadly < FEARED) continue
      const near = (deadly - FEARED + 1) / 3
      for (const p of people) {
        const d = p.wet ? hypot(p.x - x, p.z - z) : Infinity
        if (d < CLOSE.swimmer * near && d < least) [best, least] = [c, d]
      }
      if (!best && toShore(x, z) > -CLOSE.shore * near) best = c
    }
    return best
  }

  private noticer(threat: Creature, people: readonly Lookout[], dt: number, chance: Chance): string | undefined {
    const { x, y, z } = threat.position
    const fin = y > -1.3
    let first: Lookout | undefined
    let least = Infinity
    for (const p of people) {
      const d = hypot(p.x - x, p.z - z)
      const odds = p.guard ? (d < 150 ? (fin ? 0.5 : 0.16) : 0) : p.wet ? (d < 16 ? 0.35 : 0) : d < 65 && fin ? 0.035 : 0
      if (chance.next() < odds * dt) return p.id
      if (d < least) [first, least] = [p, d]
    }
    // Something that stays close among people is always seen in the end.
    return this.lurking > 12 && least < 60 ? first?.id : undefined
  }
}
