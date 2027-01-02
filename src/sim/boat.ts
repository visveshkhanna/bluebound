import { autopilot, type Pickup } from './pickup'
import { AFLOAT } from './step'
import { TICK as dt, type Environment, type Intent, type Swimmer, type Vec3, type World } from './types'

export interface Mooring {
  x: number
  z: number
  yaw: number
}
export interface Boat extends Mooring {
  y: number
  pitch: number
  roll: number
  speed: number
  throttle: number
  steer: number
  engine: boolean
  slap: number
  heave: number
  pilot?: string
  pickup?: Pickup
  splash?: Vec3 & { time: number; power: number }
}

export interface Passage {
  boat: number
  phase: 'climb' | 'helm' | 'launch' | 'flight' | 'glide'
  elapsed: number
  start: Vec3
  prone: number
  yaw: number
  dive: boolean
  steer: number
  roll: number
  pitch: number
}

export const createBoat = (at: Mooring): Boat => ({
  ...at,
  y: 0,
  pitch: 0,
  roll: 0,
  speed: 0,
  throttle: 0,
  steer: 0,
  engine: false,
  slap: 0,
  heave: 0,
})

const { sin, cos, abs, min, max, PI } = Math
const clamp = (x: number) => max(0, min(1, x))
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const angle = (a: number, b: number, t: number) => a + Math.atan2(sin(b - a), cos(b - a)) * t

export function point(b: Mooring, x: number, z: number) {
  return { x: b.x + cos(b.yaw) * x + sin(b.yaw) * z, z: b.z - sin(b.yaw) * x + cos(b.yaw) * z }
}

function water(b: Mooring, env: Environment) {
  const { x, z, yaw } = b
  const { terrain, bounds } = env
  // Leave room for the outboard and a swimmer jumping clear of either side.
  for (let i = 0; i < bounds.water.length; i++) {
    const [a, c] = bounds.water[i]!
    const [d, e] = bounds.water[(i + 1) % bounds.water.length]!
    const u = d - a,
      v = e - c
    const t = clamp(((x - a) * u + (z - c) * v) / (u * u + v * v))
    if ((x - a - t * u) ** 2 + (z - c - t * v) ** 2 < 25) return 0
  }
  const r = cos(yaw),
    f = sin(yaw)
  let depth = Infinity
  for (let j = -5; j <= 6; j++) {
    const width = j === -5 ? 0.32 : j === 6 ? 0.18 : 0.88
    for (let i = -2; i <= 2; i++) {
      const side = (i * width) / 2
      const px = x + r * side + (f * j) / 2
      const pz = z - f * side + (r * j) / 2
      depth = min(depth, env.sea.level - terrain.heightAt(px, pz))
      // Boats stay out of caves.
      if (terrain.roofAt && terrain.roofAt(px, pz) < Infinity) return 0
    }
  }
  return depth
}

/** Metres of water that a boat needs. */
const DRAFT = 0.28

/** The falling tide takes a boat along instead of leaving it on the sand. */
function ebb(b: Boat, env: Environment) {
  const { terrain } = env
  const d = 2.5
  const dx = terrain.heightAt(b.x - d, b.z) - terrain.heightAt(b.x + d, b.z)
  const dz = terrain.heightAt(b.x, b.z - d) - terrain.heightAt(b.x, b.z + d)
  const steep = Math.hypot(dx, dz)
  if (steep < 1e-4) return
  const x = b.x + (dx / steep) * 1.6 * dt, z = b.z + (dz / steep) * 1.6 * dt
  if (terrain.heightAt(x, z) > terrain.heightAt(b.x, b.z)) return
  b.x = x
  b.z = z
}

function drive(b: Boat, world: World, env: Environment, input?: Pick<Intent, 'forward' | 'strafe'>) {
  const depth = water(b, env)
  const limit = 1.6 + 8 * clamp((depth - 0.45) / 1.65)
  if (b.pickup) input = autopilot(b, world, env, limit)
  const thrust = min(1, max(-1, input?.forward || 0))
  b.engine = !!input && (!!thrust || abs(b.speed) > 0.1)
  b.throttle = mix(b.throttle, thrust, dt * 4)
  b.steer = mix(b.steer, min(1, max(-1, input?.strafe || 0)), dt * 5)
  const target = b.throttle * (b.throttle < 0 ? min(3, limit) : limit)
  b.speed = mix(b.speed, target, dt * (abs(target) < abs(b.speed) ? 2 : 0.8))
  if (!thrust && abs(b.speed) < 0.015) b.speed = 0
  const yaw = b.yaw - dt * b.steer * (b.pickup ? 1 : Math.tanh(b.speed * 0.8)) * 0.72
  const next = { ...point({ ...b, yaw }, 0, -b.speed * dt), yaw }
  const clear = water(next, env)
  // One that the ebb left in the shallows can still back out of them.
  let safe = clear >= DRAFT || (depth < DRAFT && clear > depth)
  for (const id in world.swimmers) {
    const s = world.swimmers[id]!
    if (s.passage || s.position.y + (1 - s.prone) * s.height < b.y - 0.64) continue
    const dx = s.position.x - next.x,
      dz = s.position.z - next.z
    if (dx * dx + dz * dz > 36) continue
    const side = dx * cos(yaw) - dz * sin(yaw)
    const aft = dx * sin(yaw) + dz * cos(yaw)
    if (abs(side) < 1.7 && abs(aft) < 4.8 && aft * b.speed < 0) {
      b.speed *= 0.92
      if (abs(aft) < 3.6) safe = false
    }
  }
  if (safe) Object.assign(b, next)
  else b.speed = 0
  if (depth < DRAFT) ebb(b, env)
  const sample = (side: number, aft: number) => {
    const { x, z } = point(b, side, aft)
    return env.sea.height(x, z, world.time, env.terrain.heightAt(x, z))
  }
  const bow = sample(0, -2),
    stern = sample(0, 2),
    left = sample(-0.9, 0),
    right = sample(0.9, 0)
  const lift = max((bow + stern + left + right) / 4, env.terrain.heightAt(b.x, b.z) + DRAFT)
  const rate = (lift - b.y) * 10
  b.slap = max(b.slap * 0.9, max(0, rate - b.heave) * abs(b.speed))
  b.heave = rate
  b.y += dt * rate
  b.pitch = mix(b.pitch, (bow - stern) / 4 + b.speed * 0.006, dt * 6)
  b.roll = mix(b.roll, (right - left) / 1.8 - b.steer * b.speed * 0.018, dt * 6)
}

export function boatsStep(world: World, intents: Readonly<Record<string, Intent>>, env: Environment) {
  for (const b of world.boats ?? []) {
    const pilot = b.pilot && world.swimmers[b.pilot]
    if (!pilot || !pilot.passage) b.pilot = undefined
    if (pilot) b.pickup = undefined
    const controls = pilot && pilot.passage?.phase === 'helm' ? intents[pilot.id] : undefined
    drive(b, world, env, controls)
  }
}

/** Puts someone at the wheel of a boat, as if they had come with it. */
export function atHelm(s: Swimmer, world: World, i: number): void {
  const b = world.boats![i]!
  b.pilot = s.id
  s.yaw = b.yaw
  Object.assign(s, { mode: 'walk', grounded: true, prone: 0, immersion: 0 })
  Object.assign(s.position, { ...point(b, 0, 0.68), y: b.y + 0.35 })
  s.passage = { boat: i, phase: 'helm', elapsed: 1, start: { ...s.position }, prone: 0, yaw: b.yaw, dive: false, steer: 0, roll: 0, pitch: 0 }
}

export function aboard(s: Swimmer, input: Intent | undefined, world: World, env: Environment): boolean {
  const p = s.position,
    v = s.velocity
  const press = !!input?.board && !s.boardHeld
  const jump = (input?.vertical ?? 0) > 0 && !s.jumpHeld
  s.jumpHeld = (input?.vertical ?? 0) > 0
  s.boardHeld = input?.board
  s.ladder = false
  s.nearBoat = false
  s.ladderAt = undefined
  const boats = world.boats ?? []
  for (let i = 0; !s.passage && i < boats.length; i++) {
    const b = boats[i]!
    const dx = p.x - b.x,
      dz = p.z - b.z
    if (!b.pilot && dx * dx + dz * dz < 144) {
      s.nearBoat = true
      s.ladderAt = point(b, 1.6, 1.35)
    }
    if (dx * dx + dz * dz > 25) continue
    const x = dx * cos(b.yaw) - dz * sin(b.yaw),
      z = dx * sin(b.yaw) + dz * cos(b.yaw)
    const width = 1.34 - max(0, -z - 1.45) * 0.52
    if (p.y + (1 - s.prone) * s.height > b.y - 0.52 && abs(x) < width && abs(z) < 3.04) {
      if (s.prone === 1 && abs(x) < width - 0.15 && abs(z) < 2.89) {
        p.y = b.y - 0.52
        v.y = min(0, v.y)
      } else if (width - abs(x) < 3.04 - abs(z)) Object.assign(p, point(b, Math.sign(x || 1) * width, z))
      else Object.assign(p, point(b, x, Math.sign(z) * 3.04))
    }
    if (b.pilot || abs(b.speed) > 0.6 || p.y < b.y - 1.55 || Math.hypot(x - 1.18, z - 1.35) > 1.65 || x < 0.8) continue
    s.ladder = true
    if (!press) continue
    b.pilot = s.id
    s.passage = {
      boat: i,
      phase: 'climb',
      elapsed: 0,
      start: { ...p },
      prone: s.prone,
      yaw: s.yaw,
      dive: false,
      steer: 0,
      roll: 0,
      pitch: 0,
    }
  }
  const a = s.passage
  if (!a) return false
  const b = boats[a.boat]!
  const t = (a.elapsed += dt)
  const deck = (x: number, z: number, height: number) => ({
    ...point(b, x, z),
    y: b.y + height + x * b.roll - z * b.pitch,
  })
  const place = (to: Vec3, weight = 1) => {
    for (const k of ['x', 'y', 'z'] as const) {
      const value = mix(a.start[k], to[k], weight)
      v[k] = (value - p[k]) / dt
      p[k] = value
    }
  }
  a.roll = b.roll
  a.pitch = b.pitch
  a.steer = b.steer
  s.grounded = false
  s.effort = 0
  if (a.phase === 'climb') {
    const lift = ease((t - 0.36) / 1.16),
      walk = ease((t - 1.42) / 1.25)
    const cross = ease((t - 1.03) / 0.63)
    const to = deck((1.52 - 0.79 * cross) * (1 - walk), 1.35 - 0.76 * walk, 0.34 + 0.34 * sin(PI * cross))
    const reach = ease(t / 0.58)
    to.y = mix(a.start.y, to.y, lift)
    place(to, reach)
    s.yaw = angle(angle(a.yaw, b.yaw + PI / 2, reach), b.yaw, walk)
    s.prone = a.prone * (1 - lift)
    s.immersion *= 1 - lift
    s.pitch *= 1 - reach
    if (t > 0.6) s.mode = 'walk'
    if (t >= 2.67) {
      a.phase = 'helm'
      a.elapsed = 0
    }
  } else if (a.phase === 'helm') {
    place(deck(0, 0.59, 0.34))
    s.yaw = b.yaw
    s.grounded = true
    if (press || jump) {
      a.phase = 'launch'
      a.elapsed = 0
      a.dive = (input?.pitch ?? 0) < -0.48 || (input?.vertical ?? 0) < 0 || !!input?.dive
    }
  } else if (a.phase === 'launch') {
    const out = ease(t / 0.78)
    place(deck(out, 0.59, 0.34 + 0.35 * ease((t - 0.34) / 0.44)))
    s.yaw = b.yaw - (PI / 2) * ease(t / 0.54)
    if (t >= 0.78) {
      a.phase = 'flight'
      a.elapsed = 0
      const speed = a.dive ? 3.7 : 2.7
      v.x = cos(b.yaw) * speed - sin(b.yaw) * b.speed
      v.z = -sin(b.yaw) * speed - cos(b.yaw) * b.speed
      v.y = a.dive ? 1.8 : 2.35
      b.pilot = undefined
    }
  } else {
    const flight = a.phase === 'flight'
    if (flight) v.y -= 9.81 * dt
    else {
      v.x *= 0.966
      v.z *= 0.966
      v.y *= 0.953
    }
    p.x += v.x * dt
    p.z += v.z * dt
    p.y += v.y * dt
    const floor = env.terrain.heightAt(p.x, p.z)
    const surface = env.sea.height(p.x, p.z, world.time, floor)
    const before = s.prone
    s.prone = a.dive ? (flight ? ease(t / 0.44) : 1) : flight ? 0 : ease(t / 0.55)
    const shallow = floor > env.sea.level - AFLOAT * s.height
    if (!flight && shallow) s.prone = a.dive ? 1 - ease(t / 0.78) : 0
    p.y += (s.prone - before) * s.height * 0.55
    s.pitch = a.dive ? -0.91 * (flight ? ease((t - 0.23) / 0.34) : 1 - ease(t / 0.8)) : 0
    if (flight && (p.y + (a.dive ? sin(s.pitch) * 0.9 : 0) <= surface || p.y <= floor + s.prone * 0.48)) {
      b.splash = { x: p.x, y: surface, z: p.z, time: world.time, power: abs(v.y) }
      a.phase = 'glide'
      a.elapsed = 0
    }
    if (!flight && shallow) s.pitch *= s.prone
    const bottom = floor + s.prone * 0.48
    if (p.y < bottom) {
      p.y = bottom
      v.y = max(0, v.y)
    }
    s.immersion = clamp((surface - p.y + 0.18 * s.prone) / (s.height * (1 - s.prone) + 0.36 * s.prone))
    if (!flight) {
      s.mode = shallow ? 'wade' : p.y < surface - 0.29 ? 'underwater' : 'surface'
      if (t > 0.85) s.passage = undefined
    }
  }
  return true
}
