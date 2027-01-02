import { AFLOAT, edge } from './step'
import { TICK as dt, type Environment, type Intent, type Swimmer, type Vec3, type World } from './types'
import { createFace } from './waves'
import { windAt } from './wind'

/**
 * Kayaks, paddleboards and dinghies. Each hull floats on the surface that is drawn, and keeps what speed the water
 * leaves it. Blades push it along and round, and a sail and a rudder do the same with the wind.
 */

export type CraftKind = 'kayak' | 'paddleboard' | 'sail'
export const CRAFTS: readonly CraftKind[] = ['kayak', 'paddleboard', 'sail']
export const isCraft = (activity: string): activity is CraftKind => (CRAFTS as readonly string[]).includes(activity)

interface Hull {
  /** Metres. */
  length: number
  beam: number
  draft: number
  /** Resistance per metre, and what is added near the speed at which the hull climbs its own bow wave. */
  drag: number
  hump: number
  /** Metres per second at which that begins. */
  fast: number
  /** Resistance to sliding sideways. */
  keel: number
  /** How soon it stops turning. */
  turn: number
  /** Share of the wind's push that it catches. */
  windage: number
  /** How stiffly it stays level, how soon it stops rocking, and the heel in radians from which it goes over. */
  stiff: number
  damp: number
  tips: number
  /** Free height over the water that it needs with someone on it. */
  tall: number
  /** Where the rider's weight rests: right of the middle, above the water and behind the middle. */
  seat: Vec3
  /** Metres per second that someone moves it over sand. */
  haul: number
}

export const HULLS: Readonly<Record<CraftKind, Hull>> = {
  kayak: { length: 3.9, beam: 0.76, draft: 0.11, drag: 0.085, hump: 0.3, fast: 2.1, keel: 2.1, turn: 1.9, windage: 0.0022, stiff: 26, damp: 5, tips: 0.72, tall: 1.05, seat: { x: 0, y: 0.1, z: 0.3 }, haul: 2.3 },
  paddleboard: { length: 3.2, beam: 0.8, draft: 0.06, drag: 0.1, hump: 0.3, fast: 1.9, keel: 1.5, turn: 1.7, windage: 0.0026, stiff: 30, damp: 6, tips: 0.8, tall: 1.9, seat: { x: 0, y: 0.075, z: 0.12 }, haul: 2.5 },
  sail: { length: 4.2, beam: 1.42, draft: 0.14, drag: 0.055, hump: 0.16, fast: 2.5, keel: 1.1, turn: 1.1, windage: 0.0016, stiff: 8.5, damp: 3.8, tips: 1.1, tall: 6, seat: { x: 0.56, y: 0.34, z: 0.95 }, haul: 1.9 },
}

export interface Craft {
  kind: CraftKind
  /** Middle of the hull at its waterline. */
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  /** Radians, positive with the left rail down. Upside down it is half a turn. */
  roll: number
  /** Metres per second over the ground. */
  vx: number
  vz: number
  /** Radians per second. */
  spin: number
  sway: number
  rider?: string
  /** Where the anchor lies. */
  anchor?: { x: number; z: number }
  /** Turned over: to which side, or 0. */
  over: -1 | 0 | 1
  ashore: boolean
  /** 0 to 1, how much of the hull has been splashed. */
  wet: number
  /** The side it lies to and the colours it has. */
  look: number
  /** -1 right to 1 left, as the tiller turns it. */
  rudder: number
  /** Radians of the boom from the middle line, positive to the left. */
  boom: number
  /** Most that the sheet lets the boom out, in radians. */
  sheet: number
  /** Whether the sail is trimmed by itself, or flaps free. */
  set: boolean
  /** -1 to 1, how full the sail is and to which side, and 0 to 1, how much it flaps. */
  fill: number
  luff: number
  /** The last splash it made. */
  splash?: Vec3 & { time: number; power: number }
  /** World time at which the boom last slammed across. */
  gybed?: number
  /** Put away for the day, and nowhere to be seen. */
  stored?: boolean
}

export type Blade = 'forward' | 'back' | 'sweep' | 'rest'

export interface Crew {
  /** Place among `world.crafts`, and how that one lies now, for whoever draws the rider. */
  craft: number
  kind: CraftKind
  at: Vec3
  heading: number
  pitch: number
  roll: number
  rudder: number
  phase: 'haul' | 'right' | 'mount' | 'ride' | 'leave' | 'fall'
  elapsed: number
  /** Where the phase began. */
  from: Vec3
  yaw: number
  prone: number
  /** The side of the hull that it happens on, -1 left or 1 right. */
  beside: -1 | 1
  /** Hauled towards the water, or up the beach. */
  out: boolean
  /** The blade in the water: its side, what it does, how far through the stroke it is and how hard it works. */
  side: -1 | 1
  blade: Blade
  beat: number
  power: number
  /** Strokes since the last change of sides. */
  count: number
  /** 0 standing, 1 on the knees. */
  low: number
  kneels: boolean
  /** -1 to 1, how far the rider has lost their balance, and how fast it goes. */
  wobble: number
  wobbling: number
  /** -1 left to 1 right, where a sailor sits, and 0 to 1, how far out they lean. */
  tack: number
  hike: number
  /** Heading that is kept while nobody steers. */
  hold: number
  /** As in the settings, 1 to 5, and 0 to 1 of practice. */
  demand: number
  skill: number
  byHand: boolean
  /** Seconds spent stuck on the sand while wanting to go on. */
  stuck: number
  /** What a fall came from. */
  fell?: 'wave' | 'balance' | 'wind' | 'gybe'
}

const { sin, cos, abs, min, max, hypot, exp, sign, PI } = Math
const G = 9.81
const clamp = (v: number, lo = 0, hi = 1) => min(hi, max(lo, v))
const ramp = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from))
  return t * t * (3 - 2 * t)
}
const ease = (t: number) => ramp(0, 1, t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const wrap = (a: number) => Math.atan2(sin(a), cos(a))
const axis = (v = 0) => (Number.isFinite(v) ? clamp(v, -1, 1) : 0)
const bend = (a: number, b: number, t: number) => a + wrap(b - a) * t

/** By demand from 1 to 5: how much the sea and the wind upset a rider. */
const UPSET = [0.3, 0.55, 1, 1.25, 1.5]
const upsetOf = (c: Crew) => UPSET[clamp(Math.round(c.demand), 1, 5) - 1]! * (1 - 0.35 * c.skill)

/** Water at rest this deep floats a craft with someone on it, and in less it can be dragged ashore. */
const FLOATS = 0.5
const LANDS = 0.75
/** Whether someone getting off would pull it up the beach, rather than leave it in the water. */
export function lands(env: Environment, c: Readonly<Craft>): boolean {
  const { terrain } = env
  if (c.anchor || env.sea.level - terrain.heightAt(c.x, c.z) >= LANDS) return false
  const yaw = seaward(env, c.x, c.z)
  for (let far = 0; far < BEACH; far += 2) if (terrain.heightAt(c.x + sin(yaw) * far, c.z + cos(yaw) * far) > env.sea.level + 0.2) return true
  return false
}
/** From further out than this, in metres, nobody drags a hull ashore. */
const BEACH = 22
/** Metres of water that the anchor line reaches down. */
export const ROPE = 22

export const createCraft = (kind: CraftKind, x: number, z: number, yaw: number, look = 0): Craft => ({
  kind, x, y: 0, z, yaw, pitch: 0, roll: 0, vx: 0, vz: 0, spin: 0, sway: 0, over: 0, ashore: false, wet: 0, look,
  rudder: 0, boom: 0, sheet: 1.65, set: false, fill: 0, luff: 0,
})

/** A place given in metres right of, and behind, the middle of a hull. */
export function onHull(c: Readonly<Pick<Craft, 'x' | 'z' | 'yaw'>>, x: number, z: number) {
  return { x: c.x + cos(c.yaw) * x + sin(c.yaw) * z, z: c.z - sin(c.yaw) * x + cos(c.yaw) * z }
}

const level = (env: Environment, x: number, z: number, time: number) => env.sea.height(x, z, time, env.terrain.heightAt(x, z))

/** The way to deeper water from a beach, as a heading. */
export function seaward({ terrain }: Environment, x: number, z: number): number {
  let best = 0, least = Infinity
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * 2 * PI
    let sum = 0
    for (const far of [5, 12, 24]) sum += max(-6, terrain.heightAt(x - sin(a) * far, z - cos(a) * far)) + (terrain.heightAt(x - sin(a) * far, z - cos(a) * far) > 3 ? 4 : 0)
    if (sum < least) {
      least = sum
      best = a
    }
  }
  return best
}

const flow = { x: 0, z: 0 }
const wind = { x: 0, z: 0 }
const face = createFace()
/** The water round a hull. */
const sea = { level: 0, ahead: 0, across: 0, x: 0, z: 0, foam: 0, clear: 0 }

function look(env: Environment, c: Craft, h: Hull, time: number): void {
  const { x, z } = c
  const fx = -sin(c.yaw), fz = -cos(c.yaw)
  const half = h.length * 0.4
  const wide = max(0.36, h.beam / 2)
  const { terrain } = env
  const bx = x + fx * half, bz = z + fz * half, tx = x - fx * half, tz = z - fz * half
  const mid = terrain.heightAt(x, z), bowGround = terrain.heightAt(bx, bz), sternGround = terrain.heightAt(tx, tz)
  const bow = env.sea.height(bx, bz, time, bowGround)
  const stern = env.sea.height(tx, tz, time, sternGround)
  const left = env.sea.height(x + fz * wide, z - fx * wide, time, mid)
  const right = env.sea.height(x - fz * wide, z + fx * wide, time, mid)
  sea.level = (bow + stern + left + right) / 4
  sea.ahead = (bow - stern) / (2 * half)
  sea.across = (right - left) / (2 * wide)
  sea.clear = min((left + right) / 2 - mid, bow - bowGround, stern - sternGround) - h.draft
  env.sea.flow(x, sea.level, z, time, mid, flow)
  sea.x = flow.x
  sea.z = flow.z
  sea.foam = 0
  if (!env.sea.faceAt(x, z, time, face)) return
  const { ahead, tall, nx, nz, speed, weight } = face
  const crest = face.since - ahead / tall
  // Broken water shoves everything along at nearly the pace of the wave.
  sea.foam = weight * ramp(2.6, 4.4, crest) * ramp(2.4, 1.1, ahead / tall) * ramp(-1, 0, ahead / tall) * ramp(0.25, 0.5, tall)
  sea.x = sea.x * (1 - weight * sea.foam) + nx * weight * speed * 0.85 * sea.foam
  sea.z = sea.z * (1 - weight * sea.foam) + nz * weight * speed * 0.85 * sea.foam
}

/** Lift and drag of the sail by the angle at which the wind meets it. */
function pull(attack: number) {
  const a = clamp(attack, 0, PI / 2 + 0.3)
  const lift = a < 0.34 ? 1.35 * sin(((a / 0.34) * PI) / 2) : 1.35 * max(0, cos(((a - 0.34) / (PI / 2 - 0.34)) * (PI / 2))) ** 0.8
  return { lift, drag: 0.07 + 1.2 * sin(a) ** 2 }
}

/** What the wind does with the sail this moment, along and across the hull per unit of mass. */
const force = { along: 0, aside: 0, heel: 0 }

/** The angle from the bow that the wind comes from as felt on board, positive from the right. Fills `wind`. */
function apparent(world: World, c: Craft): number {
  if (world.wind) windAt(world.wind, c.x, c.z, world.time, wind)
  else wind.x = wind.z = 0
  const wx = wind.x - c.vx, wz = wind.z - c.vz
  const along = -wx * sin(c.yaw) - wz * cos(c.yaw)
  const aside = wx * cos(c.yaw) - wz * sin(c.yaw)
  return Math.atan2(-aside, -along)
}

function sail(world: World, c: Craft, crew: Crew | undefined, input: Intent | undefined): void {
  const from = apparent(world, c)
  const blow = hypot(wind.x - c.vx, wind.z - c.vz)
  const wide = abs(from)
  const upset = crew ? upsetOf(crew) : 1
  const riding = crew?.phase === 'ride'
  if (!riding || c.over) {
    c.set = false
    c.sheet = mix(c.sheet, 1.65, 2 * dt)
  } else if (crew.byHand) {
    c.set = true
    c.sheet = clamp(c.sheet - axis(input?.forward) * 0.75 * dt, 0.1, 1.45)
  } else {
    // A stick pushed sideways to steer is never quite level.
    if ((input?.forward ?? 0) > 0.3) c.set = true
    if ((input?.forward ?? 0) < -0.4) c.set = false
    // Trimmed by someone who knows how, and let out when it heels too far.
    const best = clamp(wide - 0.33, 0.12, 1.4) + 0.9 * ramp(0.26, 0.5, abs(c.roll)) + 0.5 * ramp(7, 11, blow)
    c.sheet = mix(c.sheet, c.set ? min(1.45, best) : 1.65, 2.6 * dt)
  }
  const goal = sign(from) * min(wide, c.sheet)
  const before = c.boom
  const swing = clamp((goal - c.boom) * (1.4 + 0.5 * blow) * dt, -4.5 * dt, 4.5 * dt)
  c.boom += swing
  // With the wind behind, the boom gathers speed as it crosses.
  if (sign(before) !== sign(c.boom) && before && wide > 1.9 && abs(goal) > 0.45) {
    c.gybed = world.time
    if (crew) c.sway += sign(c.boom) * 0.32 * (blow / 6) * upset * (0.4 + 0.6 * abs(goal))
  }
  const attack = abs(wrap(from - c.boom))
  const full = ramp(0.03, 0.14, attack)
  c.luff = mix(c.luff, blow < 0.6 ? 0 : 1 - full, 6 * dt)
  c.fill = mix(c.fill, sign(from) * full * ramp(0.5, 3, blow), 5 * dt)
  const { lift, drag } = pull(attack)
  const press = 0.027 * blow * blow * cos(min(1.4, c.roll)) * (c.over ? 0 : 1)
  const l = press * lift * full, d = press * (drag * full + 0.06)
  const s = sign(from) || 1
  const aside = -l * cos(from) * s - d * sin(from)
  force.along = l * abs(sin(from)) - d * cos(from)
  force.aside = aside
  force.heel = -aside * 4.3
}

const STARTS = 14
/** Radians off the wind that a beginner is set off at. */
const OFF = 1
/** Where the tiller is held. Left alone it keeps the heading, unless it is worked by hand. */
function tiller(c: Craft, crew: Crew, input: Intent | undefined, along: number): number {
  const steer = -axis(input?.strafe)
  // At first the bow is brought to where the sail can fill.
  const starts = crew.phase === 'ride' && crew.elapsed < STARTS
  if (steer || crew.byHand || (along < 0.35 && !starts)) crew.hold = c.yaw + 0.5 * c.spin
  return steer || (crew.byHand ? 0 : clamp(-2.6 * wrap(c.yaw - crew.hold) - 1.4 * c.spin, -1, 1))
}

/** What the blade does this moment: along the hull, round it and its weight on one side. */
const stroke = { thrust: 0, turn: 0, tip: 0 }

/** Sticks are never quite straight. */
const firm = (v: number) => (abs(v) < 0.2 ? 0 : v)

function paddle(c: Craft, crew: Crew, input: Intent | undefined, along: number): void {
  const forward = firm(axis(input?.forward))
  const steer = -firm(axis(input?.strafe))
  const fast = !!input?.fast
  const kayak = c.kind === 'kayak'
  const { byHand } = crew
  if (steer || byHand || !forward) crew.hold = c.yaw
  // Nobody paddles quite straight: the strokes on one side are made a little wider to come back to the heading.
  const turn = steer || (byHand ? 0 : clamp(-2.2 * wrap(c.yaw - crew.hold) - 1.1 * c.spin, -0.6, 0.6))
  const wants = forward || steer
  const pace = (kayak ? 1 : 0.72) * (fast ? 1.5 : 1.08) * (wants ? 1 : 1.3)
  const before = crew.beat
  if (crew.blade !== 'rest' || wants) crew.beat += dt * pace
  if (crew.beat >= 1 || (crew.blade === 'rest' && wants)) {
    crew.beat = 0
    crew.count++
    if (!wants) {
      crew.blade = 'rest'
      crew.count = 0
    } else if (byHand && steer) {
      // The key is the side that the blade goes in on.
      crew.side = steer > 0 ? -1 : 1
      crew.blade = forward < 0 ? 'back' : forward > 0 ? 'forward' : 'sweep'
    } else {
      const outer = turn > 0 ? 1 : -1
      if (kayak) crew.side = crew.side === 1 ? -1 : 1
      else if (abs(turn) > 0.3) crew.side = outer
      else if (crew.count > 4) {
        crew.side = crew.side === 1 ? -1 : 1
        crew.count = 0
      }
      if (forward < 0) crew.blade = 'back'
      else if (forward > 0) crew.blade = abs(turn) > 0.3 && crew.side === outer ? 'sweep' : 'forward'
      else crew.blade = crew.side === outer ? 'sweep' : 'back'
      if (forward < 0 && !kayak && abs(turn) > 0.3) crew.side = -outer as -1 | 1
    }
  }
  const wet = before < 0.62 && crew.blade !== 'rest' ? sin((PI * before) / 0.62) : 0
  crew.power = mix(crew.power, wants ? (fast ? 1 : 0.6) : 0, 6 * dt)
  const { side, blade } = crew
  const back = blade === 'back'
  // The stroke on the inner side of a turn is a light one.
  const eased = byHand || forward <= 0 ? 1 : clamp(1 + side * turn * 0.85, 0.2, 1.6)
  const top = (kayak ? 2.45 : 2) * (fast ? 1 : 0.68)
  // A blade that the hull has caught up with pushes no more.
  const grip = clamp(back ? 1.2 + along / top : 1.5 - along / top, 0, 1.4)
  const strength = wet * eased * (fast ? 1 : 0.62) * (forward ? 0.4 + 0.6 * abs(forward) : 1)
  stroke.thrust = strength * grip * (back ? -1.35 : blade === 'sweep' ? 1.5 : 1.95) * (kayak ? 1 : 1.3)
  // With the blade upright beside the board, or drawn round wide.
  const arm = blade === 'sweep' ? 3.4 : back ? 2.5 : kayak ? 0.95 : 0.42
  stroke.turn = side * (back ? -1 : 1) * strength * max(0.35, grip) * arm
  stroke.tip = side * wet * strength
}

/** Turns someone off their craft, and into the water on one side of it. */
function spill(world: World, c: Craft, s: Swimmer, crew: Crew, way: -1 | 1, why: NonNullable<Crew['fell']>, over: boolean): void {
  const beside: -1 | 1 = way > 0 ? -1 : 1
  crew.phase = 'fall'
  crew.elapsed = 0
  crew.beside = beside
  crew.from = { ...s.position }
  crew.fell = why
  crew.blade = 'rest'
  crew.power = 0
  if (over) {
    c.over = way
    c.set = false
  }
  const right = beside * (c.kind === 'sail' ? 1.6 : 1.35)
  s.velocity.x = c.vx + cos(c.yaw) * right
  s.velocity.z = c.vz - sin(c.yaw) * right
  s.velocity.y = c.kind === 'paddleboard' ? 0.9 : 0.5
  c.splash = { x: c.x, y: c.y, z: c.z, time: world.time, power: c.kind === 'sail' ? 4 : 2.5 }
}

/** Pushed off by rock and roofs. Returns whether a hull may be at a place. */
function fits({ terrain }: Environment, c: Craft, h: Hull, x: number, z: number, tall: number): boolean {
  const fx = -sin(c.yaw), fz = -cos(c.yaw)
  for (const k of [-0.46, 0, 0.46]) {
    const px = x + fx * k * h.length, pz = z + fz * k * h.length
    if (terrain.heightAt(px, pz) > c.y + 0.42) return false
    if (terrain.roofAt && terrain.roofAt(px, pz) < c.y + tall) return false
  }
  return true
}

/** How tall a craft is over the water at the moment. */
function height(c: Craft, h: Hull, crew?: Crew): number {
  if (c.kind === 'paddleboard') return crew ? mix(h.tall, 1.35, crew.low) : 0.3
  return c.kind === 'kayak' && !crew ? 0.4 : h.tall
}

function float(c: Craft, world: World, env: Environment, rider: Swimmer | undefined, input: Intent | undefined): void {
  const h = HULLS[c.kind]
  const crew = rider?.crew
  const riding = crew?.phase === 'ride'
  const { time } = world
  look(env, c, h, time)
  const fx = -sin(c.yaw), fz = -cos(c.yaw)
  let ux = c.vx - sea.x, uz = c.vz - sea.z
  let along = ux * fx + uz * fz
  let aside = -ux * fz + uz * fx
  force.along = force.aside = force.heel = 0
  stroke.thrust = stroke.turn = stroke.tip = 0
  c.rudder = mix(c.rudder, riding && c.kind === 'sail' ? tiller(c, crew, input, along) : 0, 7 * dt)
  if (c.kind === 'sail') {
    sail(world, c, crew, input)
    // A few strokes with the tiller get it going when it points into the wind or lies in the lee.
    if (riding && !crew.byHand && (input?.forward ?? 0) > 0 && along < 0.7) force.along += 0.32 * (1 - along / 0.7)
  } else {
    apparent(world, c)
    if (riding) paddle(c, crew, input, along)
  }
  const afloat = ramp(-0.02, 0.1, sea.clear)
  const blow = hypot(wind.x - c.vx, wind.z - c.vz)
  const catches = h.windage * (c.kind === 'sail' && c.over ? 0.5 : 1) * blow
  const wx = (wind.x - c.vx) * catches, wz = (wind.z - c.vz) * catches
  // The steep front of a wave carries a hull that points down it.
  const press = G / (1 + sea.ahead ** 2 + sea.across ** 2)
  const slides = (c.over ? 0.25 : 1) * afloat
  along += dt * (stroke.thrust + force.along + wx * fx + wz * fz - slides * press * clamp(sea.ahead, -0.7, 0.7))
  aside += dt * (force.aside - wx * fz + wz * fx - 0.5 * slides * press * clamp(sea.across, -0.6, 0.6))
  const falls = ramp(0.06, 0.22, -sea.ahead) + sea.foam
  const hump = h.hump * ramp(h.fast, h.fast * 1.35, abs(along)) * (1 - 0.8 * clamp(falls)) * (c.kind === 'sail' ? 1 - 0.65 * ramp(2.8, 3.8, along) : 1)
  const upside = c.over ? 5 : 1
  along -= dt * along * min(20, (0.05 + (h.drag + hump) * abs(along)) * upside)
  const keel = h.keel * (1 + (c.kind === 'sail' ? 2.6 : 0.8) * abs(along)) * (c.over ? 0.5 : 1)
  aside *= exp(-keel * dt)
  ux = along * fx - aside * fz
  uz = along * fz + aside * fx
  c.vx = ux + sea.x
  c.vz = uz + sea.z

  const upset = crew ? upsetOf(crew) : 1
  let turning = stroke.turn
  if (c.kind === 'sail') {
    const bite = along > 0 ? along : 0.6 * along
    turning += c.rudder * (1.15 * bite + (riding && !crew.byHand ? 0.42 * (1 - ramp(0.4, 1.4, abs(along))) : 0.06))
    // Heeled over, it wants to turn up into the wind.
    turning -= 0.35 * clamp(c.roll, -0.8, 0.8) * clamp(along, 0, 3)
  }
  // White water turns a hull side on.
  if (sea.foam > 0.05) {
    const heads = fx * face.nx + fz * face.nz
    const cross = fx * face.nz - fz * face.nx
    turning += sea.foam * heads * sign(cross || 1) * (0.6 + abs(cross)) * 1.3 * min(1.5, upset)
  }
  c.spin += dt * (turning - (h.turn + 0.55 * abs(along)) * c.spin)

  if (c.anchor) {
    const bow = onHull(c, 0, -h.length * 0.45)
    const dx = c.anchor.x - bow.x, dz = c.anchor.z - bow.z
    const far = hypot(dx, dz)
    const line = 2.5 + 1.6 * max(0.5, env.sea.level - env.terrain.heightAt(c.anchor.x, c.anchor.z))
    if (far > line) {
      const tug = min(3, (far - line) * 0.8)
      const nx = dx / far, nz = dz / far
      c.vx += nx * tug * dt
      c.vz += nz * tug * dt
      const leaves = c.vx * nx + c.vz * nz
      if (leaves < 0) {
        c.vx -= nx * leaves * 3 * dt
        c.vz -= nz * leaves * 3 * dt
      }
      c.spin += dt * tug * 1.6 * (fx * nz - fz * nx) * -1
    }
  }

  const { inside, distance, nx, nz } = edge(env.bounds.water, c.x, c.z)
  if (distance && Number.isFinite(distance)) {
    const way = inside ? 1 : -1
    const back = (9 * clamp(1 - (way * distance) / env.bounds.soften) ** 2 * way * dt) / distance
    c.vx += nx * back
    c.vz += nz * back
  }
  if (sea.clear < 0.02) {
    // On the sand it only moves as far as the water still lifts it.
    const held = exp(-(1.5 + 60 * clamp(-sea.clear)) * dt)
    c.vx *= held
    c.vz *= held
    c.spin *= held
  }

  const tall = height(c, h, riding ? crew : undefined)
  const x = c.x + c.vx * dt, z = c.z + c.vz * dt
  const was = c.yaw
  c.yaw = wrap(c.yaw + c.spin * dt)
  if (fits(env, c, h, x, z, tall) || !fits(env, c, h, c.x, c.z, tall)) {
    c.x = x
    c.z = z
  } else {
    const hit = hypot(c.vx, c.vz)
    c.yaw = was
    c.spin *= -0.3
    c.vx *= -0.25
    c.vz *= -0.25
    if (hit > 0.6) c.splash = { x: c.x, y: c.y, z: c.z, time, power: 0.6 }
  }

  const ground = env.terrain.heightAt(c.x, c.z)
  const goal = max(sea.level, ground + h.draft)
  c.y += (goal - c.y) * (1 - exp(-16 * dt))
  const trim = c.kind === 'sail' ? 0.025 * ramp(2.4, 4, along) : 0.012 * clamp(along, -1, 3)
  c.pitch += (Math.atan(sea.ahead) + trim - c.pitch) * 9 * dt

  const slope = Math.atan(sea.across)
  if (c.over) {
    const lies = c.kind === 'sail' ? PI / 2 : PI
    c.roll += (c.over * lies + 0.3 * slope - c.roll) * 2.4 * dt
    c.sway = 0
    c.wet = 1
    return
  }
  let heel = force.heel * (crew && !crew.byHand && crew.demand < 3 ? 0.75 : 1)
  if (riding && c.kind === 'sail') {
    const windward = sign(c.fill) || sign(crew.tack) || 1
    const over = c.roll * windward
    const wants = crew.byHand ? Number(!!input?.fast) : max(Number(!!input?.fast), clamp(over * 5 - 0.1))
    crew.hike += clamp(wants - crew.hike, -1.6 * dt, 1.6 * dt)
    crew.tack += clamp(windward - crew.tack, -1.9 * dt, 1.9 * dt)
    heel -= crew.tack * (0.6 + 3.4 * crew.hike)
  }
  const side = sea.foam > 0.05 ? sea.foam * (fx * face.nz - fz * face.nx) * min(2.2, face.tall) : 0
  heel -= 13 * side * (crew ? upset : 0.5) + 0.35 * stroke.tip
  const off = c.roll - slope
  // Righting grows with the heel and then fades, until there is none left.
  c.sway += dt * (heel - h.stiff * sin(1.35 * clamp(off, -2.3, 2.3)) - h.damp * c.sway)
  c.roll += c.sway * dt
  c.wet = clamp(c.wet + dt * (sea.foam + 0.2 * abs(along) + 0.3 * abs(c.sway) - 0.02))

  if (!rider || !riding) {
    if (abs(off) > h.tips) c.over = off > 0 ? 1 : -1
    return
  }
  if (abs(off) > h.tips) {
    // Those who want it easy are let off with a fright.
    if (crew.demand < 2 || (crew.demand < 3 && c.kind === 'sail')) {
      c.roll = slope + sign(off) * h.tips
      c.sway *= -0.2
      return
    }
    return spill(world, c, rider, crew, off > 0 ? 1 : -1, c.kind !== 'sail' ? 'wave' : time - (c.gybed ?? -9) < 1.5 ? 'gybe' : 'wind', true)
  }
  if (c.kind !== 'paddleboard') return
  const firm = mix(1, 0.3, crew.low)
  const shakes = upset * firm
  const jolt = shakes * (3.2 * c.sway + 5 * slope + 7 * side + 2.4 * sea.foam * sign(c.sway || 1) + 0.9 * stroke.tip * crew.power + 1.2 * c.spin * along)
  crew.wobbling += dt * (jolt - 9 * crew.wobble - 2.6 * crew.wobbling)
  crew.wobble = clamp(crew.wobble + crew.wobbling * dt, -1.2, 1.2)
  if (abs(crew.wobble) > 1) {
    if (crew.demand < 2) {
      crew.wobble = sign(crew.wobble)
      crew.wobbling = 0
    } else spill(world, c, rider, crew, crew.wobble > 0 ? 1 : -1, sea.foam > 0.15 ? 'wave' : 'balance', false)
  }
}

/** Rests a hull on the sand that it lies on. With `lift` its bow is held up by that angle, or its stern if negative. */
function rest(c: Craft, env: Environment, h: Hull, lift = 0): void {
  const { terrain } = env
  const half = h.length * 0.4
  const bow = onHull(c, 0, -half), stern = onHull(c, 0, half)
  const left = onHull(c, -0.35, 0), right = onHull(c, 0.35, 0)
  const high = terrain.heightAt(bow.x, bow.z), low = terrain.heightAt(stern.x, stern.z)
  const k = 1 - exp(-10 * dt)
  c.y += (max(terrain.heightAt(c.x, c.z), (high + low) / 2) + h.draft + abs(lift) * half - c.y) * k
  c.pitch += (Math.atan((high - low) / (2 * half)) + lift - c.pitch) * k
  // A dinghy lies over on its bilge, the others flat.
  const lies = Math.atan((terrain.heightAt(right.x, right.z) - terrain.heightAt(left.x, left.z)) / 0.7) + (c.kind === 'sail' && !c.rider ? 0.16 : 0)
  c.roll += (lies - c.roll) * k
  c.vx = c.vz = c.spin = c.sway = 0
}

/** Puts a craft on the sand, as if it had lain there all day. */
export function beach(c: Craft, env: Environment, x: number, z: number, yaw: number): void {
  const h = HULLS[c.kind]
  Object.assign(c, { x, z, yaw, over: 0, ashore: true, wet: 0, boom: 0, sheet: 1.65, set: false, fill: 0, luff: 0, rudder: 0 })
  c.anchor = c.rider = c.splash = undefined
  c.y = env.terrain.heightAt(x, z) + h.draft
  for (let i = 0; i < 60; i++) rest(c, env, h)
}

export function craftsStep(world: World, intents: Readonly<Record<string, Intent>>, env: Environment): void {
  const { crafts } = world
  if (!crafts) return
  for (let i = 0; i < crafts.length; i++) {
    const c = crafts[i]!
    if (c.stored) continue
    const rider = c.rider ? world.swimmers[c.rider] : undefined
    if (c.rider && rider?.crew?.craft !== i) c.rider = undefined
    const crew = c.rider ? rider!.crew! : undefined
    if (c.ashore) {
      if (!crew || crew.phase !== 'haul') {
        const h = HULLS[c.kind]
        // A wave that reaches it takes it away again.
        if (world.tick % 20 === i % 20 && level(env, c.x, c.z, world.time) - env.terrain.heightAt(c.x, c.z) > h.draft + 0.12 && env.terrain.heightAt(c.x, c.z) < env.sea.level + 0.1) {
          c.ashore = false
          // One that the tide lifts off the sand stays where it was left.
          if (env.tide) c.anchor = onHull(c, 0, -h.length * 0.45)
        }
        if (c.kind === 'sail') sail(world, c, undefined, undefined)
        c.wet = max(0, c.wet - dt / 90)
        rest(c, env, h)
      }
    } else float(c, world, env, c.rider ? rider : undefined, c.rider ? intents[c.rider] : undefined)
    for (let j = 0; j < i; j++) part(c, crafts[j]!)
    for (const b of world.boats ?? []) shove(c, b.x, b.z, 2.6 + 0.3 * HULLS[c.kind].length, 1)
  }
}

function shove(c: Craft, x: number, z: number, room: number, share: number): number {
  const dx = c.x - x, dz = c.z - z
  const gap = hypot(dx, dz)
  if (gap >= room || gap < 1e-4) return 0
  const by = (room - gap) * share
  if (!c.ashore) {
    c.x += (dx / gap) * by
    c.z += (dz / gap) * by
    const into = min(0, (c.vx * dx + c.vz * dz) / gap)
    c.vx -= (dx / gap) * into
    c.vz -= (dz / gap) * into
  }
  return by
}

function part(a: Craft, b: Craft): void {
  if (b.stored) return
  const room = 0.3 * (HULLS[a.kind].length + HULLS[b.kind].length)
  if (abs(a.x - b.x) > room || abs(a.z - b.z) > room) return
  const { x, z } = a
  shove(a, b.x, b.z, room, b.ashore ? 1 : 0.5)
  shove(b, x, z, room, a.ashore ? 1 : 0.5)
}

/** The craft that someone beside it could take hold of: its place in the list, or -1. */
export function within(world: World, s: Swimmer, reach = 1.5): number {
  let best = -1, least = Infinity
  world.crafts?.forEach((c, i) => {
    if (c.rider || c.stored) return
    const h = HULLS[c.kind]
    const dx = s.position.x - c.x, dz = s.position.z - c.z
    if (dx * dx + dz * dz > 36) return
    const aside = max(0, abs(dx * cos(c.yaw) - dz * sin(c.yaw)) - h.beam / 2)
    const aft = max(0, abs(dx * sin(c.yaw) + dz * cos(c.yaw)) - h.length / 2)
    const away = hypot(aside, aft)
    if (away > reach || s.position.y < c.y - 2.1 || away >= least) return
    least = away
    best = i
  })
  return best
}

const begin = (crew: Crew, phase: Crew['phase'], s: Swimmer) => {
  crew.phase = phase
  crew.elapsed = 0
  crew.from = { ...s.position }
  crew.yaw = s.yaw
  crew.prone = s.prone
}

/** Takes hold of a craft. `seated` skips the getting on. */
export function takeCraft(world: World, s: Swimmer, i: number, env: Environment, { demand = 3, skill = 0, byHand = false, seated = false } = {}): Crew {
  const c = world.crafts![i]!
  const aside = (s.position.x - c.x) * cos(c.yaw) - (s.position.z - c.z) * sin(c.yaw)
  const crew: Crew = {
    craft: i, kind: c.kind, at: { x: c.x, y: c.y, z: c.z }, heading: c.yaw, pitch: c.pitch, roll: c.roll, rudder: 0, phase: 'ride', elapsed: 0, from: { ...s.position }, yaw: s.yaw, prone: s.prone,
    beside: aside < 0 ? -1 : 1, out: true, side: 1, blade: 'rest', beat: 0, power: 0, count: 0,
    low: 1, kneels: false, wobble: 0, wobbling: 0, tack: aside < 0 ? -1 : 1, hike: 0, hold: c.yaw, stuck: 0, demand, skill, byHand,
  }
  c.rider = s.id
  s.crew = crew
  s.tube = undefined
  s.ride = undefined
  s.activity = c.kind
  if (seated) {
    c.ashore = false
    crew.low = 0
    sit(s, c, crew, env)
  } else if (c.over) begin(crew, 'right', s)
  else if (env.sea.level - env.terrain.heightAt(c.x, c.z) < FLOATS + HULLS[c.kind].draft) begin(crew, 'haul', s)
  else begin(crew, 'mount', s)
  return crew
}

/** Lets go of a craft where it is. */
export function dropCraft(world: World, s: Swimmer): void {
  const c = s.crew && world.crafts?.[s.crew.craft]
  if (c) c.rider = undefined
  s.crew = undefined
}

/** A place on the hull, as it leans. */
function spot(c: Craft, x: number, y: number, z: number): Vec3 {
  const at = onHull(c, x, z)
  return { x: at.x, y: c.y + y + x * sin(c.roll) - z * sin(c.pitch), z: at.z }
}

function put(s: Swimmer, to: Vec3): void {
  const { position: p, velocity: v } = s
  for (const k of ['x', 'y', 'z'] as const) {
    v[k] = (to[k] - p[k]) / dt
    p[k] = to[k]
  }
}

function sit(s: Swimmer, c: Craft, crew: Crew, _env: Environment): void {
  const { seat } = HULLS[c.kind]
  Object.assign(s.position, spot(c, seat.x * crew.tack, seat.y, seat.z))
  s.velocity.x = c.vx
  s.velocity.y = 0
  s.velocity.z = c.vz
  s.yaw = c.yaw
  s.pitch = 0
  s.prone = 0
  s.immersion = 0
  s.mode = 'walk'
  s.grounded = true
}

function haul(s: Swimmer, c: Craft, crew: Crew, env: Environment, world: World): void {
  const h = HULLS[c.kind]
  const { terrain } = env
  const ground = terrain.heightAt(c.x, c.z)
  const way = crew.out ? c.yaw : c.yaw + PI
  const goal = seaward(env, c.x, c.z)
  c.ashore = true
  // The bow is turned to the water first, whichever way it goes.
  c.yaw = wrap(c.yaw + clamp(wrap(goal - c.yaw), -0.9 * dt, 0.9 * dt))
  const faces = ramp(0.9, 0.35, abs(wrap(goal - c.yaw)))
  // Water that carries the hull makes it easier to pull.
  const light = 1 + 0.35 * ramp(h.draft, h.draft + 0.15, env.sea.level - ground)
  const pace = h.haul * light * ramp(0, 0.6, crew.elapsed) * faces * (crew.out ? 1 : 0.9)
  const x = c.x - sin(way) * pace * dt, z = c.z - cos(way) * pace * dt
  const next = terrain.heightAt(x, z)
  const steep = (next - ground) / max(1e-4, pace * dt) > 0.62
  const p = { x, z }
  const blocked = terrain.walls?.keepOut(p, 0.8) || (terrain.roofAt?.(x, z) ?? Infinity) < 9
  if (!steep && !blocked) {
    c.x = x
    c.z = z
  }
  const take = ease(crew.elapsed / 0.7)
  rest(c, env, h, (crew.out ? 0.13 : -0.13) * take)
  const wave = level(env, c.x, c.z, world.time)
  if (wave > next + h.draft) c.y = max(c.y, mix(c.y, wave, 0.5))
  // Walks ahead of it, with the handle at one end in a hand behind them.
  const at = onHull(c, crew.beside * 0.24, (crew.out ? -1 : 1) * (h.length / 2 + 0.18))
  const x1 = mix(crew.from.x, at.x, take), z1 = mix(crew.from.z, at.z, take)
  const floor = terrain.heightAt(x1, z1)
  put(s, { x: x1, y: floor, z: z1 })
  s.yaw = bend(crew.yaw, way, take)
  s.prone = crew.prone * (1 - take)
  s.grounded = true
  const deep = env.sea.height(x1, z1, world.time, floor) - floor
  s.immersion = clamp(deep / s.height)
  s.mode = deep > 0.05 ? 'wade' : 'walk'
  s.effort = mix(s.effort, 0.55, 4 * dt)
  s.pitch = 0
  const dry = 0.3 + 1.1 * env.sea.reach(c.x, c.z) * ramp(4, 0, env.sea.level - ground)
  // On a long shelf less water has to do, or it would be a walk of half a minute.
  const enough = h.draft + FLOATS - 0.28 * ramp(6, 10, crew.elapsed)
  const there = crew.out ? env.sea.level - terrain.heightAt(c.x, c.z) > enough : ground > env.sea.level + min(1.3, dry) || steep || blocked
  if (there || crew.elapsed > 45) {
    if (crew.out) {
      c.ashore = false
      c.vx = -sin(c.yaw) * 0.7
      c.vz = -cos(c.yaw) * 0.7
      begin(crew, 'mount', s)
    } else dropCraft(world, s)
  }
}

/** Seconds that it takes to get on, and to set a craft upright again. */
const MOUNT: Record<CraftKind, number> = { kayak: 1.9, paddleboard: 2, sail: 2.3 }
const RIGHT: Record<CraftKind, number> = { kayak: 1.8, paddleboard: 1.4, sail: 4.2 }

export function crafting(s: Swimmer, input: Intent | undefined, world: World, env: Environment): boolean {
  const on = rides(s, input, world, env)
  const c = s.crew && world.crafts?.[s.crew.craft]
  if (c) note(s.crew!, c)
  return on
}

function note(crew: Crew, { x, y, z, yaw, pitch, roll, rudder }: Craft): void {
  Object.assign(crew.at, { x, y, z })
  crew.heading = yaw
  crew.pitch = pitch
  crew.roll = roll
  crew.rudder = rudder
}

function rides(s: Swimmer, input: Intent | undefined, world: World, env: Environment): boolean {
  const press = !!input?.board && !s.craftHeld
  const drop = !!input?.anchor && !s.anchorHeld
  s.craftHeld = !!input?.board
  s.anchorHeld = !!input?.anchor
  const crew = s.crew
  if (!crew) {
    clearOf(s, world)
    return false
  }
  const c = world.crafts?.[crew.craft]
  if (!c) {
    s.crew = undefined
    return false
  }
  const h = HULLS[c.kind]
  const t = (crew.elapsed += dt)
  const { time } = world
  if (input?.byHand !== undefined) crew.byHand = input.byHand
  if (crew.phase === 'haul') {
    haul(s, c, crew, env, world)
    return true
  }
  if (crew.phase === 'right') {
    const all = RIGHT[c.kind]
    const at = onHull(c, crew.beside * (c.kind === 'sail' ? 1.05 : h.beam / 2 + 0.3), 0)
    const floor = env.terrain.heightAt(at.x, at.z)
    const near = ease(t / 0.6)
    const surface = level(env, at.x, at.z, time)
    put(s, { x: mix(crew.from.x, at.x, near), y: mix(crew.from.y, max(floor, surface - 1.35), near), z: mix(crew.from.z, at.z, near) })
    s.yaw = bend(crew.yaw, c.yaw + (crew.beside * PI) / 2, near)
    s.prone = crew.prone * (1 - near)
    s.pitch *= 0.9
    s.immersion = 0.75
    s.mode = 'surface'
    s.effort = mix(s.effort, 0.7, 4 * dt)
    if (t > 0.35 * all) {
      c.over = 0
      const k = ease((t - 0.35 * all) / (0.6 * all))
      const lies = (c.kind === 'sail' ? PI / 2 : PI) * (sign(c.roll) || 1)
      c.roll = lies * (1 - k)
      c.sway = 0
    }
    if (t >= all) begin(crew, 'mount', s)
    return true
  }
  if (crew.phase === 'mount') {
    const all = MOUNT[c.kind]
    // Rocks a little under the weight that comes over the side.
    c.sway -= crew.beside * 0.9 * sin(PI * clamp(t / all)) * dt
    const reach = ease(t / 0.5)
    const lift = ease((t - 0.3) / (all * 0.5))
    const over = ease((t - 0.55) / (all * 0.6))
    const x = mix(crew.beside * (h.beam / 2 + 0.3), h.seat.x * crew.beside, over)
    const to = spot(c, x, h.seat.y, h.seat.z)
    crew.tack = crew.beside
    put(s, { x: mix(crew.from.x, to.x, reach), y: mix(crew.from.y, to.y, lift) + 0.1 * sin(PI * lift), z: mix(crew.from.z, to.z, reach) })
    s.yaw = bend(crew.yaw, c.yaw, ease(t / all))
    s.prone = crew.prone * (1 - reach)
    s.pitch *= 0.9
    s.immersion *= 1 - lift
    s.effort = mix(s.effort, 0.4, 4 * dt)
    if (lift > 0.5) {
      s.mode = 'walk'
      s.grounded = true
    }
    crew.low = 1
    if (t >= all) {
      begin(crew, 'ride', s)
      crew.hold = c.yaw
      if (c.kind === 'sail' && !crew.byHand) {
        const from = apparent(world, c)
        if (abs(from) < OFF) crew.hold = wrap(c.yaw + (sign(from) || 1) * (OFF - abs(from)))
      }
      crew.wobble = crew.wobbling = 0
    }
    return true
  }
  if (crew.phase === 'ride') {
    if (s.vitals?.out) {
      dropCraft(world, s)
      return false
    }
    if (c.kind === 'paddleboard') {
      const v = input?.vertical ?? 0
      if (v < -0.1 || input?.dive) crew.kneels = true
      else if (v > 0.5) crew.kneels = false
      const roof = env.terrain.roofAt?.(c.x - sin(c.yaw) * 2, c.z - cos(c.yaw) * 2) ?? Infinity
      const wants = crew.kneels || roof < c.y + h.tall + 0.2 || t < 0.6 ? 1 : 0
      crew.low += clamp(wants - crew.low, -0.85 * dt, 1.3 * dt)
    } else crew.low = 0
    sit(s, c, crew, env)
    const works = c.kind === 'sail' ? 0.12 + 0.3 * crew.hike : crew.blade === 'rest' ? 0 : crew.power
    s.effort = mix(s.effort, works, 3 * dt)
    s.phase = crew.beat
    if (drop) {
      const bow = onHull(c, 0, -h.length * 0.45)
      if (c.anchor) c.anchor = undefined
      else if (env.sea.level - env.terrain.heightAt(bow.x, bow.z) < ROPE) c.anchor = bow
    }
    const still = env.sea.level - env.terrain.heightAt(c.x, c.z)
    // Left high by a wave, it is pushed off again on foot.
    crew.stuck = (input?.forward ?? 0) > 0 && still < FLOATS && hypot(c.vx, c.vz) < 0.35 ? crew.stuck + dt : 0
    if (crew.stuck > 2) {
      crew.stuck = 0
      crew.out = true
      begin(crew, 'haul', s)
      return true
    }
    if (!press) return true
    crew.beside = c.kind === 'sail' ? (crew.tack < 0 ? -1 : 1) : deeper(env, c, h)
    if (lands(env, c)) {
      crew.out = false
      c.set = false
      begin(crew, 'haul', s)
    } else begin(crew, 'leave', s)
    return true
  }
  if (crew.phase === 'leave') {
    const at = onHull(c, crew.beside * (h.beam / 2 + 0.55), h.seat.z - 0.1)
    const floor = env.terrain.heightAt(at.x, at.z)
    const surface = env.sea.height(at.x, at.z, time, floor)
    const k = ease(t / 0.7), down = clamp(t / 0.95) ** 2
    put(s, { x: mix(crew.from.x, at.x, k), y: mix(crew.from.y, max(floor, surface - 1.3), down) + 0.12 * sin(PI * clamp(t / 0.5)), z: mix(crew.from.z, at.z, k) })
    s.yaw = bend(crew.yaw, c.yaw - (crew.beside * PI) / 2, ease(t / 0.8))
    s.immersion = clamp((surface - s.position.y) / s.height)
    if (t >= 0.95) {
      c.splash = { x: at.x, y: surface, z: at.z, time, power: 1.6 }
      release(world, s, c, surface - floor)
    }
    return true
  }
  // Falling: thrown clear, and then a swimmer again.
  const { position: p, velocity: v } = s
  v.y -= G * dt
  p.x += v.x * dt
  p.y += v.y * dt
  p.z += v.z * dt
  const floor = env.terrain.heightAt(p.x, p.z)
  const surface = env.sea.height(p.x, p.z, time, floor)
  p.y = max(p.y, floor)
  s.immersion = clamp((surface - p.y) / s.height)
  s.effort = mix(s.effort, 0.8, 5 * dt)
  if (p.y < surface - 0.9 || t > 1.2 || p.y === floor) release(world, s, c, surface - floor)
  return true
}

/** The side of a hull with more water beside it. */
function deeper({ terrain }: Environment, c: Craft, h: Hull): -1 | 1 {
  const l = onHull(c, -h.beam - 0.5, 0), r = onHull(c, h.beam + 0.5, 0)
  return terrain.heightAt(l.x, l.z) < terrain.heightAt(r.x, r.z) ? -1 : 1
}

function release(world: World, s: Swimmer, _c: Craft, depth: number): void {
  const swims = depth > AFLOAT * s.height
  s.mode = swims ? 'surface' : depth > 0.05 ? 'wade' : 'walk'
  s.grounded = !swims
  s.velocity.y = swims ? min(0, s.velocity.y * 0.4) : 0
  dropCraft(world, s)
}

/** A hull is solid to those who swim beside it. */
function clearOf(s: Swimmer, world: World): void {
  if (!world.crafts || s.passage) return
  const { position: p } = s
  for (const c of world.crafts) {
    const dx = p.x - c.x, dz = p.z - c.z
    if (dx * dx + dz * dz > 9) continue
    const h = HULLS[c.kind]
    const top = p.y + (1 - s.prone) * s.height
    if (top < c.y - 0.2 || p.y > c.y + 0.5) continue
    const aside = dx * cos(c.yaw) - dz * sin(c.yaw), aft = dx * sin(c.yaw) + dz * cos(c.yaw)
    const long = h.length / 2 + 0.2
    const k = aft / long
    if (abs(k) >= 1) continue
    const wide = (h.beam / 2) * (1 - 0.7 * k * k) + 0.24
    if (abs(aside) >= wide) continue
    const to = onHull(c, (aside < 0 ? -1 : 1) * (abs(aside) + min(wide - abs(aside), 2.5 * dt)), aft)
    p.x = to.x
    p.z = to.z
  }
}

const SMOOTH = ['elapsed', 'power', 'low', 'wobble', 'tack', 'hike', 'pitch', 'rudder'] as const
export function copyCrew(from: Crew, to?: Crew): Crew {
  if (!to) return { ...from, from: { ...from.from }, at: { ...from.at } }
  const { from: began, at } = to
  Object.assign(to, from)
  to.from = Object.assign(began, from.from)
  to.at = Object.assign(at, from.at)
  return to
}
/** Someone on a craft between two ticks, for drawing only. */
export function betweenCrews(a: Crew, b: Crew, t: number, out: Crew): void {
  if (a.phase === b.phase) for (const k of SMOOTH) out[k] = mix(a[k], b[k], t)
  if (b.beat > a.beat) out.beat = mix(a.beat, b.beat, t)
  for (const k of ['x', 'y', 'z'] as const) out.at[k] = mix(a.at[k], b.at[k], t)
  out.heading = bend(a.heading, b.heading, t)
  out.roll = bend(a.roll, b.roll, t)
}

const PLAIN = ['x', 'y', 'z', 'pitch', 'rudder', 'boom', 'sheet', 'fill', 'luff'] as const
export function betweenCrafts(a: Craft, b: Craft, t: number, out: Craft): void {
  Object.assign(out, b)
  if (abs(a.x - b.x) + abs(a.z - b.z) > 2) return
  for (const k of PLAIN) out[k] = mix(a[k], b[k], t)
  out.yaw = bend(a.yaw, b.yaw, t)
  out.roll = bend(a.roll, b.roll, t)
}

/** How the wind meets someone under sail: the angle that it comes from, in degrees off the bow. */
export const POINTS = [
  [38, 'Into the wind'], [62, 'Close hauled'], [80, 'Close reach'], [105, 'Beam reach'], [155, 'Broad reach'], [181, 'Running'],
] as const
export function pointOf(world: World, c: Craft): { from: number; speed: number; name: string } {
  if (!world.wind) return { from: 0, speed: 0, name: 'No wind' }
  windAt(world.wind, c.x, c.z, world.time, wind)
  const from = wrap(Math.atan2(wind.x, wind.z) - c.yaw) * -1
  const off = (abs(from) * 180) / PI
  return { from, speed: hypot(wind.x, wind.z), name: POINTS.find(([most]) => off < most)![1] }
}
