import type { Creature, Mood, Terrain, Vec3, World } from '../../sim/types'
import type { Sea } from '../../sim/waves'
import type { Ice } from '../../sim/ice'
import type { IcePiece, PolarPlan } from '../../site/polar'

export const { sin, cos, atan2, asin, hypot, sqrt, min, max, abs, floor, exp, PI } = Math
export const TURN = 2 * PI
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** The shorter way round from one heading to another. */
export const turnTo = (from: number, to: number) => {
  const d = (to - from) % TURN
  return d > PI ? d - TURN : d < -PI ? d + TURN : d
}

export type Kind = 'turtle' | 'eagle' | 'stingray' | 'lion' | 'dolphin' | 'whale' | 'leopard' | 'hunter' | 'penguin' | 'seal' | 'pod'

/** What the drawn body does beyond its place and heading. Each kind uses a few of these. */
export interface Pose {
  /** 0 glides, 1 works its tail or flippers as hard as it can. */
  effort: number
  /** 0 to 1, flippers unfolded for swimming. */
  moving: number
  /** Radians, head up and to the left. */
  neck: number
  look: number
  /** 0 to 1, drawing breath at the surface. */
  breath: number
  /** Whales: bend of the back, and of the tail stock in a fluking dive. For them `neck` is the seconds since the latest blow,
   *  `shift` since the latest leap ended, `lift` the depth they keep to and `stretch` the height of the water above. */
  arch: number
  dive: number
  /** Rays: 0 lies on the sand, 1 flies. */
  lift: number
  /** Sea lions ashore. */
  stretch: number
  shift: number
  /** Sharks: 0 to 1, back arched and side fins pressed down as a warning. */
  hunch: number
}
export const POSE = ['effort', 'moving', 'neck', 'look', 'breath', 'arch', 'dive', 'lift', 'stretch', 'shift', 'hunch'] as const

/** What is remembered of one swimmer. */
export interface Memory {
  x: number
  y: number
  z: number
  /** World time at which it was last perceived. */
  at: number
  /** World time at which it was first met. */
  since: number
  /** 0 a stranger, 1 an old acquaintance that never did any harm. */
  trust: number
}

/** How a body moves through water. Metres, seconds, radians. */
export interface Build {
  cruise: number
  burst: number
  /** Gain of speed per second. */
  push: number
  /** Fastest turn. */
  turn: number
  /** Steepest climb or dive. */
  climb: number
  /** Half the height and half the width of the body, as shares of its length. */
  deep: number
  wide: number
  /** Least depth of water it will enter. */
  draft: number
  /** Radians of tail or flipper beat per second at rest, and per metre swum. */
  idle: number
  stride: number
  /** Goes under sea ice. */
  ice?: boolean
  /** Share of its effort that it drops between bouts of strokes, and how steeply it leans into a turn. */
  glide: number
  bank: number
}

/** A creature together with what goes on inside it. Plain data. */
export interface Animal extends Creature {
  snagged?: boolean
  kind: Kind
  build: Build
  /** Where it belongs, and how far it strays. */
  home: { x: number; z: number; radius: number; heading: number; depth: number; run?: number }
  /** What floating ice it lies on, `home.depth` over the water. */
  on?: 'sheet' | IcePiece
  /** Its number within its group, and the id of the one it keeps to. */
  rank: number
  leader?: string
  pose: Pose
  /** What it is doing, since when and until when. */
  plan: string
  began: number
  until: number
  goal: Vec3
  /** Where it means to head, how fast, and at what height. */
  aim: { yaw: number; speed: number; y: number }
  speed: number
  turning: number
  rise: number
  /** Side on which it last went round something. */
  side: number
  hunger: number
  /** Seconds of breath left. Infinite with gills. */
  air: number
  memory: Record<string, Memory>
  /** State of its own random numbers. */
  dice: number
  /** World time before which it starts nothing new against anyone. */
  calm: number
  role?: 'mother' | 'calf' | 'traveller' | 'singer'
  /** Penguins that stay by the nests. */
  nest?: 'parent' | 'chick'
  stance?: 'sit' | 'lie'
  /** Where one that rests on the shore goes in and out of the water. */
  door?: { x: number; z: number }
  /** Seconds into a whale's or a dolphin's round of breathing. */
  clock: number
  /** Where it last blew, and where it last fell back into the water. */
  spout?: Vec3 & { yaw: number; time: number }
  fall?: Vec3 & { yaw: number; time: number }
  /** The place and course of a whole pod, kept by its leader. */
  pod?: { x: number; z: number; yaw: number; speed: number }
  /** How pale it is, 1 as its kind usually is. */
  tone: number
  /** A visitor, which leaves when its time is up. */
  visitor?: boolean
  nerve: number
  /** How often it has been pushed away. */
  pushed: number
  deflectedUntil?: number
  /** Hunters: how many good looks at it the swimmer it is after has had, the seconds of the latest one, and when that ended. */
  shown: number
  sight: number
  looked: number
  /** Comes, or came last, from where the swimmer was not looking. */
  blind: boolean
}

/** A swimmer as animals perceive it. */
export interface Person {
  id: string
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  speed: number
  /** Where the eyes point. */
  lookX: number
  lookY: number
  lookZ: number
  /** Swims with the eyes above the surface. */
  over: boolean
  height: number
  /** In the water, and not aboard a boat. */
  wet: boolean
  /** 0 silent, 1 thrashing at the surface. */
  noise: number
  /** 0 to 1, blood in the water. */
  blood: number
  /** How many others are in the water close by. */
  company: number
  /** Animals may bite this one. */
  hunted: boolean
  /** Share of full health. */
  health: number
}

export interface News {
  kind: 'noticed' | 'struck' | 'defended'
  animal: Animal
  mood?: 'curious' | 'warn' | 'stalk' | 'charge' | 'gone'
  swimmer?: string
  harm?: number
}

/** Everything a mind may know in one tick. */
export interface Scene {
  terrain: Pick<Terrain, 'heightAt' | 'roofAt'>
  sea: Pick<Sea, 'height' | 'level'>
  /** Top of everything solid on the bottom. */
  topAt(x: number, z: number): number
  water: [number, number][]
  /** Metres of sight by the shore and over deep ground. */
  clear: readonly [number, number]
  time: number
  /** 0 on a dark night, 1 in full day. */
  light: number
  /** 0 to 1, strongest at dawn and dusk. */
  dusk: number
  demand: number
  people: Person[]
  boats: NonNullable<World['boats']>
  /** Kayaks, boards and dinghies, with or without anyone on them. */
  crafts: NonNullable<World['crafts']>
  animals: Animal[]
  find(id: string): Animal | undefined
  /** Only where there is any. */
  polar?: PolarPlan
  ice?: Ice
  news: News[]
}


/** The animal's next random number, 0 to 1. */
export function luck(a: { dice: number }): number {
  const state = (a.dice = (a.dice + 0x6d2b79f5) | 0)
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
export const among = (a: { dice: number }, from: number, to: number) => from + (to - from) * luck(a)

export function feel(a: Animal, mood: Mood, time: number, target?: string): void {
  if (a.mood !== mood) {
    a.mood = mood
    a.since = time
  }
  a.target = target
}

export function plan(a: Animal, what: string, scene: { time: number }, seconds = Infinity): void {
  a.plan = what
  a.began = scene.time
  a.until = scene.time + seconds
}

/** A ready pose. */
export const still = (): Pose => ({ effort: 0, moving: 1, neck: 0, look: 0, breath: 0, arch: 0, dive: 0, lift: 1, stretch: 0, shift: 0, hunch: 0 })
