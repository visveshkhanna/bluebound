import type { Creature, Mood } from '../sim/types'
import type { Page } from './traits'
import { lengthIn, speedIn, weightIn, type Units } from './units'

export const recognitionRange = (length: number) => 4 + length * 0.9

/** Seconds of watching after which each thing about an animal is known. */
export const LEARNED = {
  size: 1.5, speed: 1.5, health: 3, stamina: 3, temperament: 4, tolerance: 6, danger: 6, weight: 9, topSpeed: 9, diet: 12, fears: 12, lifespan: 15, status: 15, facts: 18,
} as const
export type Line = keyof typeof LEARNED
export const ALL = Math.max(...Object.values(LEARNED))

export const known = (line: Line, seconds: number) => seconds >= LEARNED[line]

const MOODS: Record<Mood, readonly [alone: string, withMe: string]> = {
  rest: ['Resting', 'Resting'],
  cruise: ['Going its own way', 'Going its own way'],
  feed: ['Feeding', 'Feeding'],
  play: ['Playing', 'Playing with you'],
  curious: ['Curious', 'Curious about you'],
  wary: ['Wary', 'Wary of you'],
  flee: ['Getting away', 'Getting away from you'],
  warn: ['Warning another off', 'Warning you to back off'],
  stalk: ['Hunting', 'Following you'],
  charge: ['Charging', 'Coming straight at you'],
  bite: ['Attacking', 'Attacking you'],
}

/** What an animal with a mind of its own is up to, in words. */
export function moodOf({ mood, target }: Pick<Creature, 'mood' | 'target'>, me: string): string {
  return MOODS[mood][Number(target === me)]!
}

/** The same guessed from how it moves, for animals that only have a path. */
export function seemsTo(speed: number, length: number, away: number, tolerance: number): string {
  const lengths = speed / Math.max(0.05, length)
  if (away < tolerance && lengths > 1.6) return 'Keeping its distance from you'
  if (lengths < 0.08) return 'Resting'
  if (lengths > 2.5) return 'In a hurry'
  return 'Going its own way'
}

/** What to do about an animal that has turned on the swimmer. `push` is the key that fends it off. */
export function defence(mood: Mood, push: string): string {
  if (mood === 'warn') return 'Back away slowly and leave it room.'
  if (mood === 'stalk') return 'Turn to face it, and keep it in sight.'
  if (mood === 'charge' || mood === 'bite') return `Face it and press ${push} to push it away.`
  return ''
}

/** How calmly the swimmer should behave, or nothing while far enough off. */
export function advice(away: number, tolerance: number): string {
  if (away < tolerance * 0.7) return 'Too close. Drift back slowly.'
  if (away < tolerance) return 'Close enough. Keep still.'
  return ''
}

/** From this on an animal is a danger by itself, and not only when handled. */
export const DEADLY = 4
const DANGERS = ['Harmless', 'Can hurt if handled', 'Can hurt if crowded', 'Leave it room', 'Dangerous', 'Very dangerous'] as const

export const LABELS = {
  size: 'Length', weight: 'Weight', speed: 'Speed now', topSpeed: 'Top speed', temperament: 'Temperament',
  diet: 'Eats', danger: 'Danger', tolerance: 'Lets you come', fears: 'Afraid of', lifespan: 'Lives to', status: 'In the wild',
} as const satisfies Partial<Record<Line, string>>
export type Fact = keyof typeof LABELS
export const labelOf = (page: Pick<Page, 'measure'>, line: Fact): string => (line === 'size' && page.measure) || LABELS[line]

/** What can be written about an animal of a length, in metres. Nothing for what nobody has looked up. */
export function factsOf(page: Page, length: number, units: Units): Record<Exclude<Fact, 'speed'>, string | undefined> {
  return {
    size: lengthIn(length, units, length < 1 && units === 'metric' ? 2 : 1),
    weight: `about ${weightIn(page.weight(length), units)}`,
    topSpeed: speedIn(page.burst, units),
    temperament: page.temperament,
    diet: page.diet,
    danger: DANGERS[page.danger],
    tolerance: `to ${lengthIn(page.space, units, 1)}`,
    fears: page.fears,
    lifespan: page.lifespan === undefined ? undefined : `about ${page.lifespan} years`,
    status: page.status,
  }
}
