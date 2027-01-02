import { SOME_DAY, type Day } from './day'
import type { Environment, Terrain, Vec3, World } from './types'

/**
 * The tide as tide tables work it out: a sum of waves, each raised by one rhythm of the moon or the sun. Their heights
 * and delays at a place are measured. The ones here are NOAA's harmonic constants, which are in the public domain,
 * except those of Vernadsky, which are our own fit to ten years of its hourly readings, as the University of Hawaii Sea
 * Level Center publishes them.
 */

const { PI, sin, cos, min, max, floor } = Math
const RAD = PI / 180

/** Degrees at a moment: hour angle of the mean sun, longitude of the moon, of the sun, and of the moon's perigee. */
interface Sky {
  t: number
  s: number
  h: number
  p: number
}
/** Share of its usual height, and degrees it runs ahead, by the longitude of the moon's node. */
type Node = [even: number, height: number, ahead: number]
const LUNAR: Node = [1, -0.037, -2.1]
const DIURNAL: Node = [1.009, 0.187, 10.8]
const SOLAR: Node = [1, 0, 0]

const PARTS = {
  M2: { at: ({ t, s, h }: Sky) => 2 * (t - s + h), node: LUNAR },
  S2: { at: ({ t }: Sky) => 2 * t, node: SOLAR },
  N2: { at: ({ t, s, h, p }: Sky) => 2 * t - 3 * s + 2 * h + p, node: LUNAR },
  NU2: { at: ({ t, s, h, p }: Sky) => 2 * t - 3 * s + 4 * h - p, node: LUNAR },
  K2: { at: ({ t, h }: Sky) => 2 * (t + h), node: [1.024, 0.286, -17.7] as Node },
  K1: { at: ({ t, h }: Sky) => t + h + 90, node: [1.006, 0.115, -8.9] as Node },
  O1: { at: ({ t, s, h }: Sky) => t - 2 * s + h + 270, node: DIURNAL },
  P1: { at: ({ t, h }: Sky) => t - h + 270, node: SOLAR },
  Q1: { at: ({ t, s, h, p }: Sky) => t - 3 * s + h + p + 270, node: DIURNAL },
  MF: { at: ({ s }: Sky) => 2 * s, node: [1.043, 0.414, -23.7] as Node },
  SA: { at: ({ h }: Sky) => h, node: SOLAR },
  SSA: { at: ({ h }: Sky) => 2 * h, node: SOLAR },
}

export interface Tide {
  /** Hours that clocks here are ahead of Greenwich. Summer time is left out, as in tide tables. */
  zone: number
  /** Metres, and degrees behind the sky over Greenwich. */
  parts: [part: keyof typeof PARTS, height: number, behind: number][]
  /** For a bay that goes by the gauge of a harbour: how much of its range, and how many hours sooner. */
  scale?: number
  sooner?: number
  /** What the gauge is called. */
  gauge: string
  /** Set where it is put together from ports nearby, so that the times are a guess. */
  approximate?: true
}

const HONOLULU: Tide['parts'] = [
  ['M2', 0.171, 59.4], ['K1', 0.149, 226.8], ['O1', 0.081, 215.9], ['S2', 0.056, 54.7], ['SA', 0.048, 177.7],
  ['P1', 0.045, 224.9], ['N2', 0.033, 48.8], ['K2', 0.016, 45.7], ['Q1', 0.014, 209.6],
]

const tides: Record<string, Tide> = {
  'hanauma-bay': { gauge: 'Honolulu', zone: -10, sooner: 0.87, parts: HONOLULU },
  'waimea-bay': { gauge: 'Honolulu', zone: -10, scale: 0.8, sooner: 1.55, parts: HONOLULU },
  'la-jolla': {
    gauge: 'La Jolla', zone: -8,
    parts: [
      ['M2', 0.5, 142], ['K1', 0.332, 207], ['O1', 0.213, 191.8], ['S2', 0.204, 138.6], ['N2', 0.117, 121.7], ['P1', 0.105, 203.1],
      ['SA', 0.079, 175.7], ['K2', 0.058, 130.4], ['Q1', 0.038, 184.4], ['NU2', 0.023, 126.5], ['SSA', 0.016, 261],
    ],
  },
  'trunk-bay': {
    gauge: 'Hawksnest Beach', zone: -4,
    parts: [
      ['M2', 0.121, 16], ['K1', 0.076, 211.8], ['SA', 0.06, 191.6], ['O1', 0.058, 211.5], ['N2', 0.029, 0.5], ['P1', 0.025, 211.8],
      ['S2', 0.022, 46.3], ['MF', 0.015, 358.6], ['SSA', 0.014, 53.2], ['Q1', 0.011, 211.3],
    ],
  },
  // No gauge has stood in Andvord Bay for long. This one is 95 km down the same coast.
  'neko-harbour': {
    gauge: 'Vernadsky', zone: -3,
    parts: [
      ['K1', 0.314, 81.9], ['O1', 0.286, 69.4], ['M2', 0.179, 287.6], ['S2', 0.173, 33.2], ['P1', 0.103, 79.9], ['Q1', 0.065, 59.7],
      ['K2', 0.048, 35.6], ['SSA', 0.035, 146.2], ['N2', 0.026, 159.6], ['MF', 0.02, 200.5], ['SA', 0.019, 25.3],
    ],
  },
}

/** The tide of a place, or nothing where the water stands still. */
export const tideOf = (site: string | { id: string; tide?: Tide }): Tide | undefined => (typeof site === 'string' ? tides[site] : site.tide ?? tides[site.id])

/** Height of the sea above its mean level, in metres. */
export function levelAt({ zone, parts, scale = 1, sooner = 0 }: Tide, { hour, date = SOME_DAY }: Pick<Day, 'hour' | 'date'>): number {
  const hours = date * 24 + hour - zone + sooner
  // Julian centuries since the start of 2000.
  const c = (hours / 24 - 10957.5) / 36525
  const sky: Sky = {
    t: (hours - floor(hours / 24) * 24) * 15,
    s: 218.3164 + 481267.8812 * c,
    h: 280.4665 + 36000.7698 * c,
    p: 83.3532 + 4069.0137 * c,
  }
  const node = (125.0445 - 1934.1363 * c) * RAD
  let level = 0
  for (const [name, height, behind] of parts) {
    const { at, node: [even, more, ahead] } = PARTS[name]
    level += height * (even + more * cos(node)) * cos((at(sky) + ahead * sin(node) - behind) * RAD)
  }
  return level * scale
}

/** About the lowest and the highest that the sea ever gets, either side of the mean. */
export const reachOf = ({ parts, scale = 1 }: Tide): number => 0.82 * scale * parts.reduce((sum, [, height]) => sum + height, 0)

/** A high or low water. */
export interface Turn {
  /** Hours from the moment asked about. */
  in: number
  hour: number
  level: number
  high: boolean
}

const later = (day: Pick<Day, 'hour' | 'date'>, hours: number) => ({ hour: day.hour + hours, date: day.date })
const clock = (hour: number) => ((hour % 24) + 24) % 24

/** The turns of the tide over the next `hours`. */
export function turnsAfter(tide: Tide, day: Pick<Day, 'hour' | 'date'>, hours = 30): Turn[] {
  const at = (h: number) => levelAt(tide, later(day, h))
  const STEP = 0.25
  const turns: Turn[] = []
  let [a, b] = [at(-STEP), at(0)]
  for (let h = STEP; h <= hours + STEP; h += STEP) {
    const c = at(h)
    if (b > a !== c > b) {
      const mid = h - STEP + (STEP * (a - c)) / (2 * (a - 2 * b + c))
      const last = turns.at(-1)
      // Two turns a hair apart are one long stand of the tide.
      if (mid > 0 && mid <= hours) {
        if (last && Math.abs(last.level - at(mid)) < 0.012) turns.pop()
        else turns.push({ in: mid, hour: clock(day.hour + mid), level: at(mid), high: b > a })
      }
    }
    a = b
    b = c
  }
  return turns
}

/** Metres an hour, rising if positive. */
export const trend = (tide: Tide, day: Pick<Day, 'hour' | 'date'>): number => (levelAt(tide, later(day, 0.1)) - levelAt(tide, later(day, -0.1))) / 0.2

/** Metres an hour at which the sun and the air dry the shore. */
const DRYING = 0.22
/** Height up to which the shore is still wet from the last high water. */
export function dampAt(tide: Tide, day: Pick<Day, 'hour' | 'date'>): number {
  let damp = -Infinity
  for (let h = 0; h <= 7; h += 0.5) damp = max(damp, levelAt(tide, later(day, -h)) - h * DRYING)
  return damp
}

/** The highest the sea gets on this date. */
export function highestOn(tide: Tide, date = SOME_DAY): number {
  let most = -Infinity
  for (let hour = 0; hour <= 24; hour += 0.5) most = max(most, levelAt(tide, { hour, date }))
  return most
}

/** Most metres in a second by which the sea follows the clock, so that a change of hour is a quick flood or ebb and not a jump. */
const HASTE = 0.12

/** Where the sea stands `seconds` later, if it is at `level` and should be at `goal`. */
export function follow(level: number, goal: number, seconds: number): number {
  const gap = goal - level
  // Eases out, so that the last of it does not stop dead.
  const most = min(HASTE, 0.002 + Math.abs(gap) * 0.9) * seconds
  return Math.abs(gap) <= most ? goal : level + Math.sign(gap) * most
}

/** Moves whatever floats or swims with the water when that goes from one level to another at once. What stands on the ground stays there. */
export const lifted = (terrain: Pick<Terrain, 'heightAt' | 'roofAt'>, from: number, to: number) => (p: Vec3): void => {
  const floor = terrain.heightAt(p.x, p.z)
  if (floor >= from) return
  const y = p.y + (to - from) * min(1, max(0, (p.y - floor) / (from - floor)))
  // Not into the rock over a cave.
  p.y = to > from ? max(p.y, min(y, (terrain.roofAt?.(p.x, p.z) ?? Infinity) - 0.35)) : y
}

/** Brings the sea towards where the tide should have it, by so many seconds, or all the way. */
export function flood(world: World, { tide, sea }: Pick<Environment, 'tide' | 'sea'>, seconds = Infinity): void {
  if (!tide) return
  const goal = levelAt(tide, world.day)
  sea.level = world.tide = world.tide === undefined || seconds === Infinity ? goal : follow(world.tide, goal, seconds)
}
