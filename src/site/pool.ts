import type { Area } from './site'

/** The measures of a built pool, in metres. Heights are above the water. */
export interface PoolPlan {
  /** Height of the paving all round. */
  deck: number
  /** The pool from wall to wall. Lanes run north and south. */
  basin: Area
  /** From the south wall to the north one: z, and the depth there. */
  floor: [number, number][]
  lanes: number
  /** An alcove on the east side with steps down into the water. */
  steps: Area
  /** Something to jump from at the north end, and how far its stairs reach behind it. */
  platform: Area & { height: number; stairs: number }
  paved: Area
  /** Level ground round the paving, as far as the banks. */
  court: Area
  /** Benches to watch from. `tiers` are the west edges of each. */
  stand: Area & { tiers: number[] }
  clubhouse: Area
}

/** What people on the deck need to know of it. */
export interface Lido {
  lanes: [{ x: number; z: number }, { x: number; z: number }][]
  /** Where people come from and go to. */
  gates: { x: number; z: number }[]
  /** Metres that the deck lies lower than the sand people usually sit on. */
  low: number
  /** The middle line of something big to walk around, and how far it reaches from there. */
  block: [{ x: number; z: number }, { x: number; z: number }, number]
  /** Where ropes float between the lanes, and the ends of them. */
  ropes: { x: number[]; north: number; south: number }
}

/** Middle of a lane, counted from the west. */
export const laneAt = ({ basin, lanes }: PoolPlan, n: number): number => basin.west + ((n + 0.5) * (basin.east - basin.west)) / lanes

/** Where the ropes between them float. */
export const ropesOf = (plan: PoolPlan): number[] =>
  Array.from({ length: plan.lanes - 1 }, (_, n) => (laneAt(plan, n) + laneAt(plan, n + 1)) / 2)

export function depthAt({ floor }: PoolPlan, z: number): number {
  for (let i = 1; i < floor.length; i++) {
    const [a, deep] = floor[i - 1]!
    const [b, next] = floor[i]!
    if (z >= b) return deep + ((next - deep) * Math.min(1, Math.max(0, (a - z) / (a - b))))
  }
  return floor.at(-1)![1]
}

/** The two lanes by the steps are left to anyone who is not swimming lengths. */
const OPEN = 2

export function lidoOf(plan: PoolPlan): Lido {
  const { basin, lanes, clubhouse, court, platform } = plan
  const end = 1.5
  return {
    lanes: Array.from({ length: lanes - OPEN }, (_, n) => n)
      // The middle ones stay free for whoever is playing.
      .filter((n) => n !== 4 && n !== 5)
      .map((n) => [{ x: laneAt(plan, n), z: basin.south - end }, { x: laneAt(plan, n), z: basin.north + end }]),
    gates: [
      { x: clubhouse.east + 1.2, z: clubhouse.south - 3 },
      { x: clubhouse.east + 1.2, z: clubhouse.north + 3 },
      { x: court.east - 2, z: court.south - 3 },
      { x: court.west + 3, z: court.north + 3 },
    ],
    low: 0.6,
    ropes: { x: ropesOf(plan), north: basin.north, south: basin.south },
    block: [{ x: 0, z: platform.north - platform.stairs }, { x: 0, z: platform.south }, platform.east + 0.3],
  }
}
