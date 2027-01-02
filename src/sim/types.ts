import type { Day } from './day'
import type { Boat, Passage } from './boat'
import type { Craft, Crew } from './craft'
import type { Surfing } from './surf'
import type { Tide } from './tide'
import type { Tube } from './tube'
import type { Lido } from '../site/pool'
import type { Waters } from '../site/waters'
import type { Haul } from './ledge'
import type { Strokes } from './strokes'
import type { Ice } from './ice'
import type { Sea } from './waves'
import type { Wind } from './wind'

/** Metres and seconds. X is east, Y is up, Z is south. Mean sea level is y = 0, and `Sea.level` is where the tide has it. */
export interface Vec3 {
  x: number
  y: number
  z: number
}

export type Activity = 'swim' | 'freedive' | 'snorkel' | 'scuba' | 'surf' | 'kayak' | 'paddleboard' | 'sail'
export type Stroke = 'freestyle' | 'breaststroke'
export type Mode = 'walk' | 'wade' | 'surface' | 'underwater'

/** What a swimmer is trying to do this tick. Any source can produce it: keys, touch, network. */
export interface Intent {
  board?: boolean
  dive?: boolean
  /** Drops or lifts the anchor of a small craft. */
  anchor?: boolean
  /** Each stroke, or the sheet, is the player's own to work. */
  byHand?: boolean
  /** How often the player has asked for a pull of the arms and a kick, for whoever times their own. */
  pulls?: number
  kicks?: number
  care?: boolean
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
  /** Net upward acceleration when fully submerged, in m/s². */
  lift?: number
}

/** How a body is holding up. Plain numbers, so that any screen can show them. */
export interface Vitals {
  /** 0 to 1. At 0 the swimmer blacks out and is brought ashore. */
  health: number
  /** Seconds of breath left, out of `airFull`. */
  air: number
  airFull: number
  /** 0 to 1. */
  stamina: number
  /** 0 to 1 of a full scuba tank. Only while diving with one. */
  tank?: number
  /** 0 to 1: how warm the body still is. Only where the water is near freezing. */
  heat?: number
  unsafe?: 'jellyfish' | 'shore break' | 'reef' | false
  ears?: number
  flooded?: 'mask' | 'tube'
  sharing?: boolean
  narcosis?: number
  resting?: boolean
  snagged?: boolean
  /** World time of the last injury, and what caused it. */
  hurt?: { at: number; by: string }
  /** World time of the last injury that broke the skin. */
  bled?: number
  /** Face down at the surface without breathing. */
  holding?: boolean | undefined
  /** World time at which the swimmer lost consciousness. */
  out?: { at: number; by: string }
}

/** What is worn or carried. Ids come from the gear list. */
export type Gear = Partial<Record<'mask' | 'fins' | 'suit' | 'tank' | 'board' | 'wrist' | 'belt' | 'knife' | 'scooter', string>>

/** Someone on a surfboard. */
export interface Ride {
  phase: 'carry' | 'paddle' | 'popup' | 'stand' | 'wipeout'
  /** World time at which the phase began. */
  since: number
  /** Radians. Lean into a turn, positive to the left. */
  lean: number
  /** 0 to 1, how well balanced. */
  balance: number
}

/** What an animal is up to, which decides how it moves and what it looks like. */
export type Mood =
  | 'rest' | 'cruise' | 'feed' | 'play' | 'curious' | 'wary' | 'flee' | 'warn' | 'stalk' | 'charge' | 'bite'

/** One large animal. Fish in shoals are kept apart, in `Shoals`. */
export interface Creature {
  id: string
  /** Key into the catalogue and the traits. */
  species: string
  /** Middle of the body. */
  position: Vec3
  velocity: Vec3
  /** Radians from +z towards +x, the way the animal models face. */
  yaw: number
  pitch: number
  roll: number
  /** Metres, nose to tail. */
  length: number
  mood: Mood
  /** World time at which the mood began. */
  since: number
  /** Swimmer or creature it is attending to. */
  target?: string
  /** 0 to 1. */
  health: number
  stamina: number
  /** 0 closed, 1 wide open. */
  jaw: number
  /** Radians, running phase of the tail or flippers. */
  beat: number
  /** 0 to 1, how hard it works them. */
  effort?: number
  sex?: 'female' | 'male'
  /** Years. */
  age?: number
  /** World times at which it last took a breath, called out, and fell back into the water from a leap. */
  breathed?: number
  called?: number
  landed?: number
}

export interface Swimmer {
  /** Litres above or below neutral trim in the buoyancy jacket. */
  jacket?: number
  /** Remaining scooter charge, from empty to 1. */
  charge?: number
  powered?: boolean
  vitals?: Vitals
  gear?: Gear
  ride?: Surfing
  passage?: Passage
  /** On or getting on a kayak, paddleboard or dinghy. */
  crew?: Crew
  /** Sitting in an inflated ring. */
  tube?: Tube
  craftHeld?: boolean
  anchorHeld?: boolean
  /** Climbing out over an edge, as of a pool. */
  haul?: Haul
  boardHeld?: boolean
  jumpHeld?: boolean
  ladder?: boolean
  nearBoat?: boolean
  ladderAt?: { x: number; z: number }
  /** Within reach of an edge to climb out at. */
  atEdge?: boolean
  /** Against a lane rope. */
  atRope?: boolean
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
  /** The same for the legs of somebody who times their own strokes. `phase` is then that of the arms. */
  legs?: number
  own?: Strokes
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
  /** Height of still water. It follows the tide of `day`, quickly but never at once. */
  tide?: number
  boats?: Boat[]
  crafts?: Craft[]
  wind?: Wind
  creatures?: Record<string, Creature>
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
  caves?: { holds(x: number, y: number, z: number): boolean }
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
  /** Nothing where the water stands still. */
  tide?: Tide
  bounds: Bounds
  /** Warm sea water if not given. */
  waters?: Waters
  /** Places that the people on the beach leave to the animals. */
  quiet?: { x: number; z: number; r: number }[]
  /** Present at a built pool. */
  lido?: Lido
  /** The same place for whoever is down in a cave that lies under other ground. */
  under?: Environment
  /** Present among sea ice and icebergs. */
  ice?: Ice
}

export const TICK = 1 / 60
