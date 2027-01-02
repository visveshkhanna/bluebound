import type { Find } from './finds'
import type { Activity, Gear } from '../sim/types'

/** What practice improves. Each runs from 0, a beginner, to 1, the best a human can be. */
export type Skill = 'breath' | 'depth' | 'stamina' | 'swimming' | 'surfing' | 'paddling' | 'sailing' | 'calm'

export interface Look {
  build?: string
  height?: string
  skin?: string
  hair?: string
  hairColour?: string
  swimwear?: string
  swimwearColour?: string
  swimwearPattern?: string
}

export interface Visit {
  surface?: { x: number; z: number; yaw: number }
  site: string
  entry: string
  activity: Activity
  /** Which of the days of the place, the time of day, and the weather. */
  sea?: number
  hour?: number
  sky?: number
  pace?: number
}

/** A visit planned at another place, and how it begins. */
export interface Trip extends Visit {
  begin?: import('./doing').Begin
}

export interface Dive {
  site: string
  activity: Activity
  at: number
  seconds: number
  depth: number
}

/** Everything that is kept between visits. Plain data. */
export interface Profile {
  ghosts?: Record<string, import('./ghost').Run>
  guests?: Record<string, import('./ghost').Run>
  familiar?: Record<string, { site: string; species: string; name: string; first: number; last: number; times: number }>
  stowed?: { bag?: boolean; recorder?: boolean }
  finds?: Record<string, Find>
  version: 1
  favourites?: string[]
  /** What to call the player. Empty if they gave none, and missing until they were asked. */
  name?: string
  /** Approximate scenes that were visited or starred, by id, under the names they were asked for by. */
  scenes?: Record<string, import('../site/coast/scenes').Scene>
  visit?: Visit
  tracked?: string
  dives?: Dive[]
  skills: Record<Skill, number>
  look: Look
  gear: Gear
  /** Ids of gear, looks and places won so far. */
  unlocked: string[]
  /** By species. */
  met: Record<string, { first: number; site: string; times: number; photo?: string }>
  /** By goal, progress from 0 to 1. */
  goals: Record<string, { progress: number; done?: number }>
  /** Best result by race or feat. */
  records: Record<string, { value: number; at: number; site: string }>
  totals: Record<string, number>
}

export function createProfile(): Profile {
  return {
    version: 1,
    skills: { breath: 0, depth: 0, stamina: 0, swimming: 0, surfing: 0, paddling: 0, sailing: 0, calm: 0 },
    look: {},
    gear: {},
    unlocked: [],
    met: {},
    goals: {},
    records: {},
    totals: {},
  }
}
