import type { ColonyPlan, IcePiece, PolarPlan } from './polar'

/** A true seal: where it rests, or the stretch of sea it keeps to. */
export interface SealHome {
  species: 'Harbour seal' | 'Ringed seal' | 'Crabeater seal' | 'Weddell seal' | 'Leopard seal'
  x: number
  z: number
  heading: number
  length: number
  on: 'shore' | 'floe' | 'snow' | 'sheet' | 'sea'
  radius?: number
  depth?: number
  /** Where one that rests on the shore goes in and out of the water. */
  door?: { x: number; z: number }
}

/** Porpoises and the like, which go up and down a stretch of open sea together. */
export interface PodHome {
  species: 'Harbour porpoise' | 'Killer whale' | 'Beluga'
  x: number
  z: number
  heading: number
  run: number
  radius: number
  depth: number
  count: number
}

/** Ice adrift on a cold sea, without the glacier and the sheet of a polar place. */
export interface Frost {
  bergs: IcePiece[]
  floes: IcePiece[]
  brash: PolarPlan['brash']
  colony?: ColonyPlan
}

export type Dweller = 'common star' | 'ochre star' | 'eleven-armed star' | 'red star' | 'edible urchin' | 'purple urchin' | 'stony urchin' | 'dahlia' | 'plumose' | 'snakelocks'

/** What is too small or too many to be placed one by one. */
export interface SmallLife {
  jellies?: { kind: 'moon' | 'mane'; x: number; z: number; radius: number; depth: number; count: number }[]
  crab?: 'shore' | 'dungeness'
  floor?: Dweller[]
  rafts?: { kind: 'puffin' | 'eider'; x: number; z: number; radius: number; count: number }[]
}

export const FLOOR: Record<Dweller, string> = {
  'common star': 'Common starfish', 'ochre star': 'Ochre star', 'eleven-armed star': 'Eleven-armed sea star', 'red star': 'Red sea star',
  'edible urchin': 'Edible sea urchin', 'purple urchin': 'Purple sea urchin', 'stony urchin': 'Stony sea urchin',
  dahlia: 'Dahlia anemone', plumose: 'Plumose anemone', snakelocks: 'Snakelocks anemone',
}

/** The notebook pages that these animals fill. */
export const pagesOf = ({ jellies = [], crab, floor = [], rafts = [] }: SmallLife = {}): string[] => [
  ...new Set([
    ...jellies.map((j) => (j.kind === 'moon' ? 'Moon jellyfish' : 'Lion’s mane jellyfish')), ...(crab ? [crab === 'shore' ? 'Shore crab' : 'Dungeness crab'] : []),
    ...floor.map((name) => FLOOR[name]), ...rafts.map((r) => (r.kind === 'puffin' ? 'Atlantic puffin' : 'Common eider')),
  ]),
]

/** Whether a place lies among ice, surveyed or not. */
export const icy = (info: { polar?: unknown; frost?: unknown }): boolean => !!(info.polar ?? info.frost)

const nowhere = { x: 0, z: 1e6 }

/** The same ice as a polar place would plan it, with nothing of the rest. */
export function planOf({ bergs, floes, brash, colony }: Frost): PolarPlan {
  return {
    // So far north that none of it lies within the place.
    glacier: [[0, -1e5]], falls: [], sheet: { edge: [], top: 0, under: 0, hole: { ...nowhere, r: 0 }, halfway: { ...nowhere, r: 0 }, line: [] }, bergs, floes, brash,
    colony: colony ?? { nests: [], way: [], landing: nowhere, sea: { ...nowhere, r: 1 }, swimming: 0 },
    seals: [], hut: { ...nowhere, yaw: 0 }, ship: { ...nowhere, yaw: 0 }, flags: [],
  }
}
