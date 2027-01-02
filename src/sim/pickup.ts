import type { Boat } from './boat'
import type { Environment, World } from './types'
import { edge } from './step'

type Point = { x: number; z: number }
export interface Pickup {
  route: Point[]
  caller: string
  retries: number
  check: number
  last: Point
}

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const GRID = 6
const STOP = 6

/** A corridor wide enough to turn the hull at either end. */
function clear(a: Point, b: Point, env: Environment, avoid: Point[]) {
  const length = gap(a, b)
  if (!length) return true
  const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length
  const { terrain, bounds, sea } = env
  for (let d = 0; d < length + 3; d += 1.5) {
    const x = a.x + d * dx, z = a.z + d * dz
    const limit = edge(bounds.water, x, z)
    if (!limit.inside || limit.distance < 5) return false
    for (const p of avoid) if ((x - p.x) ** 2 + (z - p.z) ** 2 < 20) return false
    for (let side = -1.5; side <= 1.5; side += 1.5) {
      const u = x + dz * side, v = z - dx * side
      if (terrain.heightAt(u, v) > sea.level - 0.42 || (terrain.roofAt && terrain.roofAt(u, v) < Infinity)) return false
    }
  }
  return true
}

interface Node extends Point {
  parent?: Node
  cost: number
  score: number
}

/** Try a straight run first, then search around shoals and headlands. */
export function route(start: Point, to: Point, env: Environment, avoid: Point[] = []): Point[] {
  const first: Node = { x: start.x, z: start.z, cost: 0, score: gap(start, to) }
  const open = [first]
  const best = new Map<number, number>()
  let closest = first
  for (let k = 0; open.length && k < 4000; k++) {
    let index = 0
    for (let i = 1; i < open.length; i++) if (open[i]!.score < open[index]!.score) index = i
    const at = open[index]!
    open[index] = open[open.length - 1]!
    open.pop()
    const away = gap(at, to)
    if (away < gap(closest, to)) closest = at
    if (away <= STOP) break
    const end = { x: to.x + (at.x - to.x) * STOP / away, z: to.z + (at.z - to.z) * STOP / away }
    if ((k === 0 || k % 12 === 0 || away < 20) && clear(at, end, env, avoid)) {
      closest = { ...end, parent: at, score: 0, cost: 0 }
      break
    }
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
      if (!u && !v) continue
      const x = at.x + u * GRID, z = at.z + v * GRID
      const key = Math.round(x) * 65536 + Math.round(z)
      const cost = at.cost + GRID * Math.hypot(u, v)
      if ((best.get(key) ?? Infinity) <= cost || !clear(at, { x, z }, env, avoid)) continue
      best.set(key, cost)
      open.push({ x, z, cost, score: cost + gap({ x, z }, to) * 1.25, parent: at })
    }
  }
  if (gap(closest, to) > 30) return []
  const path: Point[] = []
  for (let node = closest; node.parent; node = node.parent) {
    if (path.length && clear(node.parent, path[0]!, env, avoid)) continue
    path.unshift({ x: node.x, z: node.z })
  }
  return path
}

export function call(b: Boat, world: World, env: Environment, caller: string, retries = 0) {
  const to = world.swimmers[caller]?.position
  if (!to || b.pilot || gap(b, to) <= STOP) return false
  const avoid: Point[] = []
  for (const id in world.swimmers) {
    const s = world.swimmers[id]!
    if (id !== caller && !s.passage && s.mode !== 'walk' && s.position.y > env.sea.level - 1.5 && gap(s.position, b) > 5) avoid.push(s.position)
  }
  const path = route(b, to, env, avoid)
  if (!path.length) return false
  b.pickup = { retries, route: path, caller, check: world.time + 8, last: { x: b.x, z: b.z } }
  return true
}

export function autopilot(b: Boat, world: World, env: Environment, limit: number) {
  const trip = b.pickup!
  const s = world.swimmers[trip.caller]
  if (!s || s.vitals?.out || b.pilot || s.passage || gap(b, s.position) <= STOP) {
    b.pickup = undefined
    return
  }
  if (world.time > trip.check) {
    const stuck = gap(b, trip.last) < 2
    if (stuck || gap(s.position, trip.route[trip.route.length - 1]!) > 14) {
      b.pickup = undefined
      if (!stuck || trip.retries < 2) call(b, world, env, trip.caller, stuck ? trip.retries + 1 : 0)
      return
    }
    trip.retries = 0
    trip.check = world.time + 8
    trip.last = { x: b.x, z: b.z }
  }
  if (gap(b, trip.route[0]!) < 1.3) trip.route.shift()
  const at = trip.route[0]
  if (!at) {
    b.pickup = undefined
    return
  }
  const angle = Math.atan2(b.x - at.x, b.z - at.z) - b.yaw
  const error = Math.atan2(Math.sin(angle), Math.cos(angle))
  let speed = Math.min(7.6, gap(b, at) * 0.52)
  for (const id in world.swimmers) {
    const other = world.swimmers[id]!
    if (other.passage || other.mode === 'walk') continue
    speed = Math.min(speed, Math.max(0.45, (gap(b, other.position) - 4) * 0.24))
  }
  return { forward: Math.abs(error) > 0.4 ? 0 : speed / limit, strafe: Math.max(-1, Math.min(1, -error * 2.1)) }
}
