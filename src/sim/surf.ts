import { AFLOAT, within } from './step'
import { TICK as dt, type Environment, type Intent, type Ride, type Swimmer, type Vec3, type World } from './types'
import { bearings, createFace, createLip, dropped, lipOf, RETREAT, type Arriving, type Break } from './waves'

/**
 * Surfing. The board slides on the very surface that is drawn: gravity pulls it down the face, its rails
 * turn that into speed along the wave, and water that is thrown or broken takes the surfer with it.
 */

export type Stance = 'regular' | 'goofy'

/** Numbers that set one board apart from another. */
export interface Board {
  id: string
  name: string
  /** Metres. */
  length: number
  width: number
  thick: number
  /** Metres per second with easy strokes. */
  paddle: number
  /** Resistance once it planes, per metre. */
  drag: number
  /** Most that it turns, in radians per second. */
  turn: number
  /** How much goes wrong before the rider falls. 1 is a board for the practised. */
  forgives: number
  /** Metres that the nose is lifted. Steep waves bury a flat one. */
  rocker: number
  /** Ridden lying down. */
  prone?: boolean
  /** Small enough to push under a broken wave. Others are rolled over and held. */
  ducks?: boolean
}

export const BOARDS: Readonly<Record<string, Board>> = {
  softtop: { id: 'softtop', name: 'Soft-top 9′0″', length: 2.74, width: 0.58, thick: 0.085, paddle: 1.45, drag: 0.046, turn: 1.25, forgives: 2.1, rocker: 0.17 },
  longboard: { id: 'longboard', name: 'Longboard 9′6″', length: 2.9, width: 0.57, thick: 0.075, paddle: 1.55, drag: 0.038, turn: 1.3, forgives: 1.5, rocker: 0.14 },
  shortboard: { id: 'shortboard', name: 'Shortboard 6′1″', length: 1.85, width: 0.48, thick: 0.062, paddle: 1.2, drag: 0.034, turn: 2.6, forgives: 0.9, rocker: 0.14, ducks: true },
  gun: { id: 'gun', name: 'Big-wave gun 10′0″', length: 3.05, width: 0.52, thick: 0.08, paddle: 1.75, drag: 0.029, turn: 1.25, forgives: 1.35, rocker: 0.26 },
  bodyboard: { id: 'bodyboard', name: 'Bodyboard', length: 1.07, width: 0.55, thick: 0.055, paddle: 1.15, drag: 0.05, turn: 2.2, forgives: 1.9, rocker: 0.14, prone: true, ducks: true },
}
export const boardOf = (id?: string): Board => BOARDS[id ?? ''] ?? BOARDS.softtop!

export type Fall = 'late' | 'nose' | 'lip' | 'foam' | 'balance'

/** One ride, from standing up to the end of it. */
export interface Tally {
  cutback?: boolean
  turnStage?: number
  tubeRide?: boolean
  underLip?: number
  carved?: number
  critical?: number
  began: number
  seconds: number
  metres: number
  topSpeed: number
  waveHeight: number
  /** Seconds under the lip. */
  tube: number
}

export interface Surfing extends Ride {
  paddleUntil?: number
  board: string
  stance: Stance
  /** 1 to 5, as in the settings, and 0 to 1 of practice. */
  demand: number
  skill: number
  /** Middle of the deck, and how the board lies. Roll is positive with the left rail down. */
  at: Vec3
  yaw: number
  pitch: number
  roll: number
  /** Metres per second over the ground. */
  speed: number
  /** 0 lying on the board, 1 sitting up on it. */
  sit: number
  /** 0 at the surface, 1 pushed under a wave, or rolled over beneath the board. */
  under: number
  /** 0 standing tall, 1 as low as possible. */
  crouch: number
  /** 0 beside the board after a fall, 1 on it. */
  mount: number
  /** Carried by a wave, and so able to stand up. */
  caught: boolean
  /** Under the falling lip. */
  tube: boolean
  /** Steering of this moment, -1 right to 1 left. */
  steer: number
  /** What a fall came from. */
  fall?: Fall
  /** Seconds that the water will hold a fallen surfer down. */
  hold: number
  tally?: Tally
  /** The last ride that is over. */
  done?: Tally & { ended: number; how: 'out' | 'fell' | 'over' }
  idle: number
  /** How close the nose is to going under, 0 to 1. */
  nose: number
  /** Height of the wave under the board, for the force of it on the feet. */
  lift: number
  airborne: boolean
  held: boolean
  /** On the way out over the back of the wave. */
  leaving: boolean
}

const { sin, cos, min, max, abs, hypot, exp, sqrt, PI } = Math
const G = 9.81
const clamp = (v: number, lo = 0, hi = 1) => min(hi, max(lo, v))
const ramp = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from))
  return t * t * (3 - 2 * t)
}
const wrap = (a: number) => Math.atan2(sin(a), cos(a))
const axis = (v = 0) => (Number.isFinite(v) ? clamp(v, -1, 1) : 0)

const AGROUND = 0.34
/** Metres of cord between ankle and board. */
export const LEASH = 2.6
/** By demand from 1 to 5: how forgiving a ride is, how much a wave helps itself to be caught, and the line to be held. */
const EASE = [2.6, 1.65, 1, 0.85, 0.7]
const PUSH = [4.2, 3, 2, 1.3, 0.8]
const GUIDE = [0.95, 0.8, 0.6, 0.4, 0.2]
const HOLD = [0.5, 0.7, 1, 1.15, 1.3]
const of = (list: readonly number[], r: Surfing) => list[clamp(Math.round(r.demand), 1, 5) - 1]!

/** Gives a swimmer a board. They carry it on foot, and lie on it in the water. */
export function takeBoard(s: Swimmer, board: string, { demand = 3, skill = 0, stance = 'regular' as Stance, time = 0 } = {}): Surfing {
  const afloat = s.mode === 'surface' || s.mode === 'underwater'
  const r: Surfing = {
    phase: afloat ? 'paddle' : 'carry', since: time, lean: 0, balance: 1,
    board: boardOf(board).id, stance, demand, skill,
    at: { ...s.position }, yaw: s.yaw, pitch: 0, roll: 0, speed: 0,
    sit: 0, under: 0, crouch: 0, mount: 1, caught: false, tube: false, steer: 0,
    hold: 0, idle: 0, nose: 0, lift: 0, airborne: false, held: false, leaving: false,
  }
  s.ride = r
  s.activity = 'surf'
  return r
}

export function leaveBoard(s: Swimmer): void {
  s.ride = undefined
}

const face = createFace()
const lip = createLip()
const flow = { x: 0, z: 0 }
/** The water round a board. */
const sea = { level: 0, ahead: 0, across: 0, bend: 0, x: 0, z: 0, high: 0, crest: 0, on: false, foam: 0 }

function level(env: Environment, x: number, z: number, time: number): number {
  return env.sea.height(x, z, time, env.terrain.heightAt(x, z))
}

/** Fills `sea` for a board that lies at x, z and points along `yaw`. */
function look(env: Environment, x: number, z: number, yaw: number, b: Board, time: number): void {
  const fx = -sin(yaw), fz = -cos(yaw)
  const half = b.length * 0.42
  const wide = 0.28
  const nose = level(env, x + fx * half, z + fz * half, time)
  const tail = level(env, x - fx * half, z - fz * half, time)
  const mid = level(env, x, z, time)
  const right = level(env, x - fz * wide, z + fx * wide, time)
  const left = level(env, x + fz * wide, z - fx * wide, time)
  sea.level = 0.5 * mid + 0.25 * (nose + tail)
  sea.ahead = (nose - tail) / (2 * half)
  sea.across = (right - left) / (2 * wide)
  sea.bend = (nose + tail) / 2 - mid
  env.sea.flow(x, mid, z, time, env.terrain.heightAt(x, z), flow)
  sea.x = flow.x
  sea.z = flow.z
  sea.foam = 0
  sea.on = env.sea.faceAt?.(x, z, time, face) ?? false
  if (!sea.on) return
  const { ahead, tall, nx, nz, speed, weight } = face
  sea.crest = face.since - ahead / tall
  sea.high = clamp((mid - env.sea.level) / tall + 0.14)
  // Water climbs the face, and at the top it goes nearly as fast as the wave. A broken one pushes all of it along.
  sea.foam = weight * ramp(2.6, 4.4, sea.crest) * ramp(2.4, 1.1, ahead / tall) * ramp(-1, 0, ahead / tall) * ramp(0.25, 0.5, tall)
  const along = weight * speed * max(0.55 * sea.high ** 1.5 * ramp(-1.6, 0, ahead / tall), 0.92 * sea.foam)
  sea.x = sea.x * (1 - weight) + nx * along
  sea.z = sea.z * (1 - weight) + nz * along
}

/** Turns speed across the board into speed along it, as far as the rails hold, and slows both. */
function slide(s: Swimmer, yaw: number, thrust: number, drag: number, grip: number): void {
  const { velocity: v } = s
  const fx = -sin(yaw), fz = -cos(yaw)
  const weight = sea.on || s.ride!.phase === 'paddle' ? clamp(G + s.ride!.lift, 1.5, 22) : G
  const press = weight / (1 + sea.ahead ** 2 + sea.across ** 2)
  let ux = v.x - sea.x + dt * (fx * (thrust - press * sea.ahead) + fz * press * sea.across)
  let uz = v.z - sea.z + dt * (fz * (thrust - press * sea.ahead) - fx * press * sea.across)
  const along = ux * fx + uz * fz
  const aside = -ux * fz + uz * fx
  const pace = hypot(along, aside)
  // Arms alone never lift a board out of its own wave.
  const planing = s.ride!.phase === 'paddle' ? ramp(2.5, 4.4, along) : ramp(1.6, 3.6, along)
  const resists = (0.55 + (drag - 0.55) * planing) * abs(along) * along + (0.12 - 0.08 * planing) * along
  const slip = along > 0.5 ? Math.atan2(aside, along) : 0
  // The rail bends the path without taking much speed from it.
  const most = (grip / max(1, pace)) * dt
  const bent = clamp(slip * (1 - exp(-9 * dt)), -most, most) * ramp(0.8, 2.5, pace)
  const c = cos(bent), q = sin(bent)
  let a = along * c + aside * q - dt * resists
  let b = aside * c - along * q
  a *= 1 - 0.1 * abs(bent)
  b *= exp(-(pace < 2.5 ? 2.4 : 0.9) * dt)
  ux = a * fx - b * fz
  uz = a * fz + b * fx
  v.x = ux + sea.x
  v.z = uz + sea.z
}

/** Moves over the water, and keeps to the part of the sea that is open to swimmers. Returns the depth at rest. */
function go(s: Swimmer, env: Environment): number {
  const { position: p, velocity: v } = s
  let x = p.x + v.x * dt
  let z = p.z + v.z * dt
  const { terrain } = env
  if (terrain.heightAt(x, z) > env.sea.level + 0.5) {
    v.x *= 0.5
    v.z *= 0.5
    x = p.x
    z = p.z
  }
  const kept = within(env.bounds, x, z)
  if (kept.x !== x || kept.z !== z) {
    x += clamp(kept.x - x, -2 * dt, 2 * dt)
    z += clamp(kept.z - z, -2 * dt, 2 * dt)
    v.x *= 0.97
    v.z *= 0.97
  }
  p.x = x
  p.z = z
  return env.sea.level - terrain.heightAt(x, z)
}

function enter(r: Surfing, phase: Ride['phase'], time: number): void {
  r.phase = phase
  r.since = time
}

function end(r: Surfing, how: NonNullable<Surfing['done']>['how'], time: number): void {
  if (r.tally && r.tally.seconds > 0.5) r.done = { ...r.tally, ended: time, how }
  r.tally = undefined
  r.caught = r.tube = r.leaving = false
}

/** A fall. The bigger the wave, the longer it holds on. */
function fallOff(s: Swimmer, r: Surfing, why: Fall, time: number): void {
  const tall = sea.on ? face.tall * face.weight : 0.5
  end(r, 'fell', time)
  r.fall = why
  r.hold = (1 + 1.35 * tall) * of(HOLD, r) * (1 - 0.35 * r.skill) * (why === 'balance' ? 0.75 : 1)
  r.mount = 0
  enter(r, 'wipeout', time)
  s.velocity.y = min(s.velocity.y, 0) + (why === 'lip' ? -2 : 0.8)
}

/** Height of the deck above the water line that a board rests at. */
const float = (b: Board, planing: number) => b.thick * (0.25 + 0.5 * planing)

/** How far the body's place lies above the deck: the soles standing, the middle of the chest lying down. */
export const CHEST = 0.13

function lay(s: Swimmer, r: Surfing): void {
  const { position: p } = s
  r.at.x = p.x
  r.at.z = p.z
  r.yaw = s.yaw
}

function carry(s: Swimmer, r: Surfing, env: Environment, time: number): boolean {
  const { position: p } = s
  const floor = env.terrain.heightAt(p.x, p.z)
  const still = env.sea.level - floor
  if (s.mode !== 'surface' && s.mode !== 'underwater' && still <= AFLOAT * s.height) {
    lay(s, r)
    r.at.y = p.y
    r.mount = 1
    return false
  }
  // One push off the sand, and the board is under the chest.
  p.y = max(floor + 0.2, level(env, p.x, p.z, time) + CHEST)
  s.velocity.x += -sin(s.yaw) * 0.9
  s.velocity.z += -cos(s.yaw) * 0.9
  s.prone = max(s.prone, 0.02)
  enter(r, 'paddle', time)
  r.sit = r.under = 0
  r.mount = 0.6
  return true
}

function paddle(s: Swimmer, r: Surfing, input: Intent | undefined, env: Environment, time: number): void {
  const b = boardOf(r.board)
  const { position: p, velocity: v } = s
  const forward = axis(input?.forward)
  const side = axis(input?.strafe)
  const rise = (input?.vertical ?? 0) > 0.5
  const press = rise && !r.held
  r.held = rise
  const ducking = (input?.vertical ?? 0) < -0.1
  const fast = !!input?.fast
  look(env, p.x, p.z, s.yaw, b, time)

  r.mount = min(1, r.mount + dt / 1.3)
  const ready = ramp(0.6, 1, r.mount)
  r.idle = forward || side || ducking || r.caught || sea.foam > 0.1 ? 0 : r.idle + dt
  const sits = r.idle > 1.1 && hypot(v.x - sea.x, v.z - sea.z) < 1 && r.mount === 1 && !b.prone ? 1 : 0
  r.sit = clamp(r.sit + clamp(sits - r.sit, -1.5 * dt, 0.9 * dt))
  r.under = clamp(r.under + (ducking && !r.caught ? 2.6 : -1.9) * dt)
  s.prone = min(1, s.prone + 2.6 * dt)

  // Sitting, a board spins about its tail. Lying, it comes round slowly.
  const look0 = Number.isFinite(input?.yaw) ? wrap(input!.yaw - s.yaw) : 0
  const want = clamp(look0 * 2 - side * 0.9, -1, 1)
  const moved = hypot(v.x, v.z)
  const rate = (r.sit > 0.5 ? 1.9 : 1.15 + 0.25 * b.turn * ramp(1.5, 4, moved)) * (1 - 0.5 * r.under)
  r.steer += (want - r.steer) * 8 * dt
  s.yaw += r.steer * rate * dt

  const works = max(0, forward) * ready * (1 - r.sit) * (1 - r.under)
  s.effort += (works * (fast ? 1 : 0.55) - s.effort) * 5 * dt
  const cadence = 0.42 + 0.34 * s.effort
  s.phase = (s.phase + dt * cadence * ramp(0.02, 0.3, s.effort)) % 1
  const top = b.paddle * (fast ? 1.55 : 1)
  // Each arm pulls once in a cycle.
  const pulse = 1 + 0.25 * sin(4 * PI * s.phase)
  // Hands pull hardest from rest, and not at all once the board outruns them.
  const through = (v.x - sea.x) * -sin(s.yaw) + (v.z - sea.z) * -cos(s.yaw)
  let thrust = works * (0.55 * top * top + 0.12 * top) * clamp(1.9 - 0.9 * (through / top), 0, 1.5) * pulse - (forward < 0 ? 0.5 * ready : 0)

  if (time < (r.paddleUntil ?? 0)) {
    sea.on = false
    sea.x = sea.z = sea.ahead = sea.across = 0
  }
  const heads = sea.on ? -sin(s.yaw) * face.nx - cos(s.yaw) * face.nz : 0
  const pace = sea.on ? v.x * face.nx + v.z * face.nz : 0
  const rising = sea.on && face.ahead > -0.15 * face.tall && face.ahead < 3.2 * face.tall && face.tall > 0.35
  if (rising && heads > 0.5 && works > 0.1) thrust += helps(r, pace)

  // Under a wave most of it passes over. Without that, foam takes a board along.
  const sheltered = r.under * (b.ducks ? 0.9 : 0.72)
  sea.x *= 1 - sheltered
  sea.z *= 1 - sheltered
  sea.ahead *= 1 - 0.8 * sheltered
  sea.across *= 1 - 0.8 * sheltered
  // Whoever sits up, with both legs deep in the water, bobs over waves that have not broken yet.
  const anchored = r.sit * (1 - ramp(0.05, 0.4, sea.foam))
  const tilt = 1 - 0.95 * anchored
  sea.x *= tilt
  sea.z *= tilt
  const spot = sea.on && env.sea.field?.peel?.spot
  if (spot) {
    // Small strokes of the hands keep them outside the line.
    const back = 0.4 * anchored * ramp(0.3, 1.5, face.past - seat(spot)) * ramp(2 * spot.height + 4, spot.height, face.past)
    sea.x -= face.nx * back
    sea.z -= face.nz * back
  }
  const { ahead, across } = sea
  sea.ahead *= tilt
  sea.across *= tilt
  slide(s, s.yaw, thrust, b.drag * 1.5, 5)
  sea.ahead = ahead
  sea.across = across
  const still = go(s, env)

  const depth = b.ducks ? 0.75 : 0.3
  const before = p.y
  const rest = sea.level + float(b, ramp(2, 5, moved)) + CHEST + 0.1 * r.sit
  // Never through the sand.
  const goal = max(rest - depth * r.under, env.sea.level - still + 0.24)
  p.y += (goal - p.y) * (1 - exp(-(r.mount < 1 ? 7 : 24) * dt))
  const rose = (p.y - before) / dt
  r.lift += (clamp((rose - v.y) / dt, -8, 12) - r.lift) * 6 * dt
  v.y = rose
  lay(s, r)
  r.at.y = p.y - CHEST - 0.1 * r.sit
  r.pitch += (Math.atan(sea.ahead) + 0.05 * (1 - r.sit) + 0.16 * r.sit - 0.28 * sin(PI * r.under) - r.pitch) * 14 * dt
  r.roll += (Math.atan(sea.across) * 0.8 + 0.1 * r.steer - r.roll) * 10 * dt
  r.lean += (0.3 * r.steer - r.lean) * 6 * dt
  s.pitch = r.pitch
  s.mode = r.under > 0.55 && p.y < sea.level - 0.28 ? 'underwater' : 'surface'
  s.immersion = s.mode === 'underwater' ? 1 : 0.35
  s.grounded = false
  r.balance = min(1, r.balance + 0.4 * dt)
  r.speed = moved
  r.tube = false

  if (time < (r.paddleUntil ?? 0)) return
  r.caught = rising && heads > 0.35 && pace > 0.74 * face.speed && moved > 2 && -sea.ahead > 0.06 && r.under < 0.2 && r.mount === 1
  if (r.caught && b.prone) {
    r.tally = { began: time, seconds: 0, metres: 0, topSpeed: 0, waveHeight: 0, tube: 0 }
    enter(r, 'stand', time)
    return
  }
  const near = rising && heads > 0.35 && pace > 0.5 * face.speed && moved > 1.8
  if (press && near && r.mount === 1) {
    const steep = max(-sea.ahead, hypot(sea.ahead, sea.across) * 0.8)
    const late = ramp(0.95, 1.7, steep) + 0.5 * ramp(0, 0.6, sea.crest) * ramp(1.2, 2.5, face.tall)
    const early = r.caught ? 0 : 1
    r.balance = clamp(0.95 - (0.75 * late + 0.15 * early) / sqrt(ease(r, b)), 0.12, 1)
    r.fall = late > 0.5 ? 'late' : undefined
    v.x *= 1 - 0.14 * early
    v.z *= 1 - 0.14 * early
    r.caught = true
    r.nose = 0
    r.crouch = 1
    r.sit = 0
    enter(r, 'popup', time)
    return
  }
  // Lying down on a face this steep, the nose goes first. And nobody lies under a falling lip for long.
  const drops = r.mount < 1 || heads < 0.35 || r.under > 0.5 ? 0 : max(rising ? ramp(0.75, 1.5, -sea.ahead) * ramp(1, 2, face.tall) : 0, 0.7 * ramp(0.3, 0.8, sea.foam) * ramp(1.8, 3.5, face.tall))
  r.nose = clamp(r.nose + dt * (drops > 0 ? (2.2 * drops) / sqrt(ease(r, b)) : -2))
  if (r.nose >= 1) return fallOff(s, r, 'nose', time)
  const peel = env.sea.field?.peel
  if (sea.on && peel && r.under < 0.5 && face.tall > 1.2 && lipOf(face, sea.crest, env.sea.hollow, lip)) {
    const tip = lip.throw * lip.falling
    if (face.ahead > 0 && abs(face.ahead - tip) < 0.5 && (1 - sea.high) * face.tall > dropped(lip.falling) - 0.3) return fallOff(s, r, 'lip', time)
  }
  // A wall of foam knocks anyone off who does not go under it.
  if (sea.foam > 0.55 && r.under < 0.5 && r.mount === 1 && face.tall > 1.7 && heads < 0.5) return fallOff(s, r, 'foam', time)
  const grounded = still < AGROUND || (still < 0.75 && rise)
  if (grounded && r.mount > 0.9 && (rise || moved < 1.5 || still < 0.2)) {
    enter(r, 'carry', time)
    s.mode = 'wade'
    s.grounded = true
    r.sit = r.under = 0
  }
}

/** What weight shifted at the right moment adds to get a board up to the speed of the wave. */
const helps = (r: Surfing, pace: number) => (of(PUSH, r) + 0.8 * r.skill) * ramp(0.05, 0.22, -sea.ahead) * ramp(1.05, 0.75, pace / face.speed)

/** How much a rider can get away with. */
const ease = (r: Surfing, b: Board) => b.forgives * (1 + 0.9 * r.skill) * of(EASE, r)

/** Seconds to get from the chest to the feet. */
export const popTime = (r: Readonly<Surfing>): number => 0.95 - 0.3 * r.skill

function stand(s: Swimmer, r: Surfing, input: Intent | undefined, env: Environment, time: number): void {
  const b = boardOf(r.board)
  const { position: p, velocity: v } = s
  const popping = r.phase === 'popup'
  const t = clamp((time - r.since) / popTime(r))
  const forward = axis(input?.forward)
  const side = axis(input?.strafe)
  const rise = (input?.vertical ?? 0) > 0.5
  const press = rise && !r.held
  r.held = rise
  const low = (input?.vertical ?? 0) < -0.1
  const pumps = !!input?.fast && !popping
  look(env, p.x, p.z, s.yaw, b, time)
  const moved = hypot(v.x, v.z)
  const can = ease(r, b)

  const tally = (r.tally ??= { began: time, seconds: 0, metres: 0, topSpeed: 0, waveHeight: 0, tube: 0 })

  // Steering: keys and mouse lean the board. Left alone, it finds its own line along the face.
  const glance = Number.isFinite(input?.yaw) ? wrap(input!.yaw - s.yaw) : 0
  let want = clamp(-side + (abs(glance) > 0.03 ? glance * 1.6 : 0), -1, 1)
  if (press && !popping && time - r.since > 0.9) r.leaving = true
  const { nx, nz, speed: c, tall } = face
  let hint = 0
  if (sea.on && tall > 0.3) {
    const fx = -sin(s.yaw), fz = -cos(s.yaw)
    const heads = fx * nx + fz * nz
    /** Which way along the crest: 1 if the shoulder lies to the left of someone facing the beach. */
    const peel = env.sea.field?.peel
    let way = Math.sign(fz * nx - fx * nz) || 1
    if (peel && (abs(heads) > 0.85 || time - r.since < 1)) way = openSide(peel.spot, nx, nz)
    // Where the lip throws, the way past it is lower down.
    const under = ramp(-1.5, 0.3, sea.crest) * ramp(3.4, 1.6, sea.crest)
    const aim = (r.leaving ? -1.2 : 0.5 + 0.55 * under) * min(face.length, 1.3 * tall)
    const pace = clamp((c + (r.leaving ? -4 - 0.5 * c : 1.5 * (aim - face.ahead)) - (sea.x * nx + sea.z * nz)) / max(3, moved), r.leaving ? -0.8 : -0.4, 0.97)
    // `way` of 1 lies to the right of the way the wave goes, which is a lesser yaw.
    const goal = Math.atan2(-nx, -nz) - way * Math.acos(pace)
    hint = clamp(wrap(goal - s.yaw) * 2.2, -1, 1)
  }
  const guided = (r.leaving ? 1 : clamp(of(GUIDE, r) + 0.2 * r.skill)) * (1 - ramp(0.1, 0.5, abs(want)))
  want += hint * guided
  r.steer += (clamp(want, -1, 1) - r.steer) * (5 + 2 * b.turn) * dt
  const agile = ramp(1.2, 4.5, moved) * (popping ? 0.35 : 1)
  const rate = r.steer * b.turn * agile * (1 + 0.25 * Number(low))
  s.yaw += rate * dt

  const stalls = max(0, -forward)
  const drives = max(0, forward)
  let thrust = -2.2 * stalls * ramp(1, 4, moved)
  const slope = hypot(sea.ahead, sea.across)
  if (pumps && sea.on) thrust += 2.1 * ramp(0.12, 0.5, slope) * max(0, sin(time * 7.5)) * (0.7 + 0.6 * r.skill)
  if (sea.on && time - r.since < 1.6) thrust += helps(r, v.x * nx + v.z * nz)
  // Where the wave is about to overtake them, a rider shifts their weight for all the speed there is.
  if (sea.on && !popping && !r.leaving) thrust += (0.4 * of(PUSH, r) + 0.5 * r.skill) * ramp(-2.5, 0, sea.crest) * ramp(3.6, 2, sea.crest) * ramp(0.05, 0.3, slope)
  slide(s, s.yaw, thrust, b.drag * (popping ? 1.25 : 1) * (1 - 0.14 * drives) * (1 + 0.9 * stalls), popping ? 8 : 17)
  const still = go(s, env)

  // The board leaves the water where the face drops away faster than it falls.
  const planing = ramp(1.5, 4, moved)
  const rest = sea.level + float(b, planing)
  const before = r.at.y
  const fell = v.y - G * dt
  const lying = popping ? CHEST * (1 - ramp(0.25, 0.75, t)) : b.prone ? CHEST : 0
  let hit = 0
  const floor = env.sea.level - still + 0.06
  const surface = max(rest, floor)
  // The rise from the chest to the feet is no jump.
  const next = r.at.y + fell * dt
  if (next > surface + 0.05 && moved > 3) {
    r.airborne = true
    p.y = next + lying
    v.y = fell
    r.lift += (-G - r.lift) * 10 * dt
  } else {
    const flows = (surface - before) / dt
    if (r.airborne) hit = max(0, flows - fell)
    r.airborne = false
    p.y = surface + lying
    r.lift += (clamp((clamp(flows, -14, 14) - v.y) / dt, -8, 13) - r.lift) * 7 * dt
    v.y = clamp(flows, -14, 14)
  }

  lay(s, r)
  r.at.y = p.y - lying
  const bank = r.steer * ramp(1.5, 7, moved)
  r.pitch += (Math.atan(sea.ahead) + 0.1 * stalls + 0.03 - r.pitch) * (r.airborne ? 3 : 13) * dt
  r.roll += (Math.atan(sea.across) * 0.9 + 0.5 * bank - r.roll) * (r.airborne ? 3 : 12) * dt
  r.lean += (0.75 * bank - r.lean) * 9 * dt
  const bends = clamp(0.25 + 0.5 * abs(bank) + 0.75 * Number(low) + 0.5 * Number(r.tube) + (pumps ? 0.25 + 0.25 * sin(time * 7.5) : 0) + 0.05 * max(0, r.lift) + (popping ? 1 - t : 0))
  r.crouch += (bends - r.crouch) * 8 * dt
  s.pitch = r.pitch
  s.prone = b.prone ? 1 : popping ? 1 - ramp(0.15, 0.75, t) : max(0, s.prone - 4 * dt)
  s.mode = 'surface'
  s.immersion = b.prone ? 0.3 : 0.05 + 0.3 * s.prone
  s.grounded = false
  s.effort += (0.35 + 0.4 * abs(r.steer) - s.effort) * 4 * dt
  r.speed = moved
  r.caught = true
  r.under = r.sit = 0

  if (!popping && sea.on && !r.leaving && moved > 2) {
    if (abs(rate) > 0.35 && abs(side) + abs(glance) > 0.1) tally.carved = (tally.carved ?? 0) + abs(rate) * dt
    if (sea.crest > -1 && sea.crest < 2.6 && face.ahead > 0 && face.ahead < 1.4 * tall && sea.foam < 0.5)
      tally.critical = (tally.critical ?? 0) + dt
  }
  tally.seconds += dt
  tally.metres += moved * dt
  tally.topSpeed = max(tally.topSpeed, moved)
  if (sea.on) tally.waveHeight = max(tally.waveHeight, tall * face.weight)

  // What upsets a rider, in shares of their balance each second.
  const pull = abs(rate) * moved
  let upset = 0.06 * max(0, pull - 9) + 0.16 * max(0, abs(r.steer) - 0.55) * ramp(5, 2, moved)
  upset += sea.foam * 0.42 * ramp(0.7, 3.2, tall) + (pumps ? 0.05 : 0)
  upset += 0.1 * max(0, slope - 1.1) * max(0, 1 - drives)
  let knock = 0.12 * max(0, hit - 2.5)
  r.tube = false
  const peel = env.sea.field?.peel
  if (sea.on && peel && lipOf(face, sea.crest, env.sea.hollow, lip) && face.ahead > -0.2) {
    const tip = lip.throw * lip.falling
    const top = p.y - sea.high * tall + tall
    const head = p.y + (b.prone ? 0.35 : 1.62 - 0.62 * r.crouch)
    const over = top - dropped(min(lip.falling, max(0, face.ahead) / max(0.1, lip.throw)))
    if (face.ahead < tip - 0.35) {
      if (face.ahead < 0.28 * face.length && lip.falling > 0.15) upset += 2 * ramp(0.9, 2.4, tall)
      else if (over > head - 0.1) r.tube = lip.falling > 0.3
      else if (face.ahead > 0.7) upset += 2.2 * ramp(0.9, 2.4, tall)
    } else if (face.ahead < tip + 0.45 && over < head && over > p.y - 0.4) {
      upset += 3.4 * ramp(0.9, 2.4, tall)
      if (r.balance < 0.5) r.fall = 'lip'
    }
    if (upset > 2 && tall > 1.2) r.fall = 'lip'
  }
  const clean = !popping && !r.leaving && sea.on && moved > 2 && r.balance > 0.45 && sea.foam < 0.5
  const alongFace = peel ? openSide(peel.spot, nx, nz) * (sin(s.yaw) * nz - cos(s.yaw) * nx) : 0
  tricks(tally, clean, alongFace, r.tube)
  if (r.tube) {
    tally.tube += dt
    // Only someone folded up small has room in there.
    upset += low ? 0.03 : 0.34
    r.fall ??= 'lip'
  }
  // Steep into flat, the nose digs in.
  const digs = sea.bend / (b.rocker * (1 - 0.35 * drives + 0.6 * stalls + 0.25 * r.skill)) - 1
  const falls = ramp(0.1, 0.5, -Math.sin(r.pitch)) * ramp(3, 6, moved)
  r.nose = clamp(r.nose + dt * (digs > 0 ? (4.5 * digs * falls) / sqrt(can) : -2.5))
  if (r.nose >= 1) return fallOff(s, r, 'nose', time)
  if (upset > 0.25 && r.fall === undefined && sea.foam > 0.3) r.fall = 'foam'
  r.balance = clamp(r.balance - (upset * dt + knock) / can + (upset < 0.12 ? 0.3 * dt : 0))
  if (r.balance > 0.7 && upset < 0.1) r.fall = undefined
  if (r.balance <= 0) return fallOff(s, r, r.fall ?? 'balance', time)

  if (popping) {
    if (t < 1) return
    enter(r, 'stand', time)
    return
  }
  // A small wave cannot keep anyone who has turned away from it.
  const turned = r.leaving && tall < 1.3 && -sin(s.yaw) * nx - cos(s.yaw) * nz < 0.25
  const over = sea.on && (turned || face.ahead < -0.25 * tall - 0.6)
  const lost = !sea.on || tall < 0.25 || face.ahead > 4.5 * tall + 2
  const slow = moved < (b.prone ? 1 : 1.5)
  r.idle = over || (slow && time - r.since > 0.8) || (lost && moved < 2.6) ? r.idle + dt : 0
  if (still < 0.3 || r.idle > 0.55) {
    const beach = still < 0.3
    end(r, over ? 'out' : 'over', time)
    r.idle = 0
    if (beach) {
      enter(r, 'carry', time)
      s.prone = 0
      s.mode = 'wade'
      s.grounded = true
      p.y = env.sea.level - still
    } else {
      enter(r, 'paddle', time)
      r.mount = 1
      p.y = r.at.y + (b.prone ? CHEST : 0)
    }
  }
}
/** 1 if a wave that goes along `nx`, `nz` stays open to the right of it, -1 to the left. */
export function openSide({ from, to }: { from: [number, number]; to: [number, number] }, nx: number, nz: number): 1 | -1 {
  return (to[0] - from[0]) * -nz + (to[1] - from[1]) * nx > 0 ? 1 : -1
}

function wipeout(s: Swimmer, r: Surfing, env: Environment, time: number): void {
  const b = boardOf(r.board)
  const { position: p, velocity: v } = s
  const t = time - r.since
  look(env, p.x, p.z, s.yaw, b, time)
  const floor = env.terrain.heightAt(p.x, p.z)
  const surface = sea.level
  const held = t < r.hold
  const wild = held ? exp(-t / max(0.6, 0.45 * r.hold)) : 0
  const tall = sea.on ? face.tall * face.weight : 0
  // Tumbled along for a while, then let go of, and up to the light.
  const along = 0.45 * wild * (sea.on ? face.speed : 2)
  const k = 1 - exp(-1.9 * dt)
  v.x += ((sea.on ? face.nx * along : 0) - v.x) * k
  v.z += ((sea.on ? face.nz * along : 0) - v.z) * k
  const deep = max(floor + 0.35, surface - 0.55 - 0.34 * tall - 0.1 * r.hold)
  const climbs = held ? clamp((deep - p.y) * 1.6, -3.4, 1) : clamp((surface - 0.16 - p.y) * 2.4, -1, 1.7)
  v.y += (climbs - v.y) * (1 - exp(-3.5 * dt))
  go(s, env)
  p.y = max(env.terrain.heightAt(p.x, p.z) + 0.25, min(p.y + v.y * dt, surface + 1.5))
  s.prone = min(1, s.prone + 2 * dt)
  s.mode = surface - p.y > 0.29 ? 'underwater' : 'surface'
  s.immersion = clamp((surface - p.y + 0.18) / 0.36)
  s.effort += ((held ? 0.2 : 0.8) - s.effort) * 4 * dt
  s.phase = (s.phase + dt * 0.6) % 1
  // Head over heels, slower and slower. The drawing turns the whole body by these.
  r.pitch = wild * sin(t * 5.1) * 1.1
  r.roll = wild * 5 * sin(t * 1.9 + 0.6)
  s.pitch += ((held ? -0.3 * wild : 0.9 * ramp(0.3, 1.2, surface - p.y)) - s.pitch) * 5 * dt
  s.yaw += wild * 2.1 * dt
  r.lean = 0
  r.balance = min(1, r.balance + 0.2 * dt)

  // The board stays afloat, and the cord keeps it near.
  const { at } = r
  const top = level(env, at.x, at.z, time)
  at.x += (v.x * 0.6 + sea.x * 0.25) * dt
  at.z += (v.z * 0.6 + sea.z * 0.25) * dt
  const dx = at.x - p.x, dz = at.z - p.z
  const gap = hypot(dx, dz, 0.6 * (top - p.y))
  const room = held ? LEASH : max(0.55, LEASH - (t - r.hold) * 1.7)
  if (gap > room) {
    at.x -= dx * (1 - room / gap)
    at.z -= dz * (1 - room / gap)
  }
  const jump = t < 0.9 ? 1.3 * sin((PI * t) / 0.9) * ramp(0.5, 2, tall) : 0
  at.y += (top + 0.02 + jump - at.y) * (1 - exp(-9 * dt))
  r.yaw += (0.9 * wild + 0.1) * dt
  if (held || surface - p.y > 0.3 || t < r.hold + 0.9) return
  enter(r, 'paddle', time)
  r.fall = undefined
  r.balance = 1
  r.mount = 0
  r.idle = 0
}

/** Moves someone who has a board by one step. Returns false while they simply walk with it. */
export function surfing(s: Swimmer, input: Intent | undefined, world: World, env: Environment): boolean {
  const r = s.ride
  if (!r) return false
  const { time } = world
  const before = r.yaw
  s.activity = 'surf'
  switch (r.phase) {
    case 'carry':
      return carry(s, r, env, time)
    case 'paddle':
      paddle(s, r, input, env, time)
      // While getting back on, the board turns in under the body instead of being there at once.
      if (r.mount < 1) r.yaw = before + wrap(s.yaw - before) * min(1, 5 * dt)
      break
    case 'popup':
    case 'stand':
      stand(s, r, input, env, time)
      break
    case 'wipeout':
      wipeout(s, r, env, time)
  }
  return true
}

export function copyRide(from: Surfing, to?: Surfing): Surfing {
  const at = Object.assign(to?.at ?? { x: 0, y: 0, z: 0 }, from.at)
  return Object.assign(to ?? ({} as Surfing), from, { at, fall: from.fall, tally: from.tally, done: from.done })
}

/** A board between two ticks, for drawing only. */
export function betweenRides(a: Surfing, b: Surfing, t: number, out: Surfing): void {
  for (const k of ['x', 'y', 'z'] as const) out.at[k] = a.at[k] + (b.at[k] - a.at[k]) * t
  for (const k of ['pitch', 'roll', 'yaw'] as const) out[k] = a[k] + wrap(b[k] - a[k]) * t
  for (const k of ['lean', 'steer', 'crouch', 'sit', 'under', 'mount'] as const) out[k] = a[k] + (b[k] - a[k]) * t
}

/** How far past the break people wait, in metres, which is less than nothing. */
const seat = ({ height }: Break) => -(2.5 + 0.9 * height)

/** The place to wait for waves, just outside where the largest break, and the way to the beach from there. It lies further out while the sea is low. */
export function lineup(spot: Break, along = 0.12, level = 0): { x: number; z: number; yaw: number } {
  const way = bearings(spot)
  const reach = way.length * along
  const out = seat(spot) + level * RETREAT
  const x = spot.from[0] + way.lx * reach + way.nx * out
  const z = spot.from[1] + way.lz * reach + way.nz * out
  return { x, z, yaw: Math.atan2(-way.nx, -way.nz) }
}

/** Waves that a learner can take are at least this share of the largest. */
export const RIDEABLE = 0.58

/** A wave on its way, and the heading to take it on. */
export interface Coming extends Arriving {
  yaw: number
}
export const createComing = (): Coming => ({ seconds: 0, tall: 0, share: 0, yaw: 0 })

/** When the wave after `n` others lifts someone at a point, and how tall it is. Returns false where nobody surfs. */
export function coming(env: Pick<Environment, 'sea'>, x: number, z: number, time: number, out: Coming, n = 0): boolean {
  const { sea } = env
  if (!sea.faceAt?.(x, z, time, face) || !sea.waveAfter(x, z, time, n, out)) return false
  out.yaw = Math.atan2(-face.nx, -face.nz)
  return true
}

/** Where a surfer wants to be. */
export interface Aim {
  x: number
  z: number
  /** Goes for the next good wave from wherever they are. */
  takes: boolean
  /** On the way in, when broken waves are welcome. */
  home: boolean
}

/**
 * What someone who knows how to surf does next: sits and waits, turns for a good wave, paddles, stands up and
 * takes the open face. `eager` from 0 to 1 is how small a wave they go for, `seed` sets the rhythm of their turns.
 * With an `aim` they wait there, and take waves only when it says so.
 */
export function surferIntent(s: Readonly<Swimmer>, world: Readonly<World>, env: Environment, eager = 0.5, seed = 0, aim?: Readonly<Aim>): Intent {
  const r = s.ride
  const mine: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: s.yaw, pitch: 0, fast: false, stroke: 'freestyle', activity: 'surf' }
  const spot = env.sea.field?.peel?.spot
  if (!r || !spot || r.phase === 'wipeout') return mine
  const { time } = world
  const { x, z } = s.position
  const own = lineup(spot, 0.1 + 0.4 * ((seed * 7.13) % 1), env.sea.level)
  const shore = aim ?? own
  if (r.phase === 'carry') {
    mine.yaw = Math.atan2(x - shore.x, z - shore.z)
    mine.forward = 1
    return mine
  }
  if (r.phase === 'paddle') {
    const near = coming(env, x, z, time, next)
    // Close enough to go from. Someone paddling back goes on to the very place before they sit up.
    const off = hypot(shore.x - x, shore.z - z)
    const lined = off < (r.sit > 0.1 ? 9 : 3) + spot.height
    const takes = aim ? aim.takes || r.caught : off < 14 + 2 * spot.height && next.tall > spot.height * (0.9 - 0.35 * eager)
    if (near && (takes || r.caught) && next.seconds < 3.2) {
      mine.yaw = next.yaw
      mine.forward = next.seconds < 2.7 ? 1 : 0
      mine.fast = true
      mine.vertical = r.caught && world.tick % 8 < 4 ? 1 : 0
    } else if (!lined) {
      mine.yaw = Math.atan2(x - shore.x, z - shore.z)
      mine.forward = 1
      // Waves that have broken are dived under.
      if (!aim?.home && near && next.seconds < 1.1 && face.ahead > 0 && face.since > 0.5) mine.vertical = -1
    } else mine.yaw = own.yaw + PI * 0.8 + 0.5 * sin(time * 0.21 + seed * 9)
    return mine
  }
  const t = time - (r.tally?.began ?? time)
  if (t > 2.5) mine.strafe = 0.7 * sin(t * 1.9 + seed * 6) * Number(sin(t * 0.8 + seed * 3) > 0.2)
  if (t > 7 + 6 * ((seed * 3.7) % 1)) mine.vertical = world.tick % 8 < 4 ? 1 : 0
  return mine
}
const next = createComing()

/** Travel out on the shoulder, turn back toward the curl and regain the open face. */
export function tricks(t: Tally, clean: boolean, along: number, tube: boolean) {
  t.underLip = clean && tube ? (t.underLip ?? 0) + dt : 0
  if (t.underLip >= 0.4) t.tubeRide = true
  if (!clean) t.turnStage = 0
  else if (along > 0.35) {
    if (t.turnStage === 2) t.cutback = true
    t.turnStage = 1
  } else if (along < -0.25 && t.turnStage === 1) t.turnStage = 2
}
