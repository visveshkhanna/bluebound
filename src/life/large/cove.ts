import type { Terrain, World } from '../../sim/types'
import type { Sea } from '../../sim/waves'

interface Place {
  x: number
  z: number
  heading: number
}

export type SeaLion = Place & { length: number; offset: number } & (
  | { pose: 'sit' | 'lie' }
  | { pose: 'swim'; radius: number }
)

export interface Gathering extends Place {
  radius: number
  count: number
}

type Water = { terrain: Pick<Terrain, 'heightAt'>; sea: Pick<Sea, 'height'> }

const { PI, sin, cos, atan2, min, max, hypot, abs } = Math
const TURN = 2 * PI

function smooth(x: number) {
  const u = min(1, max(0, x))
  return u * u * (3 - 2 * u)
}

function oval(home: Place, a: number, long: number, wide: number) {
  const x = wide * cos(a), z = long * sin(a)
  const c = cos(home.heading), s = sin(home.heading)
  return {
    x: home.x + x * c + z * s,
    z: home.z + z * c - x * s,
    yaw: home.heading + atan2(-wide * sin(a), long * cos(a)),
  }
}

export function leopardShark(home: Gathering, i: number, terrain: Water['terrain'], time: number) {
  const seed = i * 2.4 + home.heading
  const length = 1.35 + 0.15 * sin(seed)
  const pace = time * 0.61 / home.radius
  const a = pace + (i + 0.13 * sin(seed) + 0.045 * sin(pace * 1.4 + seed)) * TURN / home.count
  const { x, z, yaw } = oval(home, a, home.radius + 1.65 * sin(seed), home.radius * 0.62 + 1.15 * cos(seed))
  const bed = (d: number) => terrain.heightAt(x + d * sin(yaw), z + d * cos(yaw))
  const y = bed(0) + 0.37 + 0.08 * sin(seed + time * 0.36) + 0.15 * (1 + cos(seed))
  const pitch = atan2(bed(0.56) - bed(-0.56), 1.12)
  const beat = time * (4.3 + 0.3 * sin(seed)) + seed + 0.36 * sin(time * 0.65 + seed)
  return { x, y, z, yaw, pitch, length, beat, bank: 0.04 + 0.11 * sin(a) ** 4 }
}

// Age of the most recent call in a short bout, also used to open the jaw.
export function bark(home: SeaLion, time: number) {
  if (home.pose !== 'sit') return Infinity
  const period = 41 + 9 * sin(home.offset)
  const t = (time + home.offset) % period
  const gap = 0.73 + 0.08 * cos(home.offset)
  return t - min(2, Math.floor(t / gap)) * gap
}

export function seaLion(home: SeaLion, { terrain, sea }: Water, time: number) {
  const t = time + home.offset
  const { length, heading } = home
  if (home.pose !== 'swim') {
    const { x, z } = home
    const along = (d: number) => terrain.heightAt(x + d * sin(heading), z + d * cos(heading))
    const across = (d: number) => terrain.heightAt(x + d * cos(heading), z - d * sin(heading))
    const pitch = atan2(along(0.45) - along(-0.45), 0.9)
    const bank = atan2(across(0.4) - across(-0.4), 0.8)
    const call = bark(home, time)
    const jaw = smooth(call / 0.08) * smooth((0.36 - call) / 0.22)
    const scratch = home.pose === 'sit' ? smooth((2.2 - abs(t % 27 - 13)) / 0.7) : 0
    const shift = sin(t * 0.39) * smooth(0.6 + sin(t * 0.28))
    return { x, y: along(0), z, yaw: heading, pitch, bank, length, jaw, scratch, shift, t, pose: home.pose }
  }

  const { radius } = home
  const cycle = radius * 3.45
  const stroke = t * 3.48 + 0.28 * sin(t * 0.9)
  const effort = smooth(0.66 + 1.1 * cos(t * 0.83))
  const a = TURN * (t + 0.09 * effort * sin(stroke) + 0.38 * sin(t * 0.83)) / cycle
  const { x, z, yaw } = oval(home, a, radius, radius * 0.58)
  const floor = terrain.heightAt(x, z)
  const surface = sea.height(x, z, time, floor)
  const age = t % cycle - cycle * 0.5
  const breath = smooth((4 - abs(age)) / 3)
  const deep = max(floor + 0.82, -1.6 + 0.38 * sin(t * 0.62))
  const y = deep + (surface - 0.115 * length - deep) * breath
  const pitch = 0.14 * cos(t * 0.62) * (1 - breath) + 0.29 * breath - 0.46 * smooth((1.7 - abs(age - 2.1)) / 1.35)
  const bank = (0.17 + 0.93 * sin(a) ** 6) * (1 - breath) + TURN * smooth((t % cycle - cycle * 0.69) / 2.8)
  return { x, y, z, yaw, pitch, bank, length, stroke, effort, breath, surface, age, t, pose: home.pose }
}

// The animals keep their course. Slide walkers and swimmers around their bodies.
export function clearSeaLions(homes: SeaLion[], water: Water, world: World) {
  for (const home of homes) {
    const p = seaLion(home, water, world.time)
    for (const id in world.swimmers) {
      const s = world.swimmers[id]!
      const at = s.position
      const dx = at.x - p.x, dz = at.z - p.z
      if (s.passage || abs(dx) > 3 || abs(dz) > 3) continue
      const afloat = p.pose === 'swim'
      const dy = at.y + (1 - s.prone) * s.height * 0.5 - p.y - (afloat ? 0 : 0.42)
      const reach = 0.59 + s.height * (0.5 - s.prone * 0.33)
      if (abs(dy) >= reach) continue
      const room = p.length * 0.54 + 0.38 + s.prone * 0.93
      const d = hypot(dx, dz)
      const gap = room * Math.sqrt(1 - (dy / reach) ** 4) - d
      if (gap <= 0) continue
      at.x += gap * (d ? dx / d : 1)
      at.z += gap * (d ? dz / d : 0)
      const ground = water.terrain.heightAt(at.x, at.z)
      at.y = s.grounded ? ground : max(at.y, ground)
    }
  }
}
