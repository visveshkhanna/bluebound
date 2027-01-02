/** What kind of water a place has. */
export type Body = 'sea' | 'lake' | 'pool'

/** What a swimmer feels of the water itself. */
export interface Waters {
  body: Body
  /** Kilograms in a litre. Salt makes sea water heavier, and a swimmer in it floats higher. */
  density: number
  /** Metres above the sea. Higher up the air is thinner. */
  altitude: number
  /** Degrees Celsius at the surface and well down, and the depths between which it changes. */
  warmth: { top: number; deep: number; from: number; to: number }
}

export const SALT = 1.025

const SEA: Waters = { body: 'sea', density: SALT, altitude: 0, warmth: { top: 25.5, deep: 24, from: 15, to: 45 } }

/** Warm sea water where a place says nothing else. */
export const watersOf = (info: { waters?: Partial<Waters> }): Waters => ({ ...SEA, ...info.waters })

/** Degrees Celsius at a depth in metres. */
export function warmthAt({ warmth: { top, deep, from, to } }: Pick<Waters, 'warmth'>, depth: number): number {
  const t = Math.min(1, Math.max(0, (depth - from) / (to - from)))
  return top + (deep - top) * t * t * (3 - 2 * t)
}

/** Upward pull that a body loses against sea water, in m/s². Fuller lungs make up for part of it. */
export const heavier = ({ density }: Pick<Waters, 'density'>): number => 9.81 * (1 - density / SALT) * 0.6

/** Pressure of the air above the water, in bar. */
export const airAt = ({ altitude }: Pick<Waters, 'altitude'>): number => Math.exp(-altitude / 8300)

/** How people speak of the water. */
export const WORDS: Readonly<Record<Body, { water: string; floor: string; shore: string }>> = {
  sea: { water: 'sea', floor: 'sea floor', shore: 'beach' },
  lake: { water: 'lake', floor: 'lake floor', shore: 'beach' },
  pool: { water: 'water', floor: 'pool', shore: 'deck' },
}
