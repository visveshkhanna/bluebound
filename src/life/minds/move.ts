import { TICK, type Bounds } from '../../sim/types'
import { abs, asin, atan2, clamp, cos, exp, hypot, max, min, sin, smooth, turnTo, type Animal, type Scene } from './animal'

/** Share of the gap closed in one tick at a given rate a second. */
export const ease = (rate: number) => 1 - exp(-rate * TICK)

/** Metres kept from the edge of the place. */
const MARGIN = 6

export function inside(water: Bounds['water'], x: number, z: number, margin = MARGIN): boolean {
  let odd = false
  for (let i = 0, j = water.length - 1; i < water.length; j = i++) {
    const [a, b] = water[i]!
    const [c, d] = water[j]!
    if (b > z !== d > z && x < a + ((z - b) * (c - a)) / (d - b)) odd = !odd
    const u = c - a
    const v = d - b
    const t = clamp(((x - a) * u + (z - b) * v) / (u * u + v * v))
    if (hypot(x - a - t * u, z - b - t * v) < margin) return false
  }
  return odd
}

/** Whether there is water enough at a place, under the open sky and within bounds. */
export function open(a: Pick<Animal, 'build'>, s: Scene, x: number, z: number): boolean {
  if (s.topAt(x, z) > s.sea.level - a.build.draft) return false
  return !(!a.build.ice && s.terrain.roofAt && s.terrain.roofAt(x, z) < Infinity) && inside(s.water, x, z)
}

const FAN = [0, 0.35, 0.7, 1.1, 1.6, 2.2, 2.8]

/** The heading nearest to the wanted one that leads nowhere bad within `far` metres. */
export function clearWay(a: Animal, s: Scene, yaw: number, far: number): number {
  const { x, z } = a.position
  const free = (to: number) => open(a, s, x + sin(to) * far, z + cos(to) * far) && open(a, s, x + sin(to) * far * 0.45, z + cos(to) * far * 0.45)
  for (const turn of FAN) {
    // Having chosen a side it keeps to it, or it would dither in front of a rock.
    if (free(yaw + a.side * turn)) return yaw + a.side * turn
    if (turn && free(yaw - a.side * turn)) {
      a.side = -a.side
      return yaw + a.side * turn
    }
  }
  return atan2(a.home.x - x, a.home.z - z)
}

/** Aims at a point. Returns how far off it is. */
export function head(a: Animal, x: number, z: number): number {
  const dx = x - a.position.x
  const dz = z - a.position.z
  a.aim.yaw = atan2(dx, dz)
  return hypot(dx, dz)
}

/** Ground under the nose, the middle and the tail, at its highest. */
export function bottom(a: Animal, s: Scene): number {
  const { x, z } = a.position
  const r = a.length * 0.45
  const u = sin(a.yaw) * r
  const v = cos(a.yaw) * r
  return max(s.topAt(x, z), s.topAt(x + u, z + v), s.topAt(x - u, z - v))
}

export const level = (s: Scene, x: number, z: number) => s.sea.height(x, z, s.time, s.terrain.heightAt(x, z))

/** One tick of pushing and turning towards the aim, with the momentum of a body its size. `haste` stretches what it can do. */
export function row(a: Animal, s: Scene, haste = 1): void {
  const { build, aim, pose } = a
  const fast = clamp(aim.speed, 0, build.burst)
  a.speed += clamp(fast - a.speed, -build.push * 0.7 * TICK, build.push * haste * TICK)
  const pace = a.speed / build.cruise
  const most = build.turn * haste * clamp(0.3 + 0.7 * pace, 0.3, 1.15)
  a.turning += (clamp(turnTo(a.yaw, aim.yaw) * 2, -most, most) - a.turning) * ease(3.4 * haste)
  a.yaw = turnTo(0, a.yaw + a.turning * TICK)
  const along = max(0.55 * a.speed, Math.sqrt(max(0, a.speed * a.speed - a.rise * a.rise)))
  travel(a, s, sin(a.yaw) * along * TICK, cos(a.yaw) * along * TICK)

  const gliding = pace < 1.5 ? build.glide * smooth(0.1, 0.8, sin(a.beat * 0.21 + a.rank * 2)) : 0
  const work = clamp(0.35 + 0.35 * pace + (fast - a.speed) / max(0.3, build.cruise), 0.12, 1) * (1 - gliding)
  pose.effort += (work - pose.effort) * ease(2.5)
  a.beat += (build.idle + build.stride * a.speed) * TICK
}

/** One tick of swimming towards the aim, up and down as well. `tilt` raises the head without climbing. */
export function swim(a: Animal, s: Scene, haste = 1, tilt = 0, lid = 0): void {
  const { build, position: p, aim } = a
  row(a, s, haste)
  const climb = sin(build.climb) * max(0.16 * build.cruise, a.speed)
  a.rise += (clamp((aim.y - p.y) * 1.1, -climb, climb) - a.rise) * ease(2.4 * haste)
  settle(a, s, lid)
  const lean = clamp(asin(clamp(a.rise / max(a.speed, 0.35 * build.cruise, 1e-3), -0.95, 0.95)), -build.climb, build.climb)
  a.pitch += (lean + tilt - a.pitch) * ease(3.5)
  const pace = min(2, a.speed / build.cruise)
  a.roll += (clamp(-a.turning * (0.16 + 0.27 * pace) * build.bank, -1.1, 1.1) - a.roll) * ease(3)
}

/** Moves sideways unless rock, the beach or the edge of the place is in the way, and then slides along it. */
export function travel(a: Animal, s: Scene, dx: number, dz: number): void {
  const p = a.position
  const free = (x: number, z: number) => open(a, s, x, z) || s.topAt(x, z) < s.topAt(p.x, p.z) - 1e-5
  if (free(p.x + dx, p.z + dz)) {
    p.x += dx
    p.z += dz
  } else if (free(p.x + dx, p.z)) p.x += dx
  else if (free(p.x, p.z + dz)) p.z += dz
  else a.speed *= 0.9
}

/** Keeps the whole body between the bottom and the surface. */
export function settle(a: Animal, s: Scene, lid = 0): void {
  const p = a.position
  const thick = a.build.deep * a.length
  const tip = abs(sin(a.pitch)) * a.length * 0.42
  const before = p.y
  const low = bottom(a, s) + thick + 0.06 + tip * 0.5
  const roof = a.build.ice && s.terrain.roofAt ? s.terrain.roofAt(p.x, p.z) - 0.1 : Infinity
  const high = min(level(s, p.x, p.z) - 0.05 + lid, roof) - thick
  let y = p.y + a.rise * TICK
  // Eased, so that a rock under the nose lifts the body instead of throwing it.
  if (y > high) y = max(high, y - max(0.9, a.speed) * TICK)
  if (y < low) y = min(low, y + max(0.9, a.speed * 1.2) * TICK)
  p.y = max(y, s.topAt(p.x, p.z) + thick + 0.01)
  if (abs(p.y - before) < 1e-9) a.rise *= 0.9
}

/** Height to swim at: `depth` metres down, but off the bottom by `room`. */
export function cruiseAt(a: Animal, s: Scene, depth: number, room: number): number {
  const { x, z } = a.position
  const ahead = max(1.5, a.length * 0.6 + a.speed * 1.4)
  const bed = max(bottom(a, s), s.topAt(x + sin(a.yaw) * ahead, z + cos(a.yaw) * ahead))
  return min(max(s.sea.level - depth, bed + room), s.sea.level - a.build.deep * a.length - 0.25)
}

/** Keeps its place beside something that moves: aims so as to be at x, z, going `speed` along `yaw`. */
export function keep(a: Animal, x: number, z: number, yaw: number, speed: number): number {
  const reach = max(2.5 * a.length, speed * 1.6)
  const dx = x - a.position.x
  const dz = z - a.position.z
  const along = dx * sin(yaw) + dz * cos(yaw)
  const gap = hypot(dx, dz)
  const astray = smooth(a.length, 9 * a.length, gap)
  const u = dx + sin(yaw) * reach * (1 - astray)
  const v = dz + cos(yaw) * reach * (1 - astray)
  a.aim.yaw = atan2(u, v)
  a.aim.speed = max(a.build.cruise * 0.35, speed + along * 0.6 + astray * a.build.cruise * 1.2) * (cos(turnTo(a.yaw, a.aim.yaw)) < 0 ? 0.6 : 1)
  return gap
}

/** Lies on the ground with the body fitted to its slope, `lift` metres above it. */
export function lie(a: Animal, s: Scene, lift: number, rate: number): void {
  const { x, z } = a.position
  const r = a.length * 0.34
  const u = sin(a.yaw) * r
  const v = cos(a.yaw) * r
  const front = s.topAt(x + u, z + v)
  const back = s.topAt(x - u, z - v)
  const left = s.topAt(x + v, z - u)
  const right = s.topAt(x - v, z + u)
  const mid = max(s.topAt(x, z), (front + back) / 2, (left + right) / 2)
  const near = ease(rate)
  a.position.y += (mid + lift - a.position.y) * near
  a.pitch += (clamp(atan2(front - back, 2 * r), -0.5, 0.5) - a.pitch) * near
  a.roll += (clamp(atan2(left - right, 2 * r), -0.5, 0.5) - a.roll) * near
}
