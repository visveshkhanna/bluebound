import { caribbean } from './caribbean'
import { cold } from './cold'
import { lake } from './lake'
import { polar } from './polar'
import { river } from './river'

/** How a fish pushes itself along: with its tail, its side fins, or mostly its side fins with a stiff body. */
export type Stroke = 'tail' | 'oar' | 'scull'

/** What a group does between its journeys. */
export type Habit = 'graze' | 'roam' | 'hover'

/**
 * How it takes to people who keep quiet: lets them be, comes to look, comes to nip, guards its
 * patch against them, or hangs off and follows.
 */
export type Manner = 'graze' | 'curious' | 'nip' | 'guard' | 'shadow'

/** What is known of a kind of fish wherever it lives. Lengths are in metres, speeds in metres a second. */
export interface Kind {
  /** Names in the pack of pictures, and how often each look turns up. */
  looks: Readonly<Record<string, number>>
  stroke: Stroke
  habit: Habit
  shelter?: boolean
  /** Props itself up on the ground between its moves. */
  perches?: boolean
  /** Keeps this far beneath a roof of ice rather than near the ground. */
  hangs?: number
  territorial?: boolean
  /** Speed of a journey, and of the short hops between bites. */
  travel: number
  hop: number
  /** Body lengths between neighbours on a journey. */
  spacing: number
  /** Height over the ground on a journey, and on a hop. */
  high: readonly [number, number]
  low: number
  /** Metres from one feeding place to the next. */
  stride: readonly [number, number]
  /** Bites at each place, and how steeply the head goes down for them. */
  bites: readonly [number, number]
  tilt: number
  /** Seconds a group stays, and the chance that it then moves on. */
  stay: readonly [number, number]
  /** How much of the body the swimming wave bends: low moves only the tail. */
  supple: number
  /** Most of the body above or below its axis, as a share of its length. */
  deep: number
  /** How much lengths vary. */
  spread: number
  /** Metres at which it bolts from somebody who splashes past. */
  shy: number
  manner: Manner
}

const surgeon = { stroke: 'tail', habit: 'graze', spacing: 1.7, tilt: 0.78, supple: 0.35, spread: 0.13, shy: 1.6, manner: 'graze' } as const
const parrot = { stroke: 'oar', habit: 'graze', spacing: 2.2, tilt: 0.7, supple: 0.55, spread: 0.2, shy: 2.4, manner: 'graze' } as const
const wrasse = { stroke: 'oar', habit: 'roam', spacing: 4, tilt: 0.6, supple: 0.7, spread: 0.2, shy: 1.3, manner: 'curious' } as const

export const KINDS = {
  ...caribbean,
  ...cold,
  ...lake,
  ...polar,
  ...river,
  convict: { ...surgeon, looks: { convict: 1 }, travel: 0.34, hop: 0.2, high: [0.25, 0.9], low: 0.05, stride: [0.1, 0.5], bites: [3, 9], stay: [16, 45], deep: 0.25 },
  brown: { ...surgeon, looks: { brown: 1 }, travel: 0.3, hop: 0.22, spacing: 3, high: [0.12, 0.45], low: 0.06, stride: [0.2, 1.1], bites: [2, 7], stay: [20, 60], deep: 0.2 },
  palenose: { ...parrot, looks: { palenose: 1, 'palenose-initial': 3 }, travel: 0.45, hop: 0.28, high: [0.25, 0.8], low: 0.08, stride: [0.4, 1.8], bites: [1, 4], stay: [14, 40], deep: 0.16 },
  saddle: { ...wrasse, looks: { saddle: 1 }, travel: 0.4, hop: 0.34, high: [0.15, 0.6], low: 0.18, stride: [0.6, 2.6], bites: [0, 2], stay: [15, 50], deep: 0.13 },
  belted: { ...wrasse, looks: { belted: 1 }, travel: 0.32, hop: 0.26, high: [0.08, 0.35], low: 0.1, stride: [0.4, 1.8], bites: [0, 3], stay: [15, 50], deep: 0.16 },
  orangespine: { ...surgeon, looks: { orangespine: 1 }, travel: 0.42, hop: 0.24, spacing: 2.4, high: [0.3, 1], low: 0.1, stride: [0.3, 1.4], bites: [2, 6], stay: [20, 50], deep: 0.22, shy: 2.8 },
  sergeant: { looks: { sergeant: 1 }, stroke: 'oar', habit: 'hover', travel: 0.2, hop: 0.12, spacing: 2, high: [0.25, 0.7], low: 0.25, stride: [0.2, 0.8], bites: [0, 1], tilt: 0.5, stay: [30, 90], supple: 0.45, deep: 0.27, spread: 0.15, shy: 1.1, manner: 'nip' },
  yellowfin: { ...surgeon, looks: { yellowfin: 1 }, travel: 0.5, hop: 0.26, spacing: 2, high: [0.4, 1.6], low: 0.12, stride: [0.4, 1.6], bites: [1, 5], tilt: 0.75, stay: [10, 30], deep: 0.2, shy: 3.6 },
  toby: { looks: { toby: 1 }, stroke: 'scull', habit: 'roam', travel: 0.12, hop: 0.07, spacing: 2.5, high: [0.05, 0.15], low: 0.05, stride: [0.1, 0.5], bites: [1, 3], tilt: 0.4, stay: [30, 90], supple: 0.3, deep: 0.17, spread: 0.12, shy: 0.9, manner: 'graze' },
  bird: { ...wrasse, looks: { 'bird-initial': 2, 'bird-terminal': 1 }, travel: 0.42, hop: 0.36, high: [0.12, 0.5], low: 0.14, stride: [0.5, 2.2], bites: [0, 3], stay: [15, 45], deep: 0.11 },
  trevally: { looks: { trevally: 1 }, stroke: 'tail', habit: 'hover', travel: 0.75, hop: 0.5, spacing: 2.2, high: [0.4, 1.8], low: 0.5, stride: [1, 3], bites: [0, 0], tilt: 0.1, stay: [1, 4], supple: 0.15, deep: 0.18, spread: 0.18, shy: 2, manner: 'curious' },
  trigger: { looks: { trigger: 1 }, stroke: 'scull', habit: 'roam', travel: 0.3, hop: 0.2, spacing: 3, high: [0.12, 0.5], low: 0.12, stride: [0.3, 1.5], bites: [0, 3], tilt: 0.75, stay: [20, 60], supple: 0.25, deep: 0.22, spread: 0.12, shy: 1.4, manner: 'guard' },
  ringtail: { ...surgeon, looks: { ringtail: 1 }, travel: 0.45, hop: 0.25, spacing: 2.3, high: [0.3, 1.3], low: 0.1, stride: [0.3, 1.4], bites: [1, 5], tilt: 0.8, stay: [12, 40], deep: 0.21, shy: 3.1 },
  goat: { looks: { goat: 1 }, stroke: 'tail', habit: 'graze', travel: 0.36, hop: 0.2, spacing: 2, high: [0.08, 0.3], low: 0.04, stride: [0.3, 1.3], bites: [4, 12], tilt: 0.42, stay: [15, 40], supple: 0.55, deep: 0.13, spread: 0.15, shy: 1.8, manner: 'graze' },
  redlip: { ...parrot, looks: { redlip: 1 }, travel: 0.5, hop: 0.3, high: [0.3, 1.1], low: 0.12, stride: [0.6, 2.4], bites: [1, 4], stay: [15, 45], deep: 0.15, shy: 4 },
  blacksmith: { ...surgeon, habit: 'hover', looks: { blacksmith: 1 }, travel: 0.38, hop: 0.23, high: [0.9, 2.6], low: 0.67, stride: [0.2, 0.8], bites: [0, 0], stay: [4, 19], deep: 0.18 },
  senorita: { ...wrasse, shelter: true, looks: { senorita: 1 }, travel: 0.42, hop: 0.29, high: [0.18, 0.78], low: 0.12, stride: [0.4, 1.9], bites: [0, 2], stay: [11, 30], deep: 0.1 },
  garibaldi: { ...wrasse, shelter: true, territorial: true, habit: 'hover', looks: { garibaldi: 1 }, travel: 0.32, hop: 0.21, spacing: 1, high: [0.13, 0.48], low: 0.09, stride: [0.15, 0.4], bites: [0, 0], stay: [6, 16], deep: 0.28, spread: 0.08, shy: 0.8, manner: 'guard' },
  'kelp-bass': { ...surgeon, habit: 'hover', looks: { 'kelp-bass': 1 }, travel: 0.41, hop: 0.19, high: [0.21, 0.71], low: 0.18, stride: [0.25, 0.9], bites: [0, 0], stay: [14, 38], deep: 0.16, shy: 2.2 },
  opaleye: { ...surgeon, looks: { opaleye: 1 }, travel: 0.36, hop: 0.2, high: [0.21, 0.73], low: 0.06, stride: [0.22, 0.7], bites: [2, 6], stay: [13, 33], deep: 0.21, shy: 2.3 },
  sheephead: { ...wrasse, looks: { sheephead: 1 }, travel: 0.43, hop: 0.26, high: [0.2, 0.67], low: 0.08, stride: [0.32, 1.3], bites: [0, 3], stay: [12, 41], deep: 0.2, shy: 1.9 },
} as const satisfies Record<string, Kind>

export type KindId = keyof typeof KINDS

/** A kind of fish at one site. */
export interface Resident {
  id: KindId
  /** How many a survey found. Only the shares between kinds matter. */
  count: number
  /** Usual length, snout to tail tip. */
  length: number
  depth: readonly [number, number]
  ground: 'reef' | 'edge' | 'sand' | 'any' | 'ice'
  /** Fewest and most in a group, and how far it strays from home. */
  group: readonly [number, number]
  range: number
  station?: [number, number]
  /** Keep at every level of reef detail. */
  essential?: boolean
}

export interface FishInfo {
  /** Fish on each square metre of good ground. */
  density: number
  species: Resident[]
  /** Estimated rocky habitat where the survey cannot resolve low relief. */
  reefs?: { x: number; z: number; across: number; along: number }[]
}
