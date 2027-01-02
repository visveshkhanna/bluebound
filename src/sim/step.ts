import { trim as scubaTrim } from './scuba'
import { shift } from './day'
import { flood } from './tide'
import { aboard, boatsStep } from './boat'
import { crafting, craftsStep } from './craft'
import { surfing } from './surf'
import { tubing } from './tube'
import { hauling } from './ledge'
import { heavier } from '../site/waters'
import { pressure } from './vitals'
import { byHand, idle, strokes } from './strokes'
import type { Entry } from '../site/site'
import type { Environment, Intent, Swimmer, Vec3, World } from './types'
import { TICK as dt } from './types'

export function createWorld(): World {
  return { day: { hour: 12, speed: 0 }, tick: 0, time: 0, swimmers: {} }
}

/** Metres of sand between still water and where people arrive. */
const DRY = 0.35
/** Most metres that the tide can push someone who arrives up the beach. */
const BACK = 45

/** Where to arrive at an entry: the place itself, or further up the beach while the tide covers it. */
export function landing({ x, z, facing }: Pick<Entry, 'x' | 'z' | 'facing'>, env: Environment): { x: number; z: number } {
  if (!env.tide) return { x, z }
  const { terrain, sea, bounds } = env
  const away = Math.hypot(facing[0] - x, facing[1] - z) || 1
  const dx = (x - facing[0]) / away
  const dz = (z - facing[1]) / away
  const best = { x, z }
  let highest = terrain.heightAt(x, z)
  for (let d = 1; d < BACK && highest < sea.level + DRY; d++) {
    const at = { x: x + dx * d, z: z + dz * d }
    const ground = terrain.heightAt(at.x, at.z)
    if (ground > bounds.maxLandHeight || ground > highest + 1.2 || terrain.walls?.keepOut({ ...at }, 0.5)) break
    if (ground > highest) {
      highest = ground
      Object.assign(best, at)
    }
  }
  return best
}

export function createSwimmer(id: string, entry: Entry, env: Environment): Swimmer {
  const { x, z } = landing(entry, env)
  return {
    id,
    position: { x, y: env.terrain.heightAt(x, z), z },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: Math.atan2(entry.x - entry.facing[0], entry.z - entry.facing[1]),
    pitch: 0,
    mode: 'walk',
    activity: 'swim',
    stroke: 'freestyle',
    phase: 0,
    effort: 0,
    prone: 0,
    immersion: 0,
    grounded: true,
    height: 1.8,
    abilities: {
      walkSpeed: 1.5,
      runSpeed: 4,
      swimSpeed: 1.3,
      fastSwimSpeed: 1.9,
      breath: Infinity,
      maxDepth: Infinity,
    },
  }
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const axis = (v = 0) => (Number.isFinite(v) ? clamp(v, -1, 1) : 0)
// Steep enough that a surface swimmer can look at the reef without diving.
const DIVE_PITCH = -0.6
/** Moving water slower than this, in m/s over the whole body, is held by the feet. */
const GRIP = 0.16
const SCULL = 0.2
/** Depths, as shares of a person's height, at which someone walking in begins to swim, */
export const AFLOAT = 0.85
/** may lie down and swim on purpose, */
export const LIE_DOWN = 0.6
/** can still stand up on purpose, */
export const REACH = 0.8
/** and ends up on their feet. */
const AGROUND = 0.34
const normal = { x: 0, y: 0, z: 0 }
const flow = { x: 0, z: 0 }

const border = { inside: false, distance: Infinity, nx: 0, nz: 0 }
/** Finds the nearest edge of the swimming area. `nx`, `nz` lead from it to the place asked about. */
export function edge(water: Environment['bounds']['water'], x: number, z: number) {
  let inside = false,
    distance = Infinity,
    nx = 0,
    nz = 0
  for (let i = 0; i < water.length; i++) {
    const [a, b] = water[i]!
    const [c, d] = water[(i + 1) % water.length]!
    if (b > z !== d > z && x < a + ((z - b) * (c - a)) / (d - b)) inside = !inside
    const dx = c - a,
      dz = d - b
    const t = clamp(((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz))
    const rx = x - a - t * dx,
      rz = z - b - t * dz
    const r = Math.hypot(rx, rz)
    if (r < distance) {
      distance = r
      nx = rx
      nz = rz
    }
  }
  return Object.assign(border, { inside, distance, nx, nz })
}

/** The place itself, or the nearest one well inside the swimming area. */
export function within({ water, soften }: Environment['bounds'], x: number, z: number): { x: number; z: number } {
  const { inside, distance, nx, nz } = edge(water, x, z)
  if (inside || !distance || !Number.isFinite(distance)) return { x, z }
  const back = 1 + soften / distance
  return { x: x - nx * back, z: z - nz * back }
}

/** A restoring acceleration across the buffer. */
function boundary(s: Swimmer, { water, soften }: Environment['bounds']) {
  const { inside, distance, nx, nz } = edge(water, s.position.x, s.position.z)
  if (!distance || !Number.isFinite(distance)) return
  const sign = inside ? 1 : -1
  const push = (12 * clamp(1 - (sign * distance) / soften) ** 2 * sign * dt) / distance
  s.velocity.x += nx * push
  s.velocity.z += nz * push
}

/** Most metres in one tick that rock pushes a swimmer. More than anyone can swim. */
const PUSH = 0.08

/** Keeps a swimmer out of the roof of a cave, and out of its walls, which are where the roof comes down. */
function duck(s: Swimmer, terrain: Environment['terrain']) {
  if (!terrain.roofAt) return
  const { position: p, velocity: v } = s
  const head = (1 - s.prone) * s.height + s.prone * (0.3 + 0.6 * Math.abs(Math.sin(s.pitch)))
  const roof = (x: number, z: number) => Math.min(99, terrain.roofAt!(x, z))
  const over = p.y + head - roof(p.x, p.z)
  if (over <= 0) return
  const d = 0.05
  const nx = (roof(p.x + d, p.z) - roof(p.x - d, p.z)) / (2 * d)
  const nz = (roof(p.x, p.z + d) - roof(p.x, p.z - d)) / (2 * d)
  const length = Math.hypot(nx, 1, nz)
  const push = Math.min(PUSH, over / length) / length
  p.x += nx * push
  p.y -= push
  p.z += nz * push
  const into = Math.min(0, v.x * nx - v.y + v.z * nz) / length ** 2
  v.x -= nx * into
  v.y += into
  v.z -= nz * into
  p.y = Math.max(p.y, terrain.heightAt(p.x, p.z) + s.prone * 0.18)
}

/** Half the width of someone beside a wall. */
const SHOULDER = 0.32
const aside = { x: 0, z: 0 }

/** Keeps a swimmer out of buildings. `limit` is the highest ground that can be stepped aside to. */
function skirt(s: Swimmer, terrain: Environment['terrain'], limit: number, x: number, z: number) {
  const { position: p, velocity: v } = s
  aside.x = p.x
  aside.z = p.z
  if (!terrain.walls?.keepOut(aside, SHOULDER)) return
  const nx = aside.x - p.x
  const nz = aside.z - p.z
  const into = Math.min(0, v.x * nx + v.z * nz) / Math.max(1e-9, nx * nx + nz * nz)
  v.x -= nx * into
  v.z -= nz * into
  const free = terrain.heightAt(aside.x, aside.z) <= limit && !terrain.walls.keepOut(aside, SHOULDER * 0.9)
  p.x = free ? aside.x : x
  p.z = free ? aside.z : z
}

/** How far a rope keeps off the middle of a body, and how deep that must be to pass below. */
const ROPE = 0.3
const BELOW = 0.45

/** Lane ropes stop whoever is playing at the surface. Others lift them out of their way. */
function lane(s: Swimmer, { lido }: Environment, x: number) {
  const { position: p, velocity: v } = s
  if (!lido || !s.vitals) return
  s.atRope = false
  const { ropes } = lido
  if (p.z < ropes.north || p.z > ropes.south || p.y > 0.1 || p.y + (1 - s.prone) * s.height < -BELOW) return
  for (const at of ropes.x) {
    const side = x < at ? -1 : 1
    const over = ROPE - (p.x - at) * side
    if (over <= -0.15) continue
    s.atRope = true
    if (over <= 0) return
    p.x += side * Math.min(0.03, over)
    if (v.x * side < 0) v.x = 0
    return
  }
}

function move(s: Swimmer, env: Environment, floor: number) {
  const { position: p, velocity: v } = s
  const { terrain, bounds } = env
  let x = p.x + dt * v.x,
    z = p.z + dt * v.z
  let next = terrain.heightAt(x, z)
  // The position moves from the soles to the torso as the swimmer rolls forward.
  const clearance = s.prone * (0.18 + 0.68 * Math.abs(Math.sin(s.pitch)))
  // Water carries most of a wader's weight, so a ledge that stops a walker can be climbed.
  const climb = 0.8 + 3 * s.immersion
  const limit = Math.max(
    floor,
    Math.min(bounds.maxLandHeight, Math.max(p.y - clearance, floor) + climb * Math.hypot(x - p.x, z - p.z)),
  )
  const { x: nx, y: ny, z: nz } = terrain.normalAt(x, z, normal)
  const steep = ny < 1 / Math.hypot(1, climb) && next > Math.max(p.y - clearance, floor)
  if (next > limit || steep) {
    const into = Math.min(0, v.x * nx + v.z * nz) / Math.max(1e-6, nx * nx + nz * nz)
    v.x -= nx * into
    v.z -= nz * into
    x = p.x + dt * v.x
    z = p.z + dt * v.z
    next = terrain.heightAt(x, z)
    if (next > limit) {
      x = p.x
      z = p.z
      next = floor
    }
  }
  const { x: fromX, z: fromZ } = p
  p.x = x
  p.z = z
  lane(s, env, fromX)
  // One can dive under a fallen tree, or hold on behind it.
  if (p.y < 0.4 && p.y > -0.6) env.sea.river?.keepOff(p, v, 0.3)
  x = p.x
  skirt(s, terrain, bounds.maxLandHeight, fromX, fromZ)
  if (p.x !== x || p.z !== z) next = terrain.heightAt(p.x, p.z)
  const bottom = next + clearance
  p.y += v.y * dt
  // Feet follow the ground downhill instead of hopping off it each tick.
  const onFoot = s.grounded && s.prone === 0 && p.y - bottom < 0.06
  s.grounded = onFoot || p.y <= bottom
  if (s.grounded) {
    p.y = bottom
    v.y = onFoot ? 0 : Math.max(0, v.y)
  }
  duck(s, terrain)
}

/** Half the length over which a floating body averages the waves, in metres. */
const SPAN = 0.8

/** Mean height of the sea along a body facing `yaw`, and through `tilt` how far it slopes up ahead. */
function ride(env: Environment, x: number, z: number, yaw: number, time: number, tilt?: { slope: number }): number {
  const at = (along: number) => {
    const ax = x - Math.sin(yaw) * along
    const az = z - Math.cos(yaw) * along
    return env.sea.height(ax, az, time, env.terrain.heightAt(ax, az))
  }
  const head = at(SPAN)
  const feet = at(-SPAN)
  if (tilt) tilt.slope = (head - feet) / (2 * SPAN)
  return (head + at(0) + feet) / 3
}
const tilt = { slope: 0 }

function advance(s: Swimmer, input: Intent | undefined, env: Environment, time: number) {
  const { position: p, velocity: v, abilities: a } = s
  let forward = axis(input?.forward),
    side = axis(input?.strafe)
  const vertical = axis(input?.vertical)
  const yaw = Number.isFinite(input?.yaw) ? input!.yaw : s.yaw
  const pitch = clamp(Number.isFinite(input?.pitch) ? input!.pitch : 0, -Math.PI / 2, Math.PI / 2)
  const fast = input?.fast === true
  if (input?.stroke === 'freestyle' || input?.stroke === 'breaststroke') s.stroke = input.stroke
  if (input?.activity) s.activity = input.activity
  const scuba = s.activity === 'scuba'
  const free = s.activity === 'freedive'
  const floor = env.terrain.heightAt(p.x, p.z)
  const surface = env.sea.height(p.x, p.z, time, floor)
  const depth = surface - floor
  const wasSwimming = s.mode === 'surface' || s.mode === 'underwater'
  // Whoever times their own strokes goes forward by them, and not for as long as a key is down.
  const own = wasSwimming && s.prone > 0.5 && byHand(s, input)
  const push = own ? strokes(s, input!) : 0
  if (own) forward = idle(s.own!) < 1.2 ? 1 : Math.min(0, forward)
  else if (s.own) s.own = s.legs = undefined
  const diving = vertical < -0.1 || (s.activity !== 'snorkel' && forward > 0 && pitch < DIVE_PITCH)
  const standing = vertical > 0.5
  const lying = vertical < -0.1
  const moving = forward !== 0 || side !== 0
  const standDepth = s.height * (standing ? REACH : AGROUND)
  const swimDepth = s.height * (lying ? LIE_DOWN : AFLOAT)
  // A passing wave neither floats someone who stands nor puts a swimmer on their feet.
  // Only a deliberate start or stop, or the depth of the water at rest, changes that.
  const still = env.sea.level - floor
  const swim = wasSwimming
    ? (standing ? still : Math.max(depth, still)) > standDepth
    : ((lying || moving) && !standing ? depth : still) > swimDepth
  const submerged = s.mode === 'underwater' ? surface - p.y > 0.29 : diving && surface - p.y > 0.43
  const under = swim && s.prone === 1 && submerged
  s.mode = swim
    ? under
      ? 'underwater'
      : 'surface'
    : depth > (s.mode === 'walk' ? 0.09 : 0.02)
      ? 'wade'
      : 'walk'
  // No stroke drives a swimmer backwards or sideways, only sculling.
  if (swim) {
    forward = Math.max(forward, SCULL * forward)
    side *= SCULL
  }
  const tip = clamp(Number(swim) - s.prone, -1.4 * dt, 1.4 * dt)
  s.prone += tip
  // People tip over about their hips, so the feet leave the ground or reach for it.
  p.y = Math.max(floor, p.y + tip * s.height * 0.55)
  const blend = s.prone ** 2 * (3 - 2 * s.prone)
  const turn = yaw - s.yaw
  s.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * 7 * dt
  const look = swim && (diving || under) ? pitch : 0
  // Rise and dive steer a stroke. Between strokes the hands scull, which does little, but always something.
  const scull = own && under && idle(s.own!) >= 1.2 ? 0.35 * vertical : vertical
  let dy = swim ? scull + forward * Math.sin(look) : 0
  if (!under && dy > 0) dy = 0
  const ahead = forward * Math.cos(look)
  let dx = side * Math.cos(yaw) - ahead * Math.sin(yaw)
  let dz = -side * Math.sin(yaw) - ahead * Math.cos(yaw)
  const length = Math.hypot(dx, dy, dz)
  if (s.gear?.scooter && swim && s.prone === 1 && fast && forward > 0 && (s.charge ?? 1) > 0) {
    s.powered = true
    s.charge = Math.max(0, (s.charge ?? 1) - dt / 180)
  }
  const effort = s.powered ? 0.06 : own ? Math.min(1, s.own!.work + 0.25 * Math.max(Math.abs(vertical), Math.abs(side))) : Math.min(1, scuba && swim ? Math.hypot(forward, side) : length)
  dx /= Math.max(1, length)
  dy /= Math.max(1, length)
  dz /= Math.max(1, length)
  s.effort += (effort - s.effort) * 5 * dt
  const room = clamp((p.y - floor - 0.18) / 0.68)
  const afloat = swim && !under && !diving
  const level = afloat ? ride(env, p.x, p.z, s.yaw, time, tilt) : surface
  const lean = afloat ? clamp(0.7 * tilt.slope, -0.2, 0.2) : scuba ? 0.46 * forward * Math.sin(look) : dy
  s.pitch += (Math.asin(clamp(lean, -room, room)) * blend - s.pitch) * (afloat ? 2.5 : 5) * dt

  const kick = under || diving
  const breast = s.stroke === 'breaststroke'
  const walkSpeed = fast ? a.runSpeed * (1 - 0.75 * clamp(depth)) : a.walkSpeed * (1 - 0.58 * clamp(depth))
  const speed = s.powered ? a.fastSwimSpeed + 1.4 : (fast ? a.fastSwimSpeed : a.swimSpeed) * (breast ? 0.8 : 1) * (kick && free ? 1.12 : 1)
  const cadence = breast ? (kick ? 0.42 : 0.6) : kick && free ? 0.49 : 0.55
  if (!own) s.phase =
    (s.phase + dt * s.effort * (((1 - blend) * walkSpeed) / 1.6 + blend * cadence * (fast ? 1.45 : 1))) % 1
  const cycle = s.phase * 2 * Math.PI
  const pulse = s.powered ? 1 :
    own ? (idle(s.own!) < 1.2 ? push + 0.35 * Math.abs(vertical) : 1) :
    breast
      ? 1 + 0.5 * Math.sin(cycle)
      : kick
        ? 1
        : 1 + 0.16 * Math.sin(2 * cycle)

  const nextX = p.x + dt * v.x,
    nextZ = p.z + dt * v.z
  const waveRate = afloat ? (ride(env, nextX, nextZ, s.yaw, time + dt) - level) / dt : 0
  env.sea.flow(p.x, p.y, p.z, time, floor, flow)
  // Quadratic drag per unit mass, with extra resistance broadside.
  const ux = v.x - flow.x,
    uz = v.z - flow.z
  const drag = free && kick ? 0.36 : 0.53
  // A body held long between well timed strokes slips through the water.
  const slip = own && push < 0.1 ? 1 - 0.35 * s.own!.flow : 1
  const resistance = 0.22 + slip * drag * Math.hypot(ux, uz, v.y)
  const thrust = speed * (0.22 + drag * speed) * pulse
  const cross = 1.6 * (ux * Math.cos(s.yaw) - uz * Math.sin(s.yaw))
  // Someone on their feet is carried by whatever the sea does beyond what their feet can hold.
  const wet = (1 - blend) * clamp((depth - 0.25) / 0.9)
  const force = wet * Math.hypot(flow.x, flow.z)
  const carried = force > GRIP ? wet * (1 - GRIP / force) : 0
  v.x +=
    dt *
    ((1 - blend) * 8 * (dx * walkSpeed + carried * flow.x - v.x) +
      blend * (dx * thrust - resistance * ux - cross * Math.cos(s.yaw)))
  v.z +=
    dt *
    ((1 - blend) * 8 * (dz * walkSpeed + carried * flow.z - v.z) +
      blend * (dz * thrust - resistance * uz + cross * Math.sin(s.yaw)))
  if (depth > 0) boundary(s, env.bounds)

  const thickness = (1 - blend) * s.height + blend * 0.36
  s.immersion = clamp((surface - p.y + blend * 0.18) / thickness)
  const lift = (a.lift ?? (free ? 0.015 : 0.24)) - (env.waters ? heavier(env.waters) : 0)
  if (dy < 0) dy *= 1 - 0.82 * pressure(surface - p.y, a.maxDepth)
  const buoyancy = (9.81 + lift) * s.immersion - 9.81
  // Surface strokes hold the face above the moving waterline.
  const trim = afloat ? 32 * Math.max(0, level - p.y - 0.17) + 9 * (waveRate - v.y) : 0
  if (scuba && s.prone === 1 && swim && !afloat) scubaTrim(s, vertical, forward, look, fast)
  else {
    if (s.jacket !== undefined) s.jacket = 0
    v.y += dt * (buoyancy + blend * (dy * thrust - resistance * v.y + trim))
  }
  if (swim && v.y > 0 && s.prone === 1) {
    v.y = Math.min(v.y, Math.max(0.45, 4 * (surface - p.y - 0.12)))
  }
  move(s, env, floor)
}

/** A place as it is for someone at a point: in the cave there, or on the ground over it. */
export const layer = (env: Environment, { x, y, z }: Vec3): Environment =>
  env.under && env.terrain.caves!.holds(x, y, z) ? env.under : env

/** Advances the world in place by exactly one TICK. */
export function step(world: World, intents: Readonly<Record<string, Intent>>, env: Environment): void {
  flood(world, env, dt)
  if (env.ice) {
    env.ice.sea = env.sea
    env.ice.time = world.time
  }
  boatsStep(world, intents, env)
  craftsStep(world, intents, env)
  if (env.ice) {
    for (const b of world.boats ?? []) env.ice.keepOut(b, 1.9)
    for (const c of world.crafts ?? []) if (!c.ashore) env.ice.keepOut(c, 0.8)
  }
  for (const id in world.swimmers) {
    const s = world.swimmers[id]!
    if (s.powered) s.powered = false
    if (s.charge !== undefined && s.charge < 1 && (s.passage?.phase === 'helm' || (s.mode === 'walk' && s.grounded))) {
      s.charge = Math.min(1, s.charge + dt / 60)
    }
    const here = env.ice?.holds(s) ? env.ice.onTop(env) : layer(env, s.position)
    if (!tubing(s, intents?.[id], world, env) && !aboard(s, intents?.[id], world, env) && !surfing(s, intents?.[id], world, env) && !crafting(s, intents?.[id], world, env) && !hauling(s, intents?.[id], here)) advance(s, intents?.[id], here, world.time)
    if (env.ice && !s.passage && !s.crew) env.ice.keepOut(s.position, 0.45, s.velocity)
  }
  if (world.day.speed) shift(world.day, world.day.speed * dt / 3600)
  world.tick++
  world.time = world.tick * dt
}
