import type { Day } from './day'
import type { Boat, Passage } from './boat'
import type { Sea } from './waves'

/** Metres and seconds. X is east, Y is up, Z is south. Mean sea level is y = 0. */
export interface Vec3 {
  x: number
  y: number
  z: number
}

export type Activity = 'swim' | 'freedive'
export type Stroke = 'freestyle' | 'breaststroke'
export type Mode = 'walk' | 'wade' | 'surface' | 'underwater'

/** What a swimmer is trying to do this tick. Any source can produce it: keys, touch, network. */
export interface Intent {
  board?: boolean
  dive?: boolean
  /** -1 to 1, relative to where the swimmer looks. */
  forward: number
  /** -1 to 1, positive is right. */
  strafe: number
  /** -1 dives, 1 rises or jumps. */
  vertical: number
  /** Radians. 0 looks north (-Z), positive turns left. */
  yaw: number
  /** Radians. Positive looks up. */
  pitch: number
  fast: boolean
  stroke: Stroke
  activity: Activity
}

/** Limits and strengths. Gear and progression change these numbers, not the movement code. */
export interface Abilities {
  walkSpeed: number
  runSpeed: number
  swimSpeed: number
  fastSwimSpeed: number
  /** Seconds. Infinity while oxygen is unlimited. */
  breath: number
  /** Metres. Infinity while depth is unlimited. */
  maxDepth: number
}

export interface Swimmer {
  passage?: Passage
  boardHeld?: boolean
  jumpHeld?: boolean
  ladder?: boolean
  nearBoat?: boolean
  id: string
  /** Soles of the feet when upright, shifting to the centre of the torso as `prone` reaches 1. */
  position: Vec3
  velocity: Vec3
  /** Body direction, which follows the intent with some lag. Same convention as Intent. */
  yaw: number
  pitch: number
  mode: Mode
  activity: Activity
  stroke: Stroke
  /** 0 to 1 through the current stroke or kick cycle. On foot it only paces effort, not each step. */
  phase: number
  /** 0 to 1, how hard the swimmer is working. Drives animation and sound. */
  effort: number
  /** 0 is upright, 1 is stretched out flat in the water. */
  prone: number
  /** 0 to 1, how much of the body is under water. */
  immersion: number
  grounded: boolean
  height: number
  abilities: Abilities
}

/** Plain data only, so it can be saved, replayed or sent over a network. */
export interface World {
  day: Day
  boats?: Boat[]
  tick: number
  time: number
  swimmers: Record<string, Swimmer>
}

export interface Terrain {
  heightAt(x: number, z: number): number
  /** Writes the unit surface normal into `out`. */
  normalAt(x: number, z: number, out: Vec3): Vec3
  /** Underside of the rock overhead in a cave. Infinite, or not given, under the open sky. */
  roofAt?(x: number, z: number): number
  walls?: {
    /** Moves a place out to `room` metres from everything solid. Returns whether it had to. */
    keepOut(p: { x: number; z: number }, room: number): boolean
  }
}

export interface Bounds {
  water: [number, number][]
  /** Metres over which the swimmer is eased back inside. */
  soften: number
  maxLandHeight: number
}

export interface Environment {
  terrain: Terrain
  sea: Sea
  bounds: Bounds
  /** Places that the people on the beach leave to the animals. */
  quiet?: { x: number; z: number; r: number }[]
}

export const TICK = 1 / 60
