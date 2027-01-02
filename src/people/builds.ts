import type { Sex } from './manner'
import type { Girth } from './table'

export interface Figure {
  id: string
  name: Record<Sex, string>
  /** How much wider than modelled. */
  girth: Record<Sex, Girth>
  /** From slim, a little below 0, to heavy at 1. */
  full: number
  /** How far the lines of trained muscle are smoothed away. */
  soft: number
}

const girth = (upper: number, waist: number, legs: number, neck: number): Girth => ({ upper, waist, legs, neck })
const PLAIN = girth(1, 1, 1, 1)

/** Builds that the player chooses from and the beach is peopled with. The first is as modelled. */
export const FIGURES: readonly Figure[] = [
  { id: 'usual', name: { man: 'Athletic', woman: 'Athletic' }, girth: { man: PLAIN, woman: PLAIN }, full: 0, soft: 0 },
  { id: 'slim', name: { man: 'Slim', woman: 'Slim' }, girth: { man: girth(0.9, 0.92, 0.89, 0.94), woman: girth(0.93, 0.93, 0.91, 0.97) }, full: -0.25, soft: 0.3 },
  { id: 'strong', name: { man: 'Strong', woman: 'Strong' }, girth: { man: girth(1.11, 1.05, 1.08, 1.09), woman: girth(1.08, 1.05, 1.08, 1.04) }, full: 0.05, soft: 0 },
  { id: 'soft', name: { man: 'Solid', woman: 'Curvy' }, girth: { man: girth(1.05, 1.17, 1.06, 1.05), woman: girth(1.04, 1.1, 1.12, 1.02) }, full: 0.5, soft: 0.7 },
  { id: 'full', name: { man: 'Heavy', woman: 'Full' }, girth: { man: girth(1.11, 1.32, 1.13, 1.1), woman: girth(1.1, 1.24, 1.19, 1.06) }, full: 0.95, soft: 1 },
]
export const figureOf = (id?: string): Figure => FIGURES.find((f) => f.id === id) ?? FIGURES[0]!

/** Part of the weight of a heavy build is in the shape that a body turns into, and the rest in its bones. */
export function worn({ girth, full }: Figure, sex: Sex): Girth {
  const share = full > 0.2 ? 0.45 : 1
  const g = girth[sex]
  return { upper: 1 + (g.upper - 1) * share, waist: 1 + (g.waist - 1) * share, legs: 1 + (g.legs - 1) * share, neck: 1 + (g.neck - 1) * share }
}

/** Heights against the modelled one. */
export const HEIGHTS = [
  { id: 'short', name: 'Short', scale: 0.92 },
  { id: 'shorter', name: 'Below average', scale: 0.96 },
  { id: 'usual', name: 'Average', scale: 1 },
  { id: 'taller', name: 'Above average', scale: 1.04 },
  { id: 'tall', name: 'Tall', scale: 1.08 },
] as const
export const scaleOf = (id?: string): number => HEIGHTS.find((h) => h.id === id)?.scale ?? 1

/** Extra flesh at the hips that hanging arms have to clear, in metres. */
export const clearance = (g: Girth, full = 0, loose = false): number =>
  Math.max(0, 0.06 * (g.waist - 1) + 0.09 * (g.legs - 1)) + Math.max(0, 0.02 * full) + (loose ? 0.015 : 0)

/** How a part of the trunk grows: across, and from front to back, which the spine stays out of. */
export const swell = (g: number): { across: number; deep: number; ahead: number } => {
  const deep = 1 + (g - 1) * 1.15
  return { across: 1 + (g - 1) * 0.75, deep, ahead: 0.05 * (1 - deep) }
}
