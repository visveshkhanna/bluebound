import { TICK, type Intent, type Swimmer } from './types'

/** One limb's work: where it stands in its cycle, and how well it was timed. */
interface Limb {
  /** The count of presses last seen. */
  asked: number
  /** Seconds since it began, and how long it takes. */
  since: number
  lasts: number
  /** 0 to 1, how well it was timed. */
  good: number
  /** One press waits for the limb to come free. Seconds by which it was too early. */
  next?: number
  /** Presses that came while the limb was busy. */
  wasted: number
}

/** Arms and legs of someone who times every pull and kick. */
export interface Strokes {
  pull: Limb
  kick: Limb
  /** 0 to 1, how well the last few went together. */
  flow: number
  /** What is being asked of the body, from 0 to 1 and over. */
  work: number
  /** Which arm pulls in freestyle. */
  side: 0 | 1
  /** Counts pulls and kicks, and says how the last one went. */
  done: number
  last: 'good' | 'early' | 'apart'
}

interface Spec {
  lasts: number
  /** When in it the water is pressed, and for how long, in seconds. */
  at: number
  presses: number
  /** Seconds of full swimming that it is worth. */
  worth: number
  from: number
  to: number
}

export type Style = 'crawl' | 'breast' | 'frog' | 'deep'
/** Phases are those of the written poses. */
export const STYLES: Readonly<Record<Style, { pull: Spec; kick: Spec }>> = {
  crawl: {
    pull: { lasts: 0.74, at: 0.36, presses: 0.6, worth: 0.74, from: 0.795, to: 1.295 },
    kick: { lasts: 0.5, at: 0.22, presses: 0.4, worth: 0.33, from: 0, to: 1 },
  },
  breast: {
    pull: { lasts: 0.86, at: 0.36, presses: 0.5, worth: 0.7, from: 0.87, to: 1.5 },
    kick: { lasts: 0.78, at: 0.5, presses: 0.4, worth: 1, from: 0.1, to: 0.65 },
  },
  frog: {
    pull: { lasts: 1.5, at: 0.42, presses: 0.62, worth: 1.15, from: 0.1, to: 1.07 },
    kick: { lasts: 0.85, at: 0.58, presses: 0.45, worth: 1.15, from: 0.6, to: 1.35 },
  },
  deep: {
    pull: { lasts: 1.5, at: 0.42, presses: 0.62, worth: 1, from: 0.1, to: 1.07 },
    kick: { lasts: 0.68, at: 0.32, presses: 0.56, worth: 0.85, from: 0, to: 1 },
  },
}

const { min, max, sin, abs, PI } = Math
const unit = (x: number) => min(1, max(0, x))
const ramp = (a: number, b: number, x: number) => unit((x - a) / (b - a))

export function styleOf(s: Readonly<Pick<Swimmer, 'stroke' | 'mode' | 'activity'>>): Style {
  const under = s.mode === 'underwater'
  if (s.stroke === 'breaststroke') return under ? 'frog' : 'breast'
  return under || s.activity === 'snorkel' ? 'deep' : 'crawl'
}

/** Whether somebody times their own strokes now. A regulator, a scooter and dry land leave nothing to time. */
export const byHand = (s: Readonly<Swimmer>, input: Readonly<Intent> | undefined): boolean =>
  !!input?.byHand && (s.activity === 'swim' || s.activity === 'freedive' || s.activity === 'snorkel') && !s.gear?.scooter

const limb = (asked: number): Limb => ({ asked, since: 99, lasts: 1, good: 0, wasted: 0 })

/** How well a pull or kick goes with what the other limbs are doing. */
function together(style: Style, what: 'pull' | 'kick', { pull, kick }: Strokes): number {
  const other = what === 'pull' ? kick.since : pull.since
  if (style === 'deep') return 1
  // In freestyle a kick steadies the arm that has just gone in.
  if (style === 'crawl') return what === 'pull' ? 1 : 1 - 0.35 * ramp(0.4, 0.7, other)
  // In breaststroke the legs wait for the arms, and the arms for the glide.
  if (what === 'pull') return 0.35 + 0.65 * ramp(0.35, 0.95, other)
  return other > 2.4 ? 0.85 : 0.35 + 0.65 * ramp(0.15, 0.5, other)
}

/** Takes the presses of one tick and moves the limbs on. Returns how hard they push now, where 1 is steady swimming. */
export function strokes(s: Swimmer, input: Readonly<Intent>): number {
  const pulls = input.pulls ?? 0, kicks = input.kicks ?? 0
  const own = (s.own ??= { pull: limb(pulls), kick: limb(kicks), flow: 0.5, work: 0, side: 0, done: 0, last: 'good' })
  const style = styleOf(s)
  const under = s.mode === 'underwater'
  let push = 0
  const gasp = (seconds: number) => {
    if (under && s.vitals) s.vitals.air = max(0, s.vitals.air - seconds)
  }
  for (const what of ['pull', 'kick'] as const) {
    const l = own[what]
    const spec = STYLES[style][what]
    const count = what === 'pull' ? pulls : kicks
    l.since += TICK
    if (count !== l.asked) {
      l.asked = count
      const left = l.lasts - l.since
      if (left <= 0) l.next = 0
      else if (left < l.lasts * 0.5 && l.next === undefined) l.next = left
      else {
        l.wasted++
        own.work += 0.14
        own.flow *= 0.8
        gasp(0.06)
      }
    }
    if (l.next !== undefined && l.since >= l.lasts) {
      // A little early is in time.
      const hurry = 1 - 0.7 * ramp(0.08, 0.34, l.next) - 0.15 * l.wasted
      const fits = together(style, what, own)
      l.good = unit(hurry * fits)
      own.last = hurry < 0.7 ? 'early' : fits < 0.7 ? 'apart' : 'good'
      own.done++
      own.flow += (l.good - own.flow) * 0.35
      own.work += 0.4 * spec.worth * (1 + 1.3 * (1 - l.good))
      gasp(0.3 * (1 - l.good))
      l.since = 0
      l.lasts = spec.lasts
      l.next = undefined
      l.wasted = 0
      if (what === 'pull') own.side = own.side ? 0 : 1
    }
    const t = l.since - spec.at
    if (abs(t) < spec.presses / 2) push += (2 * spec.worth / spec.presses) * (0.25 + 0.75 * l.good) * sin(PI * (t / spec.presses + 0.5)) ** 2
  }
  own.work = min(1.3, own.work * (1 - TICK))
  s.phase = along(STYLES[style].pull, own.pull) + (style === 'crawl' && own.side ? 0.5 : 0)
  s.phase -= Math.floor(s.phase)
  s.legs = along(STYLES[style].kick, own.kick) % 1
  return push
}

function along({ from, to, lasts }: Spec, { since }: Limb): number {
  const t = unit(since / lasts)
  return from + (to - from) * (0.5 * t + 0.5 * t * t * (3 - 2 * t))
}

/** Seconds since the limbs last began anything. */
export const idle = ({ pull, kick }: Strokes): number => min(pull.since, kick.since)

/** How ready a limb is, from 0 as it sets off to 1 once it may go again. */
export const ready = ({ since, lasts }: Limb): number => unit(since / lasts)
