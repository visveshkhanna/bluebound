import { createCraft, CRAFTS, takeCraft, within, type Craft } from '../sim/craft'
import { launches, refusal } from '../sim/launch'
import { edge } from '../sim/step'
import type { Environment, Swimmer, World } from '../sim/types'
import { bearings } from '../sim/waves'
import type { Spot } from './beach'
import { staysDry, type Member } from './cast'
import { Chance } from './chance'
import type { Crowd, Person } from './crowd'

const { PI, sin, cos, hypot, min, max, abs, atan2, sign } = Math
const wrap = (a: number) => atan2(sin(a), cos(a))

const THINK = 6
/** Tallest swell, in metres from rest to crest, that they go out in. */
const MILD = 0.75
/** Nobody comes or goes nearer to a player than this. */
const OUT_OF_SIGHT = 90
/** Corners of the way round, and the least and most metres of each from the middle. */
const CORNERS = 10
const LEAST = 22
const MOST = 95
const DOWNPOUR = 0.6

/** What someone out on a kayak or a board has in mind. */
export interface Outing {
  craft: Craft
  /** The corner they make for, and which way round they go. */
  next: number
  way: 1 | -1
  /** Share of the way out from the middle, so that they do not follow in each other's wake. */
  wide: number
  /** World time until which they sit and look around, and at which they next will. */
  rests: number
  tires: number
  /** Has heard an alarm, and waits by the beach for the all-clear. */
  afraid: boolean
}

/** Who goes out on the water, the sportiest of those who are left. */
export function paddlersOf(cast: readonly Member[], seed: number): Member[] {
  const able = cast.filter((m) => !staysDry(m) && !m.guard && m.age < 0.6)
  if (able.length < 9) return []
  const from = new Chance(seed ^ 0x7c31)
  const first = Math.floor(from.next() * (able.length - 3))
  return able.slice(first, first + 3)
}

interface Trip {
  middle: Spot
  corners: Spot[]
}

/** A round trip in open water off an entry, or nothing where there is no room or too much swell. */
export function roundTrip(env: Environment, entry: Spot & { facing: [number, number] }): Trip | undefined {
  return findTrip(env, entry, 1.4) ?? findTrip(env, entry, 0.9)
}

/** `under` is the least water in metres, to which the height of the swell is added. */
function findTrip(env: Environment, entry: Spot & { facing: [number, number] }, under: number): Trip | undefined {
  const { terrain, sea, bounds } = env
  if (refusal(env, 'kayak') || launches(env, entry, CRAFTS.length).length < CRAFTS.length) return undefined
  const spot = sea.field?.peel?.spot
  // A river is long rather than wide.
  const [shore, least] = sea.river ? [5, 8] : [14, LEAST]
  const way = spot && bearings(spot)
  const open = (x: number, z: number) => {
    const { inside, distance } = edge(bounds.water, x, z)
    if (!inside || distance < shore || (terrain.roofAt && terrain.roofAt(x, z) < Infinity)) return false
    // Outside the place where the swell gets steep.
    const swell = sea.reach(x, z)
    if (swell > MILD || terrain.heightAt(x, z) > sea.level - under - 2.5 * swell) return false
    // Where a wave peels is for those who ride it.
    if (!way) return true
    const cx = (spot.from[0] + spot.to[0]) / 2, cz = (spot.from[1] + spot.to[1]) / 2
    return hypot(x - cx, z - cz) > hypot(spot.to[0] - spot.from[0], spot.to[1] - spot.from[1]) / 2 + 45
  }
  const clear = (a: Spot, b: Spot) => {
    const n = Math.ceil(hypot(b.x - a.x, b.z - a.z) / 4)
    for (let i = 0; i <= n; i++) if (!open(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false
    return true
  }
  const out = atan2(entry.facing[0] - entry.x, entry.facing[1] - entry.z)
  let best: Trip | undefined
  let most = 0
  for (let far = 60; far <= 260; far += 25) {
    for (const turn of [0, 0.35, -0.35, 0.7, -0.7]) {
      const middle = { x: entry.x + sin(out + turn) * far, z: entry.z + cos(out + turn) * far }
      if (!open(middle.x, middle.z)) continue
      const corners: Spot[] = []
      for (let k = 0; k < CORNERS; k++) {
        const a = (k / CORNERS) * 2 * PI
        let r = 0
        while (r < MOST && open(middle.x + sin(a) * (r + 5), middle.z + cos(a) * (r + 5))) r += 5
        corners.push({ x: middle.x + sin(a) * max(0, r - 6), z: middle.z + cos(a) * max(0, r - 6) })
      }
      const reach = (c: Spot) => hypot(c.x - middle.x, c.z - middle.z)
      if (corners.some((c) => reach(c) < least) || corners.some((c, k) => !clear(c, corners[(k + 1) % CORNERS]!))) continue
      // Roomy, and near enough to be seen from the beach.
      const worth = corners.reduce((n, c) => n + reach(c), 0) / CORNERS - far * 0.12
      if (worth <= most) continue
      most = worth
      best = { middle, corners }
    }
  }
  return best
}

/** People out on kayaks and boards. They go round and round, keep clear of swimmers, and come in when it is time. */
export class Paddlers {
  private readonly people: Person[] = []
  private readonly chance: Chance
  private readonly middle: Spot
  private readonly corners: readonly Spot[]
  /** The corner nearest to the beach. */
  private readonly home: number
  private wetSince: number | undefined
  private readonly push = { x: 0, z: 0 }

  constructor(private readonly crowd: Crowd, private readonly env: Environment, { middle, corners }: Trip, seed: number) {
    this.chance = new Chance(seed ^ 0x19e5)
    this.middle = middle
    this.corners = corners
    const { entry } = crowd
    const far = (s: Spot) => hypot(s.x - entry.x, s.z - entry.z)
    this.home = corners.reduce((best, c, k) => (far(c) < far(corners[best]!) ? k : best), 0)
  }

  join(p: Person): void {
    const n = this.people.push(p) - 1
    const { chance } = this
    const kind = n === 1 ? 'paddleboard' : 'kayak'
    const next = Math.floor((n * CORNERS) / 3 + chance.next() * 2) % CORNERS
    const way = chance.next() < 0.5 ? 1 : -1
    p.outing = {
      // Between the banks of a river there is no room to meet head on.
      craft: createCraft(kind, 0, 0, 0, n + 1), next, way: this.env.sea.river ? 1 : way, wide: chance.between(0.66, 0.94),
      rests: 0, tires: chance.between(30, 120), afraid: false,
    }
    p.doing = 'surf'
    p.away = true
    p.outing.craft.stored = true
    Object.assign(p.body.position, this.at(p.outing))
  }

  private at({ next, wide }: Outing): Spot {
    const c = this.corners[next]!
    return { x: this.middle.x + (c.x - this.middle.x) * wide, z: this.middle.z + (c.z - this.middle.z) * wide }
  }

  /** Puts someone on the water, already under way. */
  private place(p: Person, trip: Outing, world: World, at: Spot): void {
    const { body } = p
    const { craft } = trip
    trip.next = (trip.next + trip.way + CORNERS) % CORNERS
    const to = this.at(trip)
    Object.assign(craft, createCraft(craft.kind, at.x, at.z, atan2(at.x - to.x, at.z - to.z), craft.look), { stored: false })
    Object.assign(body.position, { x: at.x, y: this.env.sea.level, z: at.z })
    p.away = false
    this.board(p, trip, world, true)
  }

  private board(p: Person, { craft }: Outing, world: World, seated: boolean): void {
    takeCraft(world, p.body, world.crafts!.indexOf(craft), this.env, { demand: 1, skill: 0.8, seated })
  }

  /** Their craft come after the player's own, which are laid out anew at every arrival. */
  private moor(world: World, { craft }: Outing, body: Swimmer): boolean {
    const { crafts } = world
    if (!crafts || crafts.length < CRAFTS.length) return false
    let i = crafts.indexOf(craft)
    if (i < 0) i = crafts.push(craft) - 1
    if (body.crew) {
      body.crew.craft = i
      craft.rider = body.id
    }
    return true
  }

  private closed(p: Person, hour: number): boolean {
    const soaked = this.wetSince !== undefined && this.crowd.now - this.wetSince > 30 * (1 + p.seed)
    return soaked || hour >= 17.6 + 0.5 * p.seed || hour < 7 + p.seed
  }

  private watched(at: Spot, guests: readonly Swimmer[]): boolean {
    return guests.some(({ position }) => hypot(position.x - at.x, position.z - at.z) < OUT_OF_SIGHT)
  }

  /** Before anyone decides anything. `jumped` is set when the clock was turned. */
  begin(world: World, guests: readonly Swimmer[], jumped: boolean): void {
    if (this.crowd.rain > DOWNPOUR) this.wetSince ??= world.time
    else this.wetSince = undefined
    for (const p of this.people) {
      const trip = p.outing!
      if (!this.moor(world, trip, p.body)) {
        p.away = true
        continue
      }
      if (!jumped) continue
      const closed = this.closed(p, world.day.hour)
      // Someone right beside a player stays, and goes home in their own time.
      if (closed && !p.away && !guests.some((g) => hypot(g.position.x - trip.craft.x, g.position.z - trip.craft.z) < 40)) this.leave(p, trip)
      else if (!closed && p.away) {
        const at = this.at(trip)
        if (!guests.some((g) => hypot(g.position.x - at.x, g.position.z - at.z) < 30)) this.place(p, trip, world, at)
      }
    }
  }

  private leave(p: Person, { craft }: Outing): void {
    p.away = true
    p.body.crew = undefined
    craft.rider = undefined
    craft.stored = true
  }

  think(p: Person, world: World, guests: readonly Swimmer[], turn: number): void {
    const { crowd, chance } = this
    const trip = p.outing!
    const { body, intent } = p
    const { time } = world
    if ((world.tick + turn) % THINK !== 0 || (world.crafts?.length ?? 0) < CRAFTS.length) return
    if (p.alert !== undefined && time > p.alert) {
      p.alert = undefined
      trip.afraid = crowd.alarm.phase === 'alarm'
    }
    if (trip.afraid && crowd.alarm.phase === 'calm') trip.afraid = false
    const closed = this.closed(p, world.day.hour)
    if (p.away) {
      if (!closed && !trip.afraid && world.tick % 60 === turn) {
        const far = this.corners.findIndex((_, k) => !this.watched(this.at({ ...trip, next: k }), guests))
        if (far >= 0) {
          trip.next = far
          this.place(p, trip, world, this.at(trip))
        }
      }
      return
    }
    const { craft } = trip
    if (closed && !this.watched(craft, guests)) return this.leave(p, trip)

    Object.assign(intent, { forward: 0, strafe: 0, vertical: 0, fast: false, activity: craft.kind, board: false, pitch: 0 })
    if (!body.crew) {
      // Fell in, and swims back to it.
      intent.activity = 'swim'
      intent.yaw = atan2(body.position.x - craft.x, body.position.z - craft.z)
      intent.forward = 1
      if (within(world, body, 1.4) === world.crafts!.indexOf(craft)) this.board(p, trip, world, false)
      return
    }
    if (body.crew.phase !== 'ride') return

    if (trip.afraid) trip.next = this.home
    else if (closed && guests.length) {
      const [{ position: g }] = guests as [Swimmer]
      const far = (c: Spot) => hypot(c.x - g.x, c.z - g.z)
      trip.next = this.corners.reduce((best, c, k) => (far(c) > far(this.corners[best]!) + 5 ? k : best), trip.next)
    }
    const to = this.at(trip)
    const away = hypot(to.x - craft.x, to.z - craft.z)
    if (trip.afraid && away < 14) return this.look(p, guests, crowd.alarm.threat)
    if (away < 12) trip.next = (trip.next + trip.way + CORNERS) % CORNERS
    if (time > trip.tires) {
      trip.rests = time + chance.between(9, 26)
      trip.tires = trip.rests + chance.between(50, 150)
    }
    const close = this.keepClear(craft, world)
    const rests = time < trip.rests && !trip.afraid && !closed
    this.look(p, guests)
    if (rests && !close) return
    const dx = (to.x - craft.x) / max(1, away) + this.push.x
    const dz = (to.z - craft.z) / max(1, away) + this.push.z
    const off = wrap(atan2(-dx, -dz) - craft.yaw)
    intent.forward = abs(off) > 1.9 ? 0 : 1
    intent.strafe = abs(off) < 0.12 ? 0 : -sign(off) * min(1, abs(off) * 1.6)
    intent.fast = trip.afraid
  }

  /** Turns aside for swimmers, boats and other craft. Writes `push`, and tells whether anything is close. */
  private keepClear(craft: Craft, world: World): boolean {
    const { push } = this
    push.x = push.z = 0
    let close = false
    const from = (x: number, z: number, room: number) => {
      const dx = craft.x - x, dz = craft.z - z
      const gap = hypot(dx, dz)
      if (gap > room || gap < 0.01) return
      const hard = (2.6 * (1 - gap / room)) / gap
      push.x += dx * hard
      push.z += dz * hard
      close ||= gap < room * 0.55
    }
    for (const id in world.swimmers) {
      const s = world.swimmers[id]!
      if (id !== craft.rider && !s.crew && s.mode !== 'walk' && s.position.y > this.env.sea.level - 2.5) from(s.position.x, s.position.z, 14)
    }
    for (const c of world.crafts!) if (c !== craft && !c.stored && !c.ashore) from(c.x, c.z, 13)
    for (const b of world.boats ?? []) from(b.x, b.z, 30)
    // Never so far aside that they run aground.
    const { terrain, sea } = this.env
    const ahead = { x: craft.x - 5 * sin(craft.yaw), z: craft.z - 5 * cos(craft.yaw) }
    if (max(terrain.heightAt(craft.x, craft.z), terrain.heightAt(ahead.x, ahead.z)) > sea.level - 1.6) {
      const dx = this.middle.x - craft.x, dz = this.middle.z - craft.z
      const far = max(1, hypot(dx, dz))
      Object.assign(push, { x: (3 * dx) / far, z: (3 * dz) / far })
    }
    return close
  }

  /** At a player who passes, at whatever the alarm is about, or around. */
  private look(p: Person, guests: readonly Swimmer[], threat?: Spot): void {
    const { x, z } = p.body.position
    const guest = guests.find((g) => hypot(g.position.x - x, g.position.z - z) < 16)
    const beat = Math.floor(this.crowd.now / 3.7 + p.seed * 9) % 4
    if (threat) p.gaze = { x: threat.x, y: 0, z: threat.z }
    else if (guest && beat < 3) p.gaze = { x: guest.position.x, y: guest.position.y + (guest.crew ? 0.8 : 0.2), z: guest.position.z }
    else if (beat === 3) {
      const a = p.body.yaw + 0.9 * sin(this.crowd.now * 0.21 + p.seed * 6)
      p.gaze = { x: x - 40 * sin(a), y: 0, z: z - 40 * cos(a) }
    } else p.gaze = undefined
  }
}
