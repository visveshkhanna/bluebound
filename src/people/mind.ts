import type { Creature, Swimmer, Vec3, World } from '../sim/types'
import type { Chance } from './chance'
import type { Gesture } from './manner'

const { hypot, max, min } = Math

/** What someone is like, each from 0 to 1. */
export interface Temper {
  /** Shy at 0. */
  bold: number
  sporty: number
  sleepy: number
}

export type Wonder = 'leap' | 'whale' | 'dolphin' | 'lion' | 'turtle' | 'ray' | 'boat' | 'surfer'

/** Something worth looking at, where it is now. */
export interface Interest extends Vec3 {
  id: string
  kind: Wonder
}

/** How far off each is noticed, in metres, how much it is worth, and how many seconds it holds someone. */
const WONDERS: Readonly<Record<Wonder, { range: number; worth: number; lasts: number; again: number }>> = {
  leap: { range: 1500, worth: 1, lasts: 9, again: 25 },
  whale: { range: 600, worth: 0.8, lasts: 10, again: 90 },
  dolphin: { range: 350, worth: 0.75, lasts: 9, again: 90 },
  turtle: { range: 13, worth: 0.75, lasts: 9, again: 60 },
  ray: { range: 8, worth: 0.6, lasts: 6, again: 60 },
  lion: { range: 45, worth: 0.35, lasts: 7, again: 110 },
  surfer: { range: 110, worth: 0.45, lasts: 8, again: 40 },
  boat: { range: 90, worth: 0.3, lasts: 6, again: 70 },
}

/** What holds someone's attention, on top of whatever else they are doing. */
export interface Heed {
  /** Id of the swimmer or interest. */
  of: string
  kind: 'glance' | 'greet' | 'chat' | 'watch'
  from: number
  until: number
  gesture?: Gesture | undefined
  /** World time at which the gesture ends, while the look goes on. */
  rest: number
}

export interface Mind {
  temper: Temper
  /** 0 to 1. Spent by swimming and running, regained by resting. */
  energy: number
  heed: Heed | undefined
  /** World time of the next idle look at the same player. */
  nextGlance: number
  nextLook: number
  /** World time of the last greeting, and since when a player has stood close. */
  greeted: number
  beside: number
  /** World times at which each interest was last enjoyed. */
  seen: Record<string, number>
}

export function createMind(chance: Chance): Mind {
  return {
    temper: { bold: chance.next(), sporty: chance.next(), sleepy: chance.next() },
    energy: chance.between(0.6, 1),
    heed: undefined, nextGlance: chance.between(0, 4), nextLook: chance.between(0, 2), greeted: -Infinity, beside: 0, seen: {},
  }
}

/** What the crowd knows of the person whose mind it is. */
export interface Situation {
  x: number
  z: number
  /** Lying with closed eyes, or face down in the water. */
  blind: boolean
  /** Swimming or wading, close to what lives there. */
  wet: boolean
  /** Hands and feet are free for more than a look. */
  free: boolean
}

/** Seconds of sprinting, of easy swimming and of rest that empty or fill a body. */
const SPENT = { sprint: 70, easy: 420, rest: 130 }

export function tire(mind: Mind, effort: 'sprint' | 'easy' | 'rest' | 'none', dt: number): void {
  const { sporty } = mind.temper
  if (effort === 'rest') mind.energy = min(1, mind.energy + dt / SPENT.rest)
  else if (effort !== 'none') mind.energy = max(0, mind.energy - dt / (SPENT[effort] * (0.6 + 0.8 * sporty)))
}

const STILL = 0.3
/** Metres at which a stranger is noticed, greeted, and too close to ignore. */
const NEAR = { seen: 7, greeted: 3.4, close: 2.3 }

/** How someone takes a player who comes near. Returns a new reaction, if there is one. */
export function meet(mind: Mind, me: Situation, guest: Readonly<Swimmer>, time: number, chance: Chance): Heed | undefined {
  const { bold } = mind.temper
  const d = hypot(guest.position.x - me.x, guest.position.z - me.z)
  const still = hypot(guest.velocity.x, guest.velocity.z) < STILL
  if (d > NEAR.close || !still) mind.beside = 0
  else mind.beside ||= time
  if (d > NEAR.seen || me.blind) return undefined
  const look = (kind: Heed['kind'], lasts: number, gesture?: Gesture, held = 0): Heed => ({ of: guest.id, kind, from: time, until: time + lasts, gesture, rest: time + held })
  const settled = time - mind.beside
  if (mind.beside && settled > 1.6 + 2.5 * (1 - bold) && time - mind.greeted > 22 && me.free) {
    mind.greeted = time
    return look('chat', 3.5 + 5 * bold, bold > 0.45 ? 'hail' : 'nod', bold > 0.45 ? 1.9 : 1.2)
  }
  if (d < NEAR.greeted && time - mind.greeted > 100 && me.free) {
    mind.greeted = time
    const gesture = chance.weigh({ hail: 0.3 + 2.4 * bold, nod: 1.8, none: 2.6 * (1 - bold) })
    return look('greet', chance.between(1.8, 3.4), gesture === 'none' ? undefined : gesture, gesture === 'hail' ? 2.1 : 1.2)
  }
  if (time > mind.nextGlance) {
    const lasts = chance.between(0.9, 1.8) + 1.6 * bold
    mind.nextGlance = time + lasts + chance.between(5, 15) + 5 * (1 - bold)
    return look('glance', lasts)
  }
  return undefined
}

/** Picks the best thing in view that is still new enough to watch. */
export function wonder(mind: Mind, me: Situation, all: readonly Interest[], time: number, chance: Chance): Interest | undefined {
  if (time < mind.nextLook) return undefined
  mind.nextLook = time + chance.between(0.5, 1.6)
  if (me.blind) return undefined
  let best: Interest | undefined
  let most = 0
  for (const it of all) {
    const { range, worth, again } = WONDERS[it.kind]
    const d = hypot(it.x - me.x, it.z - me.z)
    if (d > range || (it.kind === 'turtle' && !me.wet && d > 9) || time - (mind.seen[key(it)] ?? -Infinity) < again) continue
    const value = worth * (1 - 0.5 * (d / range))
    if (value > most) [best, most] = [it, value]
  }
  return best && chance.next() < 0.25 + 0.75 * most ? best : undefined
}

/** A leap is news even to someone who has just watched the same whale breathe. */
const key = (it: Interest) => (it.kind === 'leap' ? `${it.id} leap` : it.id)

/** Starts watching something. The one who found it points it out; those who are told look up after a moment. */
export function watch(mind: Mind, it: Interest, time: number, found: boolean, me: Situation, chance: Chance): Heed {
  const { worth, lasts } = WONDERS[it.kind]
  mind.seen[key(it)] = time
  const from = found ? time : time + chance.between(0.4, 1.5)
  let gesture: Gesture | 'none' = 'none'
  if (me.free && found && worth * (0.5 + mind.temper.bold) > 0.55) gesture = 'point'
  else if (me.free && worth >= 0.75 && it.kind !== 'turtle') gesture = chance.weigh({ shade: 2, film: 0.8 + mind.temper.bold, none: 2 })
  const span = lasts * chance.between(0.7, 1.4)
  return { of: it.id, kind: 'watch', from, until: from + span, gesture: gesture === 'none' ? undefined : gesture, rest: from + (gesture === 'point' ? chance.between(2.2, 4) : span * chance.between(0.5, 0.95)) }
}

/** Where to step so that a walker who is about to bump into someone passes them, or nothing. */
export function aside(x: number, z: number, guest: Readonly<Swimmer>): { x: number; z: number } | undefined {
  const { position: p, velocity: v } = guest
  const speed = hypot(v.x, v.z)
  if (speed < 0.5) return undefined
  const rx = x - p.x
  const rz = z - p.z
  const ahead = (rx * v.x + rz * v.z) / speed
  if (ahead < 0.2 || ahead > 1.1 + speed * 0.9) return undefined
  const off = (rx * v.z - rz * v.x) / speed
  if (Math.abs(off) > 0.62) return undefined
  const way = off < 0 ? -1 : 1
  const step = 0.8 - way * off
  return { x: x + (way * v.z * step) / speed, z: z - (way * v.x * step) / speed }
}

const KINDS: readonly (readonly [RegExp, Wonder])[] = [
  [/whale(?! shark)|humpback/i, 'whale'], [/dolphin|spinner/i, 'dolphin'], [/turtle|honu/i, 'turtle'], [/sea ?lion/i, 'lion'], [/\bray\b|stingray/i, 'ray'],
]

/** What an animal is to someone on the beach, if it can be seen from there at all. */
function wonderOf(species: string, y: number): Wonder | undefined {
  const kind = KINDS.find(([test]) => test.test(species))?.[1]
  if (kind === 'whale' || kind === 'dolphin') return y > 0.9 ? 'leap' : y > -2.2 ? kind : undefined
  return kind
}

const near = (c: Creature) => c.position.y > -6

/** Boats under way, surfers and animals, added to `out`. */
export function interestsOf(world: World, out: Interest[]): void {
  world.boats?.forEach((b, i) => {
    if (Math.abs(b.speed) > 1.2) out.push({ id: `boat ${i}`, kind: 'boat', x: b.x, y: 1.2, z: b.z })
  })
  world.crafts?.forEach((c, i) => {
    if (c.kind === 'sail' && c.rider && Math.hypot(c.vx, c.vz) > 0.8) out.push({ id: `craft ${i}`, kind: 'boat', x: c.x, y: 2, z: c.z })
  })
  for (const id in world.creatures) {
    const c = world.creatures[id]!
    const kind = near(c) ? wonderOf(c.species, c.position.y) : undefined
    if (kind) out.push({ id, kind, ...c.position })
  }
  for (const id in world.swimmers) {
    const s = world.swimmers[id]!
    if (s.ride?.phase === 'stand') out.push({ id, kind: 'surfer', x: s.position.x, y: s.position.y + 1, z: s.position.z })
  }
}
