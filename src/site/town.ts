/** How to bake the town of a place. Read by scripts/bake-town.py, except for the last part. */
export interface TownInfo {
  utm: number
  origin: [number, number]
  /** Lifeguard stations modelled by hand, turned so many radians from facing north. */
  watch?: { x: number; z: number; turn: number }[]
}

/** 0 for homes, 1 for shops and offices, 2 for hotels. */
export type Use = 0 | 1 | 2
/** 0 for streets with pavements, 1 for lanes and 2 for footpaths. */
export type Way = 0 | 1 | 2
export type Line = [number, number][]

export interface Building {
  storeys: number
  use: Use
  /** Direction of the walls in radians, from east towards south. */
  turn: number
  outline: Line
  /** Roofs as west, north, east and south edges, in axes turned by `turn` about x = z = 0. None for a flat roof. */
  roofs: [number, number, number, number][]
}

export interface Town {
  buildings: Building[]
  roads: { way: Way; half: number; line: Line }[]
  lawns: Line[]
  rails: Line[]
  lamps: { x: number; z: number; turn: number }[]
  palms: Line
}

interface Packed {
  buildings: [number, Use, number, number[], number[]][]
  roads: [Way, number, number[]][]
  lawns: number[][]
  rails: number[][]
  lamps: number[]
  palms: number[]
}

function groups(packed: number[], size: number): number[][] {
  const out: number[][] = []
  for (let i = 0; i < packed.length; i += size) out.push(packed.slice(i, i + size).map((v) => v / 10))
  return out
}

/** Unpacks town.dat, which holds decimetres. */
export function readTown(bytes: ArrayBuffer): Town {
  const packed = JSON.parse(new TextDecoder().decode(bytes)) as Packed
  const line = (v: number[]) => groups(v, 2) as Line
  return {
    buildings: packed.buildings.map(([storeys, use, turn, outline, roofs]) => ({
      storeys,
      use,
      turn: turn / 1000,
      outline: line(outline),
      roofs: groups(roofs, 4) as Building['roofs'],
    })),
    roads: packed.roads.map(([way, half, points]) => ({ way, half: half / 10, line: line(points) })),
    lawns: packed.lawns.map(line),
    rails: packed.rails.map(line),
    lamps: groups(packed.lamps, 3).map(([x, z, turn]) => ({ x: x!, z: z!, turn: turn! / 10 })),
    palms: line(packed.palms),
  }
}
