import { edge } from './step'
import { TICK as dt, type Environment, type Intent, type Swimmer, type World } from './types'

/** Someone sitting in an inflated ring, feet up, who goes where the water goes. */
export interface Tube {
  /** Metres floated so far. */
  metres: number
  /** Radians per second. */
  spin: number
  look: number
}

const { sin, cos, min, max, hypot, atan2 } = Math
/** Metres of water it needs, and half its width. */
const DEEP = 0.35
export const RING = 0.56
/** Height of the soles of whoever sits in it, over the water. */
const SIT = -0.5
const normal = { x: 0, y: 0, z: 0 }
const flow = { x: 0, z: 0 }

/** Whether there is water enough to sit in a tube at a place. */
export const floats = ({ terrain, sea }: Environment, x: number, z: number): boolean => sea.level - terrain.heightAt(x, z) > DEEP

export function sit(s: Swimmer, look = 0): void {
  s.tube = { metres: 0, spin: 0.1, look }
  Object.assign(s, { mode: 'walk', prone: 0, pitch: 0, immersion: 0, grounded: true, effort: 0 })
}

/** Slips out of it into the water. */
export function slip(s: Swimmer, env: Environment): void {
  s.tube = undefined
  s.grounded = false
  s.position.y = max(env.terrain.heightAt(s.position.x, s.position.z), env.sea.level - 1.1)
}

/** Moves whoever sits in a tube. False for everyone else. */
export function tubing(s: Swimmer, input: Intent | undefined, world: World, env: Environment): boolean {
  const { tube, position: p, velocity: v } = s
  if (!tube) return false
  const { terrain, sea, bounds } = env
  const ground = terrain.heightAt(p.x, p.z)
  const level = sea.height(p.x, p.z, world.time, ground)
  sea.flow(p.x, level - 0.1, p.z, world.time, ground, flow)
  const forward = max(-1, min(1, input?.forward ?? 0)), side = max(-1, min(1, input?.strafe ?? 0))
  const yaw = input?.yaw ?? s.yaw
  // Hands for paddles: enough to pick a line, not to go back up the river.
  const push = 0.34
  const ax = (-sin(yaw) * forward + cos(yaw) * side) * push, az = (-cos(yaw) * forward - sin(yaw) * side) * push
  s.effort += (min(1, hypot(forward, side)) * 0.5 - s.effort) * 3 * dt
  v.x += ((flow.x - v.x) * 0.9 + ax) * dt
  v.z += ((flow.z - v.z) * 0.9 + az) * dt
  v.y = 0
  let x = p.x + v.x * dt, z = p.z + v.z * dt
  const next = terrain.heightAt(x, z)
  if (sea.level - next < DEEP + 0.15) {
    // Bumps along the bank, turning as it goes.
    terrain.normalAt(x, z, normal)
    const long = hypot(normal.x, normal.z) || 1
    const nx = normal.x / long, nz = normal.z / long
    const into = min(0, v.x * nx + v.z * nz)
    v.x -= nx * into * 1.3
    v.z -= nz * into * 1.3
    tube.spin += into * (nx * v.z - nz * v.x) * 2
    x = p.x + v.x * dt + nx * 0.004
    z = p.z + v.z * dt + nz * 0.004
  }
  const at = { x, z }
  if (sea.river?.keepOff(at, v, RING)) tube.spin += 0.02 * (v.x - v.z)
  ;({ x, z } = at)
  for (const id in world.swimmers) {
    const o = world.swimmers[id]!
    if (o === s || !o.tube) continue
    const ox = x - o.position.x, oz = z - o.position.z
    const gap = hypot(ox, oz) || 0.01
    if (gap >= 2 * RING) continue
    const push = min(0.01, (2 * RING - gap) / 2) / gap
    x += ox * push
    z += oz * push
    v.x += ox * push
    v.z += oz * push
  }
  const { inside, distance, nx, nz } = edge(bounds.water, x, z)
  if (!inside || distance < 6) {
    const k = (inside ? 1 : -1) / max(0.01, distance)
    const out = min(0, v.x * nx * k + v.z * nz * k)
    v.x -= nx * k * out
    v.z -= nz * k * out
    x = p.x + v.x * dt
    z = p.z + v.z * dt
  }
  const under = terrain.heightAt(x, z)
  if (sea.level - under > DEEP || under < ground) {
    tube.metres += hypot(x - p.x, z - p.z)
    p.x = x
    p.z = z
  }
  p.y = level + SIT
  // With hands at work it comes round to where they paddle.
  const wants = hypot(forward, side) > 0.2 ? atan2(-ax, -az) : undefined
  const turn = wants === undefined ? 0 : atan2(sin(wants - s.yaw), cos(wants - s.yaw)) * 1.2
  tube.spin += (turn + 0.1 * sin(world.time * 0.11 + tube.look * 2) - tube.spin) * 0.8 * dt
  tube.spin = max(-0.8, min(0.8, tube.spin))
  s.yaw += tube.spin * dt
  Object.assign(s, { mode: 'walk', prone: 0, pitch: 0, immersion: 0, grounded: true })
  return true
}
