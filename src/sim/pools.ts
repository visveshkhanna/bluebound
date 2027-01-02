const { atan2, hypot, max, PI, round, sin } = Math

/** Where a hollow lies in the rock: x, z, metres from its middle to its rim, and how deep it is. */
export type Basin = readonly [x: number, z: number, radius: number, depth: number]

/** A hollow that keeps its water when the tide goes out. */
export interface Pool {
  x: number
  z: number
  radius: number
  /** Height of its water once the sea has left it. */
  level: number
}

/** Metres of raised rock round a pool. */
const RIM = 1.7

const uneven = (x: number, z: number, angle: number) => 1 + 0.12 * sin(3 * angle + x) + 0.08 * sin(5 * angle + z)

/** Cuts basins into the ground, and closes their rims so that they hold water. */
export function carve(heights: Float32Array, grid: { x: number; z: number; width: number; cell: number }, basins: readonly Basin[]): Pool[] {
  return basins.map(([x, z, radius, depth]) => {
    const at = (u: number, v: number) => round((v - grid.z) / grid.cell) * grid.width + round((u - grid.x) / grid.cell)
    let rim = 0
    for (let n = 0; n < 24; n++) rim += heights[at(x + (radius + 0.5) * sin((n * PI) / 12), z + (radius + 0.5) * sin((n * PI) / 12 + PI / 2))]! / 24
    const level = rim - 0.05
    const far = radius * 1.25 + RIM
    for (let v = z - far; v <= z + far; v += grid.cell) {
      for (let u = x - far; u <= x + far; u += grid.cell) {
        const a = at(u, v)
        const dx = grid.x + (a % grid.width) * grid.cell - x, dz = grid.z + Math.floor(a / grid.width) * grid.cell - z
        const edge = radius * uneven(x, z, atan2(dz, dx)), d = hypot(dx, dz)
        if (d < edge) heights[a] = level - 0.04 - depth * (1 - (d / edge) ** 2) ** 0.7
        else if (d < edge + RIM) heights[a] = max(heights[a]!, level + 0.05 - 0.05 * max(0, d - edge - 1.45))
      }
    }
    return { x, z, radius, level }
  })
}

export function poolAt(pools: readonly Pool[], x: number, z: number): Pool | undefined {
  for (const p of pools) if (hypot(x - p.x, z - p.z) < p.radius * 1.25) return p
  return undefined
}

/** Height of the water at a place: that of the sea, or of the pool that it left behind. `still` is the sea without its waves. */
export function standing(pools: readonly Pool[], x: number, z: number, ground: number, sea: number, still: number): number {
  const pool = poolAt(pools, x, z)
  return pool && ground < pool.level && bare(pool, still) ? pool.level : sea
}

/** Metres that the sea stands lower than a pool that it has left. */
export const APART = 0.05

/** Whether the sea has gone out far enough to leave a pool by itself. */
export const bare = (pool: Pool, level: number): boolean => level < pool.level - APART
