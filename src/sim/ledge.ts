import { TICK, type Environment, type Intent, type Swimmer } from './types'

/** Someone pushing themselves up out of the water onto an edge beside it. */
export interface Haul {
  /** Seconds since it began. */
  time: number
  fromX: number
  fromY: number
  fromZ: number
  toX: number
  toY: number
  toZ: number
}

/** How high an edge arms can push a body over, and how near it must be, in metres. */
const HIGH = 1.25
const NEAR = 0.95
/** Seconds to rise with straight arms, and to have both feet up. */
const RISE = 0.75
const DONE = 1.5

const { sin, cos, min, max } = Math
const ease = (t: number) => t * t * (3 - 2 * t)

/** The edge in front of somebody afloat, if there is one they could climb. */
export function edgeAhead(s: Swimmer, env: Environment, yaw: number): { x: number; y: number; z: number } | undefined {
  const { position: p } = s
  const { terrain, bounds } = env
  const level = env.sea.height(p.x, p.z, 0, terrain.heightAt(p.x, p.z))
  for (let d = 0.2; d <= NEAR; d += 0.15) {
    const x = p.x - sin(yaw) * d, z = p.z - cos(yaw) * d
    const top = terrain.heightAt(x, z)
    if (top < level + 0.1) continue
    // Half a step further in, where the feet go.
    const X = x - sin(yaw) * 0.4, Z = z - cos(yaw) * 0.4
    const y = terrain.heightAt(X, Z)
    if (y > level + HIGH || y < level + 0.1 || y > bounds.maxLandHeight || Math.abs(y - terrain.heightAt(X - sin(yaw) * 0.2, Z - cos(yaw) * 0.2)) > 0.25) return
    // A slope that can be walked up needs no climbing.
    if (terrain.heightAt(x + sin(yaw) * 0.6, z + cos(yaw) * 0.6) > level - 0.7) return
    return { x: X, y, z: Z }
  }
  return undefined
}

/** Takes over from the strokes while somebody climbs out. Returns whether it did. */
export function hauling(s: Swimmer, intent: Intent | undefined, env: Environment): boolean {
  const { position: p, velocity: v } = s
  if (!s.haul) {
    // In the sea, waves and rock make this no way to get out.
    // An edge of flat ice is as good as the side of a pool.
    if (((env.waters?.body ?? 'sea') === 'sea' && env.terrain !== env.ice?.over) || !intent || s.ride || s.passage || s.vitals?.out) return false
    const to = s.mode === 'wade' || (s.mode === 'surface' && p.y > -0.5) ? edgeAhead(s, env, intent.yaw) : undefined
    s.atEdge = !!to
    if (!to || !(intent.vertical > 0.5)) return false
    s.haul = { time: 0, fromX: p.x, fromY: p.y, fromZ: p.z, toX: to.x, toY: to.y, toZ: to.z }
  }
  const h = s.haul
  h.time += TICK
  const up = ease(min(1, h.time / RISE))
  const over = ease(min(1, max(0, (h.time - RISE * 0.7) / (DONE - RISE * 0.7))))
  const yaw = Math.atan2(h.fromX - h.toX, h.fromZ - h.toZ)
  s.yaw += Math.atan2(sin(yaw - s.yaw), cos(yaw - s.yaw)) * 9 * TICK
  s.pitch *= 0.9
  s.prone = max(0, s.prone - 2.2 * TICK)
  // Soles hang below the edge until the arms are straight, and then step up onto it.
  const hang = h.toY - 0.62 * s.height
  const low = h.fromY + (hang - h.fromY) * up
  const before = { x: p.x, y: p.y, z: p.z }
  p.x = h.fromX + (h.toX - h.fromX) * over
  p.z = h.fromZ + (h.toZ - h.fromZ) * over
  // Feet must be up by the time they reach the edge.
  const way = Math.hypot(h.toX - h.fromX, h.toZ - h.fromZ)
  p.y = max(low + (h.toY - low) * ease(min(1, over / max(0.3, 1 - 0.45 / way))), env.terrain.heightAt(p.x, p.z))
  v.x = (p.x - before.x) / TICK
  v.y = (p.y - before.y) / TICK
  v.z = (p.z - before.z) / TICK
  s.effort += (0.7 - s.effort) * 5 * TICK
  s.immersion = max(0, min(1, -p.y / s.height))
  s.mode = h.time < DONE ? 'wade' : 'walk'
  s.grounded = false
  if (h.time >= DONE) {
    Object.assign(p, { x: h.toX, y: h.toY, z: h.toZ })
    Object.assign(v, { x: 0, y: 0, z: 0 })
    s.prone = 0
    s.grounded = true
    s.haul = undefined
  }
  return true
}
