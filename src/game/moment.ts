import type { Boat } from '../sim/boat'
import { CRAFTS, type Craft } from '../sim/craft'
import type { Day } from '../sim/day'
import { brief, keeping } from './keeping'
import { layer } from '../sim/step'
import type { Activity, Environment, Stroke, Swimmer, World } from '../sim/types'

/** One moment of a swim, as plain data, to carry on from in another page or on another day. Times of the world count from it. */
export interface Moment {
  version: 1
  /** Milliseconds since 1970. */
  at: number
  site: string
  entry: string
  activity: Activity
  sea: number
  sky: number
  month: number
  day: Day
  view: { yaw: number; pitch: number; person: 'third' | 'first'; torch: boolean; stroke: Stroke }
  swimmer: Swimmer
  boats: Boat[]
  crafts: Craft[]
  /** What each part of the game keeps, by its name. */
  parts: Record<string, unknown>
}

const KEY = 'bluebound.moment'
const GENERATION = 'bluebound.generation'
export let profileGeneration = ''
export function useGeneration(stamp: string) {
  if (stamp !== profileGeneration) held = undefined
  profileGeneration = stamp
}
/** The last one written by this page, for when storage is blocked or full. */
let held: string | undefined

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const sane = (v: unknown, deep = 6): boolean =>
  typeof v === 'number' ? Number.isFinite(v) && Math.abs(v) < 1e7 : typeof v === 'string' ? v.length < 200 : typeof v === 'boolean' || v === undefined ||
    (deep > 0 && v !== null && typeof v === 'object' && Object.values(v).every((each) => sane(each, deep - 1)))
const numbers = (v: unknown, ...keys: string[]): boolean => object(v) && keys.every((k) => typeof v[k] === 'number')

/** Takes over whatever `from` has of the same kind as `to` already holds. */
export function adopt<T extends object>(to: T, from: unknown): T {
  if (!object(from)) return to
  for (const k of Object.keys(to) as (keyof T & string)[]) {
    const v = from[k]
    if (typeof v === typeof to[k] && v !== null && typeof v !== 'object' && sane(v)) to[k] = v as T[typeof k]
  }
  return to
}

export function readMoment(raw: unknown): Moment | undefined {
  if (!object(raw) || raw.version !== 1 || !object(raw.swimmer) || !object(raw.parts)) return
  const { swimmer: s, view, day, boats, crafts } = raw as unknown as Moment
  const fits = [raw.site, raw.entry, raw.activity].every((v) => typeof v === 'string') && numbers(raw, 'at', 'sea', 'sky', 'month') &&
    numbers(day, 'hour', 'speed') && numbers(view, 'yaw', 'pitch') && numbers(s, 'yaw', 'pitch', 'prone', 'phase', 'effort', 'immersion') &&
    numbers(s.position, 'x', 'y', 'z') && numbers(s.velocity, 'x', 'y', 'z') && ['walk', 'wade', 'surface', 'underwater'].includes(s.mode) &&
    (!s.vitals || numbers(s.vitals, 'health', 'air', 'airFull', 'stamina')) &&
    Array.isArray(boats) && boats.every((b) => numbers(b, 'x', 'y', 'z', 'yaw', 'speed')) &&
    Array.isArray(crafts) && (!crafts.length || crafts.length === CRAFTS.length) && crafts.every((c, i) => c.kind === CRAFTS[i] && numbers(c, 'x', 'y', 'z', 'yaw', 'roll', 'vx', 'vz')) &&
    (!s.passage || (numbers(s.passage, 'boat', 'elapsed') && !!boats[s.passage.boat])) &&
    (!s.tube || numbers(s.tube, 'metres', 'spin', 'look')) &&
    (!s.crew || (numbers(s.crew, 'craft', 'elapsed', 'wobble') && crafts[s.crew.craft]?.kind === s.crew.kind))
  const { at, parts, ...rest } = raw
  return fits && sane(rest) ? (raw as unknown as Moment) : undefined
}

/** Where notes go: for good, or until this tab closes. */
const notes = {
  read(key: string): string | null {
    if (keeping() === 'guest') return brief.read(key)
    return (keeping() === 'settings' ? brief.read(key) : null) ?? localStorage.getItem(key)
  },
  write(key: string, text: string) {
    if (keeping() === 'all') localStorage.setItem(key, text)
    else brief.write(key, text)
  },
}

export function lastMoment(): Moment | undefined {
  try {
    let serialized = held
    let marker: string | null = null
    try {
      marker = notes.read(GENERATION)
      serialized ??= notes.read(KEY) ?? undefined
    } catch {}
    if (marker !== null && marker !== profileGeneration) return
    const saved = JSON.parse(serialized ?? 'null')
    if (saved?.generation !== undefined && saved.generation !== profileGeneration) return
    return readMoment(saved)
  } catch {
    return undefined
  }
}

/** Written at once, so that it is done even while the page is being closed. */
export function keepMoment(moment: Moment, generation = profileGeneration): void {
  if (generation !== profileGeneration) return
  held = JSON.stringify({ ...moment, generation })
  try {
    const marker = notes.read(GENERATION)
    if (marker !== null && marker !== generation) return
    notes.write(KEY, held)
  } catch {
    // It then lasts for as long as the page does.
  }
}

/** Forgets what is only kept for this tab, as when everything is to be kept again. */
export function dropBrief(): void {
  held = undefined
  brief.remove(KEY)
  brief.remove(GENERATION)
}

export function forgetMoment(): void {
  held = undefined
  try {
    brief.remove(KEY)
    brief.remove(GENERATION)
    if (keeping() === 'guest') return brief.write(GENERATION, profileGeneration)
    localStorage.removeItem(KEY)
    localStorage.setItem(GENERATION, profileGeneration)
  } catch {
    // Nothing was kept there either.
  }
}

/** The bodies and boats as they are now. A ride on a wave cannot be taken up again, and is left out. */
export function bodiesOf(world: World, me: string): Pick<Moment, 'swimmer' | 'boats' | 'crafts' | 'day'> {
  const { time } = world
  const { ride, abilities, own, legs, ...rest } = world.swimmers[me]!
  const swimmer = structuredClone(rest) as Swimmer
  const v = swimmer.vitals
  if (v?.hurt) v.hurt.at -= time
  if (v?.out) v.out.at -= time
  if (v?.bled !== undefined) v.bled -= time
  return {
    swimmer, day: { ...world.day },
    boats: (world.boats ?? []).map(({ splash, ...b }) => structuredClone(b)),
    crafts: (world.crafts ?? []).slice(0, CRAFTS.length).map(({ splash, gybed, ...c }) => structuredClone(c)),
  }
}

/** Puts the bodies and boats of a moment into a world made anew. */
export function putBack(world: World, me: string, { swimmer, boats, crafts, day }: Moment, env: Environment): void {
  world.day.speed = day.speed
  const s = world.swimmers[me]!
  const { height } = s
  // A place may begin aboard a boat.
  Object.assign(s, { passage: undefined, crew: undefined, haul: undefined, ride: undefined }, structuredClone(swimmer), { id: me, height })
  if (s.vitals) delete s.vitals.holding
  world.boats?.forEach((b, i) => Object.assign(b, { pilot: undefined }, boats[i]))
  // Other people keep theirs further on in the list.
  if (crafts.length) (world.crafts ??= []).splice(0, CRAFTS.length, ...structuredClone(crafts))
  for (const c of world.crafts?.slice(0, CRAFTS.length) ?? []) if (c.rider !== me || !s.crew) c.rider = undefined
  if (s.passage || s.crew || s.haul || s.tube) return
  // The sea floor of a place may have been surveyed anew since.
  const { position: p } = s
  const { terrain, sea } = layer(env, p)
  const floor = terrain.heightAt(p.x, p.z) + 0.18 * s.prone
  p.y = Math.max(p.y, floor)
  if (s.mode === 'surface') p.y = Math.max(floor, sea.level - 0.17)
}
