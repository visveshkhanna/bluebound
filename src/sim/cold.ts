import { TICK, type Swimmer, type Vitals } from './types'

export interface Chill {
  /** Degrees Celsius of the water around the swimmer. */
  water: number
  /** 0 to 1 of the cold that the clothing keeps out. */
  kit: number
  /** In a warm place, out of the wind. */
  shelter: boolean
  /** Wearing a battery-heated vest and gloves. */
  heated?: boolean
}

/** Seconds that a warm swimmer in a dry suit lasts at the freezing point before the hands stop obeying. */
const LASTS = 560
/** Share of warmth below which hands are numb, and below which the cold does harm. */
export const NUMB = 0.45
export const FROZEN = 0.12

const { max, min } = Math

/** One fixed step of losing warmth to icy water, and of finding it again. */
export function chill(v: Vitals, s: Swimmer, { water, kit, shelter, heated }: Chill): void {
  const heat = v.heat ?? 1
  let rate: number
  if (shelter) rate = 1 / 28
  else if (s.mode !== 'walk' && !s.crew && !s.passage && s.immersion > 0.3) {
    // Even the best suit leaks warmth at the face and hands. Gentle swimming makes some, hard swimming pumps it away.
    const leak = (1 + max(0, 0.96 - kit) * 9) * max(0, 14 - water) / 14
    rate = (-leak / LASTS) * (1.12 - 0.5 * s.effort + 0.45 * s.effort ** 2) * (s.mode === 'underwater' ? 1.12 : 1) * (heated ? 0.25 : 1)
  } else if (s.crew) rate = -1 / 2400
  else rate = (s.effort > 0.15 ? 1.5 : 1) / 210
  v.heat = min(1, max(0, heat + rate * TICK))
}

/** What is left of strength and speed in cold limbs. */
export const limber = (heat = 1): number => 0.7 + 0.3 * min(1, heat / NUMB)

/** What is left of a held breath. Cold makes the chest tight. */
export const chest = (heat = 1): number => 0.62 + 0.38 * min(1, heat / 0.8)
