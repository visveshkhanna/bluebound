import type { Area } from './site'

/** What a piece of floating ice is shaped like, by its place in public/ice/bergs.bin. */
export interface IcePiece {
  shape: number
  x: number
  z: number
  /** Half its width, in metres. */
  size: number
  /** Radians. */
  turn: number
}

export interface Hole {
  x: number
  z: number
  r: number
}

/** Sea ice that is still fast to the shore. */
export interface SheetPlan {
  edge: [number, number][]
  /** Height of its snow and of its underside over still water. */
  top: number
  under: number
  hole: Hole
  /** A smaller one on the way there, for whoever needs a breath sooner. */
  halfway: Hole
  /** A rope that leads from the open water to the hole, just under the ice. */
  line: [number, number][]
}

export interface ColonyPlan {
  /** Rocky rises where they nest. */
  nests: { x: number; z: number; r: number; count: number }[]
  /** Their trodden way from the nests down to the water. */
  way: [number, number][]
  /** Where they come ashore, and the stretch of sea they gather in. */
  landing: { x: number; z: number }
  sea: { x: number; z: number; r: number }
  swimming: number
}

export type SealPlan = {
  species: 'Weddell seal' | 'Crabeater seal' | 'Leopard seal'
  x: number
  z: number
  heading: number
  length: number
} & ({ on: 'floe' | 'snow' | 'sheet' } | { on: 'sea'; radius: number; depth: number })

/** What a place among the ice has that no other place has. */
export interface PolarPlan {
  /** North of this line, given from west to east, the land is glacier. */
  glacier: [number, number][]
  /** Where its front breaks, looked at from the sea. */
  falls: [number, number][]
  sheet: SheetPlan
  bergs: IcePiece[]
  floes: IcePiece[]
  /** Stretches of small broken ice, and how many pieces lie in each. */
  brash: (Area & { count: number })[]
  colony: ColonyPlan
  seals: SealPlan[]
  /** Whales, humpbacks unless it says otherwise, and the stretch each of them goes up and down. */
  whales?: { species?: 'Antarctic minke whale'; x: number; z: number; radius: number; heading: number; depth: number; run: number; length: number }[]
  /** The refuge, and the ship off shore. */
  hut: { x: number; z: number; yaw: number }
  ship: { x: number; z: number; yaw: number }
  /** Flags along the way that visitors keep to. */
  flags: [number, number][]
}

interface Level {
  points: number
  count: number
  faces: number
  index: number
  wide: boolean
}

export interface IceShape {
  kind: string
  levels: Level[]
  /** Distances to the ice on a coarse grid, in 64ths of a unit. */
  field: Int8Array
  low: [number, number, number]
  top: number
  deep: number
}

export interface IceShapes {
  shapes: IceShape[]
  /** Points of the field along each side, and how long its sides are. */
  cells: number
  size: [number, number, number]
  bytes: ArrayBuffer
  /** Where the points and triangles begin in it. */
  start: number
}

/** Reads what scripts/polar/ice.py wrote. */
export function readIce(bytes: ArrayBuffer): IceShapes {
  const long = new DataView(bytes).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long))) as {
    field: number
    size: [number, number, number]
    shapes: (Omit<IceShape, 'field'> & { field: number })[]
  }
  const start = 4 + long
  return {
    shapes: head.shapes.map((s) => ({ ...s, field: new Int8Array(bytes, start + s.field, head.field ** 3) })),
    cells: head.field, size: head.size, bytes, start,
  }
}
