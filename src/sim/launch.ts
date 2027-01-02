import type { Entry, SiteInfo } from '../site/site'
import { CRAFTS, HULLS, seaward, type CraftKind } from './craft'
import { edge } from './step'
import type { Environment, Terrain } from './types'

/** Where a craft lies on the sand, pointing at the water. */
export interface Launch {
  x: number
  z: number
  yaw: number
}

const { sin, cos, hypot } = Math

/** Least width of open water, in metres, that each needs to be any use. */
const ROOM: Record<CraftKind, number> = { kayak: 70, paddleboard: 45, sail: 160 }

/** Why a craft cannot be used at a place at all, or nothing. */
export function refusal({ bounds, sea, ice }: Pick<Environment, 'bounds'> & { sea?: { river?: unknown } | undefined; ice?: unknown }, kind: CraftKind): string {
  if (sea?.river && kind === 'sail') return 'Trees keep the wind off this river. Take a kayak or a board instead.'
  if (ice && kind === 'sail') return 'Nobody sails a dinghy among drifting ice. Take a kayak.'
  const xs = bounds.water.map(([x]) => x), zs = bounds.water.map(([, z]) => z)
  const narrow = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))
  if (narrow >= ROOM[kind]) return ''
  return kind === 'sail' ? 'There is too little room to sail here.' : 'There is too little room to paddle here.'
}

/** Whether a hull can be dragged from a place to water that floats it, heading `yaw`. */
function clear(env: Environment, x: number, z: number, yaw: number): boolean {
  const { terrain, bounds } = env
  let ground = terrain.heightAt(x, z)
  for (let far = 0.5; far < 115; far += 0.5) {
    const px = x - sin(yaw) * far, pz = z - cos(yaw) * far
    const next = terrain.heightAt(px, pz)
    if (Math.abs(next - ground) > 0.3 || (terrain.roofAt && terrain.roofAt(px, pz) < Infinity)) return false
    for (const side of [-0.8, 0.8]) if (terrain.heightAt(px + cos(yaw) * side, pz - sin(yaw) * side) > next + 0.35) return false
    ground = next
    if (ground < env.sea.level - 1.3) return edge(bounds.water, px, pz).inside
  }
  return false
}

/** Dry spots on the beach nearest to an entry, from which something can be launched, `gap` metres apart. */
export function launches(env: Environment, entry: Pick<Entry, 'x' | 'z'>, count: number, gap = 3.4, reach = 60): Launch[] {
  const { terrain } = env
  const found: Launch[] = []
  const sea = seaward(env, entry.x, entry.z)
  for (let n = 0; n * 1.7 < reach && found.length < count; n++) {
    // Leaves the way from the entry itself free.
    const along = (n % 2 ? 1 : -1) * (4.5 + Math.floor(n / 2) * 1.7)
    for (let down = -16; down < 40; down += 0.8) {
      const x = entry.x + cos(sea) * along - sin(sea) * down
      const z = entry.z - sin(sea) * along - cos(sea) * down
      const ground = terrain.heightAt(x, z)
      const dry = env.sea.level + 0.35 + Math.min(1, 1.1 * env.sea.reach(x, z))
      if (ground > dry + 0.28 || ground < dry) continue
      if (found.some((f) => hypot(f.x - x, f.z - z) < gap)) continue
      if (terrain.walls?.keepOut({ x, z }, 2.2)) continue
      const yaw = seaward(env, x, z)
      if (!clear(env, x, z, yaw)) continue
      found.push({ x, z, yaw })
      break
    }
  }
  return found
}

/** The entry with the nearest beach that suits, and the spots there. */
export function launchAt(env: Environment, entries: readonly Entry[], from: { x: number; z: number }, count: number): { entry: Entry; spots: Launch[] } | undefined {
  const near = entries.toSorted((a, b) => hypot(a.x - from.x, a.z - from.z) - hypot(b.x - from.x, b.z - from.z))
  for (const entry of near) {
    const spots = launches(env, entry, count)
    if (spots.length === count) return { entry, spots }
  }
  return undefined
}

/** Why a craft cannot be launched at a place, by its survey alone. Small waves stand in for those of the day. */
export function grounded({ info, terrain }: { info: Pick<SiteInfo, 'bounds' | 'river' | 'polar' | 'entries'>; terrain: Pick<Terrain, 'heightAt'> }, kind: CraftKind): string {
  const { bounds, entries } = info
  const no = refusal({ bounds, sea: { river: info.river }, ice: info.polar }, kind)
  if (no) return no
  const env = { bounds, terrain, sea: { level: 0, reach: () => 0.3 } } as unknown as Environment
  return launchAt(env, entries, entries[0]!, CRAFTS.length) ? '' : NO_BEACH
}
export const NO_BEACH = 'There is no beach here to launch it from.'

/** How far a hull reaches from its middle, in metres. */
export const reachOf = (kind: CraftKind) => HULLS[kind].length / 2
