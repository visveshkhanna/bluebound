import type { Traits } from '../traits'
import { clamp, cos, hypot, max, min, mix, sin, smooth, type Animal, type Person, type Scene } from './animal'

/** Metres at which something the size of a person shows at a place. */
export function visibility(s: Scene, x: number, z: number): number {
  const clear = mix(s.clear[0], s.clear[1], smooth(1.5, 9, s.sea.level - s.terrain.heightAt(x, z)))
  return clear * 1.15 * (0.28 + 0.72 * s.light)
}

/** Whether the bottom stands between two points. */
function hidden(s: Scene, a: Animal, p: { x: number; y: number; z: number }): boolean {
  const q = a.position
  for (const t of [0.3, 0.55, 0.8]) {
    if (s.terrain.heightAt(mix(q.x, p.x, t), mix(q.z, p.z, t)) > mix(q.y, p.y, t) + 0.25) return true
  }
  return false
}

export const gapTo = (a: Animal, p: { x: number; y: number; z: number }) => hypot(p.x - a.position.x, p.y - a.position.y, p.z - a.position.z)

/** How clearly an animal makes out a swimmer, 0 to 1, by eye, ear and nose. */
export function perceive(a: Animal, traits: Traits, s: Scene, p: Person, gap = gapTo(a, p)): number {
  if (!p.wet) return 0
  const { sight, hearing, smell } = traits.senses
  const loud = hearing * p.noise
  const scent = smell * p.blood
  const eye = min(sight, visibility(s, a.position.x, a.position.z))
  if (gap > max(loud, scent, eye)) return 0
  let clarity = 0
  if (gap < eye) {
    const ahead = ((p.x - a.position.x) * sin(a.yaw) + (p.z - a.position.z) * cos(a.yaw)) / max(0.1, gap)
    // Blind only straight behind. Anything close is felt through the water.
    if ((ahead > -0.85 || gap < 2) && !hidden(s, a, p)) clarity = 1 - (gap / eye) ** 2
  }
  return clamp(max(clarity, loud > gap ? 0.6 * (1 - gap / loud) : 0, scent > gap ? 0.8 * (1 - gap / scent) : 0))
}

/** Recalls a swimmer, making its acquaintance if need be. */
export function know(a: Animal, s: Scene, p: Person) {
  const memory = (a.memory[p.id] ??= { x: p.x, y: p.y, z: p.z, at: s.time, since: s.time, trust: 0 })
  // Coming back after a long time is meeting anew.
  if (s.time - memory.at > 40) memory.since = s.time
  memory.x = p.x
  memory.y = p.y
  memory.z = p.z
  memory.at = s.time
  return memory
}

export function forget(a: Animal, s: Scene): void {
  for (const id in a.memory) if (s.time - a.memory[id]!.at > 300) delete a.memory[id]
}

/** Whether a swimmer looks towards an animal, in water clear enough to see it. */
export function watched(a: Animal, s: Scene, p: Person): boolean {
  const gap = gapTo(a, p)
  if (gap > visibility(s, p.x, p.z) * 1.1 + a.length * 0.5) return false
  const { x, y, z } = a.position
  return ((x - p.x) * p.lookX + (y - p.y) * p.lookY + (z - p.z) * p.lookZ) / max(0.3, gap) > 0.8
}

/** Whether a swimmer has an animal plainly in view: well inside the picture, large in it, and near enough for the water and the light. */
export function plain(a: Animal, s: Scene, p: Person): boolean {
  const { x, y, z } = a.position
  const gap = hypot(x - p.x, z - p.z)
  if (gap > min(max(3.2, 0.7 * visibility(s, x, z)) + a.length * 0.2, a.length * 2.6)) return false
  const flat = hypot(p.lookX, p.lookZ)
  if ((x - p.x) * p.lookX + (z - p.z) * p.lookZ < 0.82 * gap * flat) return false
  if (Math.abs(Math.atan2(y - p.y, gap) - Math.atan2(p.lookY, flat)) > 0.5) return false
  // From above the surface only what breaks it can be told apart.
  return p.over ? y > s.sea.height(x, z, s.time, s.terrain.heightAt(x, z)) - a.build.deep * a.length - 0.3 : !hidden(s, a, p)
}

/** How much a swimmer bothers an animal that does not hunt it: 0 not at all, 1 right at the limit, more is too close. */
export function pressure(a: Animal, traits: Traits, p: Person, gap: number): number {
  const closing = ((a.position.x - p.x) * (p.vx - a.velocity.x) + (a.position.y - p.y) * (p.vy - a.velocity.y) + (a.position.z - p.z) * (p.vz - a.velocity.z)) / max(0.3, gap)
  const trust = a.memory[p.id]?.trust ?? 0
  const room = traits.space * (1 + 0.75 * p.noise + 0.45 * clamp(closing - 0.4, 0, 2)) * (1 - 0.4 * trust)
  return room / max(0.2, gap - a.length * 0.4)
}

export interface Notice {
  person?: Person
  gap: number
  /** As from `pressure`. */
  press: number
}
const found: Notice = { gap: Infinity, press: 0 }

/** The swimmer that bothers the animal most, or else the nearest it knows of. */
export function notice(a: Animal, traits: Traits, s: Scene): Notice {
  found.person = undefined
  found.gap = Infinity
  found.press = 0
  const reach = max(traits.senses.sight, traits.senses.hearing * 0.6)
  for (const p of s.people) {
    if (!p.wet || Math.abs(p.x - a.position.x) > reach || Math.abs(p.z - a.position.z) > reach) continue
    const gap = gapTo(a, p)
    if (perceive(a, traits, s, p, gap) <= 0.02) continue
    const memory = know(a, s, p)
    const press = pressure(a, traits, p, gap)
    memory.trust = clamp(memory.trust + (press > 1 ? -0.02 : p.noise < 0.35 && gap < 9 ? 0.0016 : 0))
    if (press <= found.press) continue
    found.person = p
    found.gap = gap
    found.press = press
  }
  return found
}

/** The nearest hunter an animal is aware of. */
export function menace(a: Animal, s: Scene, far: number): Animal | undefined {
  let best: Animal | undefined
  let nearest = far
  for (const b of s.animals) {
    if (b.kind !== 'hunter' || b === a) continue
    const gap = gapTo(a, b.position)
    if (gap > nearest) continue
    nearest = gap
    best = b
  }
  return best
}
