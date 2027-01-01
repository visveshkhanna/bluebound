import type { Vec3 } from '../sim/types'
import type { Traits } from './traits'

interface Sources {
  /** Whatever is given replaces what the screens know of an animal. */
  traits?(species: string): Partial<Traits> | undefined
  /** For trying things out: puts an animal into the water near a place. */
  summon?(species: string, near: Vec3): void
  summonable?: readonly string[]
}

/** What screens show that other parts of the game know. Those parts fill it in, and screens leave out the rest. */
export const sources: Sources = {}

/** Switches for trying things out. */
export const trial = {
  /** Breath, effort and cold count. */
  limits: true,
  /** Nothing can harm the player. */
  god: false,
}
