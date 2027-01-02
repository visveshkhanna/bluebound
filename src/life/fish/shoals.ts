import { Chance } from '../../people/chance'
import { TICK, type Terrain, type Vec3 } from '../../sim/types'
import type { Candidate } from '../notice'
import type { Sea } from '../../sim/waves'
import { KINDS, type FishInfo, type Kind, type KindId, type Resident } from './species'

/** The bottom as fish meet it, with everything solid that stands on it. */
export interface Bed {
  topAt(x: number, z: number): number
  /** 0 on clean sand, 1 on broken reef. */
  reefAt(x: number, z: number): number
}

/** Someone the fish are kept alive around. */
export interface Watcher {
  x: number
  z: number
}

/** Something that fish flee from, and how close it may come. */
export interface Threat {
  x: number
  y: number
  z: number
  r: number
}

/** Somebody in the water. x, y and z are the middle of the body, which reaches `half` metres either way along ux, uy, uz. */
export interface Visitor {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  ux: number
  uy: number
  uz: number
  half: number
  /** 0 for somebody still or slow, 1 for a sprint or a splash. */
  stir: number
}

/** Places in a row of `now` and `before`. Angles are in radians, as for a swimmer. */
export const X = 0, Y = 1, Z = 2, YAW = 3, PITCH = 4, ROLL = 5, BEND = 6
/** Phase and strength of the swimming wave and of the side fins, and how far the fins are raised. */
export const TAIL = 7, BEAT = 8, SIDE = 9, FLAP = 10, FINS = 11
export const ROW = 12

/** The body turns about this point, as a share of its length from the snout. */
export const PIVOT = 0.42
export const ROOM = 2400

const CELL = 8
/** Ticks between the thoughts of one fish. */
const THINK = 6
/** Cells settled in one tick after a leap. */
const AT_ONCE = 4
const PAUSE = THINK * TICK
/** Metres around its nest within which a fish puts up with nobody. */
const GUARDED = 2.6
const REACH = 1.2
/** Farthest that anybody matters to a fish, in metres. */
const HEED = 9
/** Stir above which people frighten fish. */
const ROUGH = 0.34
const FOLLOW = 0, GO = 1, BITE = 2, LOOK = 3, REST = 4

const { abs, atan2, cos, exp, floor, hypot, max, min, PI, sin, sqrt } = Math
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const turnTo = (from: number, to: number) => {
  const d = (to - from) % (2 * PI)
  return d > PI ? d - 2 * PI : d < -PI ? d + 2 * PI : d
}
/** Share of the gap closed in one tick at a given rate a second. */
const ease = (rate: number) => 1 - exp(-rate * TICK)

interface Group {
  kind: Kind
  home: Resident
  members: number[]
  cell: Cell
  chance: Chance
  homeX: number
  homeZ: number
  x: number
  y: number
  z: number
  yaw: number
  speed: number
  /** Height over the ground that this journey keeps. */
  high: number
  moving: boolean
  left: number
  goalX: number
  goalZ: number
  /** Metres over which it spreads. */
  wide: number
  passingDepth?: number
}

interface Cell {
  i: number
  j: number
  groups: number
}

/** Water too shallow for a fish of this size to choose. */
const needs = (kind: Kind, length: number) => max(0.42, kind.deep * length * 2 + 0.28)

/** Water that a fish needs over a rock to cross it. */
const covers = (kind: Kind, length: number) => kind.deep * length * 2 + 0.17

/** How well a place suits a kind of fish, 0 to 1. */
export function suits({ depth, ground }: Resident, down: number, reef: number): number {
  const level = smooth(depth[0] * 0.75, depth[0] * 1.25, down) * (1 - smooth(depth[1] * 0.85, depth[1] * 1.9, down))
  if (ground === 'reef' || ground === 'ice') return level * smooth(0.05, 0.4, reef)
  if (ground === 'sand') return level * (1 - smooth(0.25, 0.7, reef))
  if (ground === 'edge') return level * (0.25 + 3 * reef * (1 - reef))
  return level * (0.35 + 0.65 * reef)
}

/**
 * Every fish near the watchers. It is plain numbers moved in fixed ticks: the same seed, site and
 * watchers always give the same fish. Nothing here knows how they are drawn.
 */
export class Shoals {
  calm = false
  /** One row for each fish, used or not, after the latest tick and before it. */
  readonly now = new Float64Array(ROOM * ROW)
  readonly before = new Float64Array(ROOM * ROW)
  readonly alive = new Uint8Array(ROOM)
  /** Who has found their feet since the water began to fill. */
  private readonly met = new Uint8Array(ROOM)
  readonly length = new Float32Array(ROOM)
  /** Which resident of the site, and which of its looks. */
  readonly who = new Uint8Array(ROOM)
  readonly look = new Uint8Array(ROOM)
  /** A lasting random number for each fish, 0 to 1. */
  readonly quirk = new Float32Array(ROOM)
  /** Rows at and past this one are empty. */
  top = 0

  private readonly groups = new Set<Group>()
  private readonly cells = new Map<string, Cell>()
  private readonly band: (Group | undefined)[] = new Array(ROOM)
  private readonly mode = new Uint8Array(ROOM)
  private readonly speed = new Float32Array(ROOM)
  private readonly turning = new Float32Array(ROOM)
  private readonly rise = new Float32Array(ROOM)
  private readonly push = new Float32Array(ROOM)
  private readonly beat = new Float32Array(ROOM)
  private readonly wait = new Float32Array(ROOM)
  private readonly bites = new Float32Array(ROOM)
  private readonly slot = new Float32Array(ROOM * 3)
  private readonly goal = new Float32Array(ROOM * 2)
  private readonly wantYaw = new Float64Array(ROOM)
  private readonly wantSpeed = new Float32Array(ROOM)
  private readonly wantY = new Float32Array(ROOM)
  private readonly wantPitch = new Float32Array(ROOM)
  private readonly lid = new Float32Array(ROOM)
  /** Speed of the water around each fish, and the nudge that keeps it off its neighbours. */
  private readonly surge = new Float32Array(ROOM * 2)
  private readonly drift = new Float32Array(ROOM * 2)
  private readonly nudge = new Float32Array(ROOM * 2)
  /** 1 as it bolts, and back to 0 over some seconds. Then the way it bolted. */
  private readonly fear = new Float32Array(ROOM)
  private readonly bolt = new Float32Array(ROOM)
  private readonly act = { speed: 0, yaw: 0, y: 0 }
  private readonly heads = new Int32Array(4096)
  private readonly next = new Int32Array(ROOM)
  private readonly flow = { x: 0, z: 0 }
  private readonly total: number
  private ticks = 0
  night = 0
  threats: readonly Threat[] = []
  /** Everybody in the water. */
  people: readonly Visitor[] = []
  private readonly close: Visitor[] = []
  private share = 1
  private radius = 22

  constructor(
    private readonly seed: number,
    private readonly info: FishInfo,
    readonly bed: Bed,
    private readonly terrain: Pick<Terrain, 'heightAt'>,
    private readonly sea: Pick<Sea, 'height' | 'flow' | 'level'>,
    /** Underside of whatever covers the water, or Infinity. */
    private readonly roofAt: (x: number, z: number) => number = () => Infinity,
  ) {
    this.total = info.species.reduce((sum, s) => sum + s.count, 0)
  }

  /** Metres of still water over the ground, and over whatever stands on it. */
  private depthAt(x: number, z: number): number {
    return this.sea.level - this.terrain.heightAt(x, z)
  }
  private over(x: number, z: number): number {
    return this.sea.level - this.bed.topAt(x, z)
  }

  /** What part of the surveyed number of fish to keep, and out to how many metres. */
  setRoom(share: number, radius: number): void {
    this.share = share
    this.radius = radius
  }

  /** Starts afresh around the watchers. With `gently`, the water fills over the next ticks, from close by outwards, so that no frame waits for it. */
  enter(time: number, watchers: readonly Watcher[], gently = false): void {
    this.alive.fill(0)
    this.met.fill(0)
    this.band.fill(undefined)
    this.groups.clear()
    this.cells.clear()
    this.close.length = 0
    this.top = this.ticks = 0
    this.filling = gently
    if (gently) this.fill(time, watchers)
    else this.populate(watchers, true)
    this.sort()
    for (let i = 0; i < this.top; i++) if (this.alive[i]) this.think(i, time)
    this.remember()
  }

  /** Call just before each tick. */
  remember(): void {
    this.before.set(this.now.subarray(0, this.top * ROW))
  }

  tick(time: number, watchers: readonly Watcher[]): void {
    const turn = this.ticks++ % THINK
    if (this.filling) this.fill(time, watchers)
    else if (this.ticks % 20 === 0) this.populate(watchers, false)
    if (turn === 0) {
      this.sort()
      this.close.length = 0
      for (const p of this.people) if (this.near(p.x, p.z, watchers) < this.radius + 5) this.close.push(p)
    }
    for (const g of this.groups) this.lead(g)
    for (let i = 0; i < this.top; i++) {
      if (!this.alive[i]) continue
      if (i % THINK === turn) this.think(i, time)
      this.move(i)
    }
  }

  /** How many of each kind are alive. */
  census(): Partial<Record<KindId, number>> {
    const found: Partial<Record<KindId, number>> = {}
    for (let i = 0; i < this.top; i++) {
      if (!this.alive[i]) continue
      const { id } = this.info.species[this.who[i]!]!
      found[id] = (found[id] ?? 0) + 1
    }
    return found
  }

  /** Every fish no more than `far` metres from a point. */
  *around(x: number, y: number, z: number, far: number): Iterable<Candidate> {
    const { now } = this
    for (let i = 0; i < this.top; i++) {
      if (!this.alive[i]) continue
      const at = i * ROW
      const fish = { x: now[at + X]!, y: now[at + Y]!, z: now[at + Z]! }
      if (hypot(fish.x - x, fish.y - y, fish.z - z) < far) yield { ...fish, id: this.info.species[this.who[i]!]!.id, size: this.length[i]! }
    }
  }

  private near(x: number, z: number, watchers: readonly Watcher[]): number {
    let best = Infinity
    for (const w of watchers) best = min(best, hypot(w.x - x, w.z - z))
    return best
  }

  private filling = false
  /** Settles the next few empty cells, the nearest first. */
  private fill(time: number, watchers: readonly Watcher[]): void {
    const empty: { i: number; j: number; away: number }[] = []
    const span = Math.ceil((this.radius + 6) / CELL)
    for (const w of watchers) {
      const ci = floor(w.x / CELL), cj = floor(w.z / CELL)
      for (let i = ci - span; i <= ci + span; i++)
        for (let j = cj - span; j <= cj + span; j++) {
          const away = hypot((i + 0.5) * CELL - w.x, (j + 0.5) * CELL - w.z)
          if (away <= this.radius + 6 && !this.cells.has(`${i},${j}`)) empty.push({ i, j, away })
        }
    }
    empty.sort((a, b) => a.away - b.away)
    for (const { i, j } of empty.slice(0, AT_ONCE)) this.settle(i, j)
    // Newcomers have to be on the lists by which neighbours are found before anybody looks for one.
    this.sort()
    for (let n = 0; n < this.top; n++) if (this.alive[n] && !this.met[n]) (this.met[n] = 1, this.think(n, time))
    this.filling = empty.length > AT_ONCE
  }

  private populate(watchers: readonly Watcher[], all: boolean): void {
    for (const g of this.groups) if (this.near(g.x, g.z, watchers) > this.radius + 10 + g.wide) this.release(g)
    this.ebb(watchers)
    for (const [key, cell] of this.cells) {
      if (!cell.groups && this.near((cell.i + 0.5) * CELL, (cell.j + 0.5) * CELL, watchers) > this.radius + 12) this.cells.delete(key)
    }
    const at = this.target
    if (at && this.near(at.x, at.z, watchers) < this.radius + 5) {
      const i = floor(at.x / CELL), j = floor(at.z / CELL)
      if (!this.cells.has(i + ',' + j)) this.settle(i, j)
    }
    const span = Math.ceil((this.radius + 6) / CELL)
    for (const w of watchers) {
      const ci = floor(w.x / CELL)
      const cj = floor(w.z / CELL)
      for (let i = ci - span; i <= ci + span; i++) {
        for (let j = cj - span; j <= cj + span; j++) {
          const away = hypot((i + 0.5) * CELL - w.x, (j + 0.5) * CELL - w.z)
          if (away > this.radius + 6 || this.cells.has(`${i},${j}`)) continue
          this.settle(i, j)
          // A few at a time, so that no tick is slow.
          if (!all) return
        }
      }
    }
  }

  private readonly spot: Vec3 = { x: 0, y: 0, z: 0 }
  carry(by: (p: Vec3) => void): void {
    const { now, before, spot } = this
    for (const rows of [now, before]) {
      for (let i = 0; i < this.top; i++) {
        if (!this.alive[i]) continue
        spot.x = rows[i * ROW + X]!
        spot.y = rows[i * ROW + Y]!
        spot.z = rows[i * ROW + Z]!
        by(spot)
        rows[i * ROW + Y] = spot.y
      }
    }
  }

  /** Level at which the empty cells were last looked through. */
  private stood = 0

  /** Nothing is left lying where the water has gone, and what the tide covers again is settled again. */
  private ebb(watchers: readonly Watcher[]): void {
    for (let i = 0; i < this.top; i++) {
      if (!this.alive[i]) continue
      const g = this.band[i]!
      if (this.over(this.now[i * ROW + X]!, this.now[i * ROW + Z]!) > 2 * g.kind.deep * this.length[i]!) continue
      this.alive[i] = 0
      this.band[i] = undefined
      g.members.splice(g.members.indexOf(i), 1)
      if (!g.members.length) this.release(g)
    }
    if (abs(this.sea.level - this.stood) < 0.25) return
    this.stood = this.sea.level
    for (const [key, cell] of this.cells) if (!cell.groups && this.near((cell.i + 0.5) * CELL, (cell.j + 0.5) * CELL, watchers) > 9) this.cells.delete(key)
  }

  private iced(x: number, z: number) {
    return Number(this.roofAt(x, z) < Infinity)
  }

  private groundFor(home: Resident, x: number, z: number) {
    return home.ground === 'ice' ? this.iced(x, z) : this.reefAt(x, z)
  }

  private reefAt(x: number, z: number) {
    let reef = this.bed.reefAt(x, z)
    if (!this.info.reefs) return reef
    for (const patch of this.info.reefs) {
      const dx = (x - patch.x) / patch.across, dz = (z - patch.z) / patch.along
      const d = dx * dx + dz * dz
      if (d < 1) reef = max(reef, smooth(1, 0.5, d) * (0.58 + 0.23 * sin(x * 0.17) * cos(z * 0.24)))
    }
    return reef
  }

  private target?: Watcher & { id: string }

  /** Read the same seeded homes that will fill a cell, without creating fish. */
  follow(id: string, from: Watcher, regions: readonly Watcher[], reachable: (x: number, z: number) => boolean): Watcher | undefined {
    this.target = undefined
    const home = this.info.species.find(h => h.id === id)
    if (!home) return
    const distance = (p: Watcher) => hypot(p.x - from.x, p.z - from.z)
    const here = this.nearest(id, from, true)
    if (here) {
      this.target = { id, x: here.homeX, z: here.homeZ }
      return this.target
    }
    if (home.station) {
      this.target = { id, x: home.station[0], z: home.station[1] }
      return this.target
    }
    const tried = new Set<string>()
    for (const area of [from, ...[...regions].sort((a, b) => distance(a) - distance(b))]) {
      const cx = floor(area.x / CELL), cz = floor(area.z / CELL)
      for (let r = 0; r <= 8; r++) {
        for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
          if (max(abs(i - cx), abs(j - cz)) !== r) continue
          const key = i + ',' + j
          if (this.cells.has(key) || tried.has(key)) continue
          tried.add(key)
          this.homes(i, j, (h, _, x, z) => {
            if (h !== home || this.depthAt(x, z) < 1.45 || !reachable(x, z) || this.over(x, z) < covers(KINDS[h.id], h.length)) return
            this.target = { id, x, z }
          })
          if (this.target) return this.target
        }
      }
    }
  }

  stopFollowing() { this.target = undefined }

  nearest(id: string, from: Watcher, deep = false) {
    let closest: (Watcher & { homeX: number; homeZ: number }) | undefined, gap = Infinity
    for (const g of this.groups) {
      if (g.home.id !== id || (deep && this.depthAt(g.homeX, g.homeZ) < 1.45)) continue
      if (this.target?.id === id && (this.target.x !== g.homeX || this.target.z !== g.homeZ)) continue
      for (const i of g.members) {
        const x = this.now[i * ROW + X]!, z = this.now[i * ROW + Z]!
        const d = hypot(x - from.x, z - from.z)
        if (d < gap) { closest = { x, z, homeX: g.homeX, homeZ: g.homeZ }; gap = d }
      }
    }
    return closest
  }

  private settle(i: number, j: number): void {
    const cell: Cell = { i, j, groups: 0 }
    this.cells.set(`${i},${j}`, cell)
    this.homes(i, j, (home, who, x, z, chance) => this.found(home, who, cell, x, z, chance))
  }

  private homes(i: number, j: number, visit: (home: Resident, who: number, x: number, z: number, chance: Chance) => void) {
    const chance = new Chance(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(this.seed, 83492791))
    const spots = Array.from({ length: 12 }, () => {
      const x = (i + chance.next()) * CELL
      const z = (j + chance.next()) * CELL
      return { x, z, down: -this.terrain.heightAt(x, z), reef: this.reefAt(x, z) }
    })
    if (spots.every((s) => s.down < 0.35)) return
    this.info.species.forEach((home, who) => {
      if (home.station) {
        const [x, z] = home.station
        if (floor(x / CELL) === i && floor(z / CELL) === j) visit(home, who, x, z, chance)
        return
      }
      const fit = spots.map((s) => suits(home, s.down, home.ground === 'ice' ? this.iced(s.x, s.z) : s.reef))
      const sum = fit.reduce((a, b) => a + b, 0)
      const [few, many] = home.group
      const fish = ((this.info.density * home.count) / this.total) * CELL * CELL * (sum / spots.length)
      const groups = floor(fish / ((few + many) / 2) + chance.next())
      for (let n = 0; n < groups && sum > 0; n++) {
        let left = chance.next() * sum
        const at = spots[max(0, fit.findIndex((f) => (left -= f) < 0))]!
        visit(home, who, at.x, at.z, new Chance((chance.next() * 2 ** 32) | 0))
      }
    })
  }

  /** A travelling group enters beyond the fade and swims across the watcher’s course. */
  stream(id: KindId, from: Watcher & { y: number }, yaw: number, speed: number, chance: Chance) {
    const who = this.info.species.findIndex(h => h.id === id)
    const home = this.info.species[who]
    if (!home) return false
    for (const g of this.groups) if (g.passingDepth || (home.station && g.home === home)) return false
    const ahead = this.radius + 5
    const across = (chance.next() < 0.5 ? -1 : 1) * min(10, ahead * 1.6 / speed)
    const x = from.x - sin(yaw) * ahead + cos(yaw) * across
    const z = from.z - cos(yaw) * ahead - sin(yaw) * across
    const depth = max(1.4, this.sea.level - from.y + chance.between(0.3, 1.9))
    if (this.depthAt(x, z) < depth + 1.5) return false
    const size = home.station ? 1 : min(15, max(5, home.group[1]))
    const band = this.found({ ...home, group: [size, size], essential: true }, who,
      { i: floor(x / CELL), j: floor(z / CELL), groups: 0 }, x, z, new Chance(chance.state))
    if (!band) return false
    band.passingDepth = depth
    band.moving = true
    band.speed = band.kind.travel * 1.7
    const angle = yaw + Math.sign(across) * 2.16
    band.yaw = angle
    band.goalX = x - sin(angle) * 75
    band.goalZ = z - cos(angle) * 75
    band.left = 120
    for (const i of band.members) {
      const o = i * ROW
      this.mode[i] = FOLLOW
      this.speed[i] = band.speed
      this.now[o + YAW] = this.wantYaw[i] = angle
      this.now[o + Y] = this.wantY[i] = max(this.bed.topAt(this.now[o + X]!, this.now[o + Z]!) + 0.4, this.sea.level - depth)
      this.before.set(this.now.subarray(o, o + ROW), o)
    }
    return true
  }

  private found(home: Resident, who: number, cell: Cell, x: number, z: number, chance: Chance) {
    if (this.calm && home.id === 'barracuda') return
    const kind: Kind = KINDS[home.id]
    if (this.over(x, z) < covers(kind, home.length)) return
    const size = floor(chance.between(home.group[0], home.group[1] + 1))
    const g: Group = {
      kind, home, members: [], cell, chance, homeX: x, homeZ: z, x, z, y: this.bed.topAt(x, z) + kind.low + 0.1,
      yaw: chance.between(-PI, PI), speed: 0, high: chance.between(...kind.high), moving: !home.station && chance.next() < 0.35, left: 0, goalX: x, goalZ: z,
      wide: max(kind.habit === 'graze' ? 0.34 : 0.5, kind.spacing * home.length * 0.9) * sqrt(size),
    }
    const looks = Object.keys(kind.looks)
    for (let n = 0; n < size; n++) {
      const rank = chance.next()
      const look = looks.indexOf(chance.weigh(kind.looks))
      const wide = chance.next() + chance.next() + chance.next() - 1.5
      const turn = chance.between(0, 2 * PI)
      const out = sqrt(chance.next())
      const quirk = chance.next()
      const lift = chance.between(-1, 1)
      if (!home.station && !home.essential && rank >= this.share &&
          !(n === 0 && this.target?.id === home.id && this.target.x === x && this.target.z === z)) continue
      const i = this.alive.indexOf(0)
      if (i < 0) break
      this.top = max(this.top, i + 1)
      this.alive[i] = 1
      this.band[i] = g
      g.members.push(i)
      this.who[i] = who
      this.look[i] = look
      this.quirk[i] = quirk
      this.length[i] = home.length * (1 + kind.spread * wide * 1.6)
      this.slot.set([cos(turn) * out, lift, sin(turn) * out], i * 3)
      for (const a of [this.speed, this.turning, this.rise, this.push, this.beat, this.wait, this.bites, this.fear, this.wantYaw]) a[i] = 0
      for (const a of [this.surge, this.drift, this.nudge]) a.fill(0, i * 2, i * 2 + 2)
      const X0 = x + cos(turn) * out * g.wide
      const Z0 = z + sin(turn) * out * g.wide
      const fits = this.depthAt(X0, Z0) > needs(kind, this.length[i]!) && this.over(X0, Z0) > covers(kind, this.length[i]!)
      const o = i * ROW
      this.now.fill(0, o, o + ROW)
      this.now[o + X] = fits ? X0 : x
      this.now[o + Z] = fits ? Z0 : z
      this.now[o + YAW] = g.yaw + (g.moving ? 0 : lift * 2.5)
      const body = kind.deep * this.length[i]! + 0.01
      const floor = this.bed.topAt(this.now[o + X]!, this.now[o + Z]!) + body
      this.now[o + Y] = max(floor, min(floor + (g.moving ? g.high : kind.low), this.sea.level - body - 0.25))
      if (kind.hangs !== undefined) this.now[o + Y] = max(floor, min(this.sea.level, this.roofAt(this.now[o + X]!, this.now[o + Z]!)) - body - 0.1 - kind.hangs)
      this.now[o + TAIL] = this.now[o + SIDE] = quirk * 20
      this.before.set(this.now.subarray(o, o + ROW), o)
      this.mode[i] = g.moving || kind.habit === 'hover' ? FOLLOW : GO
      this.browse(i, g)
    }
    if (!g.members.length) return
    cell.groups++
    this.groups.add(g)
    if (g.moving) this.depart(g)
    else g.left = chance.between(home.station ? kind.stay[0] : 0, kind.stay[1])
    return g
  }

  private release(g: Group): void {
    for (const i of g.members) {
      this.alive[i] = 0
      this.band[i] = undefined
    }
    while (this.top && !this.alive[this.top - 1]) this.top--
    g.cell.groups--
    this.groups.delete(g)
  }

  private depart(g: Group): void {
    const { chance, home, kind } = g
    let best = -1
    for (let n = 0; n < 7; n++) {
      const a = chance.between(0, 2 * PI)
      const r = home.range * sqrt(chance.next())
      const x = g.homeX + cos(a) * r
      const z = g.homeZ + sin(a) * r
      if (this.depthAt(x, z) < needs(kind, home.length) && n < 6) continue
      const score = suits(home, -this.terrain.heightAt(x, z), this.groundFor(home, x, z)) * (0.4 + chance.next()) * min(1, hypot(x - g.x, z - g.z) / (home.range * 0.5))
      if (score <= best) continue
      best = score
      g.goalX = x
      g.goalZ = z
    }
    if (kind.territorial && hypot(g.x - g.homeX, g.z - g.homeZ) > home.range * 0.48) {
      g.goalX = g.homeX
      g.goalZ = g.homeZ
    }
    g.moving = true
    g.high = chance.between(...kind.high)
    g.left = (hypot(g.goalX - g.x, g.goalZ - g.z) / kind.travel) * 2 + 3
  }

  private lead(g: Group): void {
    const { kind, chance } = g
    if (kind.shelter && this.night > 0.5) return
    g.left -= TICK
    if (g.moving) {
      const dx = g.goalX - g.x
      const dz = g.goalZ - g.z
      if (g.left < 0 || hypot(dx, dz) < 0.5) {
        g.moving = false
        g.left = chance.between(...kind.stay)
      }
      let want = atan2(-dx, -dz)
      const shallow = needs(kind, g.home.length) + 0.08
      // Feels ahead for water that is too thin, and bears away towards the deeper side.
      const deep = (turn: number, far: number) => this.depthAt(g.x - sin(g.yaw + turn) * far, g.z - cos(g.yaw + turn) * far)
      if (deep(0, 1.5) < shallow) want = g.yaw + (deep(0.9, 1.5) > deep(-0.9, 1.5) ? 1.2 : -1.2)
      g.yaw += clamp(turnTo(g.yaw, want) * 1.5, -0.9, 0.9) * TICK
      g.speed += (kind.travel * (g.passingDepth ? 1.7 : 1) - g.speed) * ease(0.9)
    } else {
      const creep = kind.habit === 'hover' ? 0 : 0.035
      g.speed += (creep - g.speed) * ease(0.8)
      if (g.left < 0) this.depart(g)
    }
    const x = g.x - sin(g.yaw) * g.speed * TICK
    const z = g.z - cos(g.yaw) * g.speed * TICK
    if (this.depthAt(x, z) > needs(kind, g.home.length) || this.terrain.heightAt(x, z) < this.terrain.heightAt(g.x, g.z)) {
      g.x = x
      g.z = z
    } else g.yaw += 1.2 * TICK
  }

  /** Lists the fish by half metre squares, to find neighbours quickly. */
  private sort(): void {
    this.heads.fill(-1)
    for (let i = this.top - 1; i >= 0; i--) {
      if (!this.alive[i]) continue
      const key = bucket(floor(this.now[i * ROW + X]! * 2), floor(this.now[i * ROW + Z]! * 2))
      this.next[i] = this.heads[key]!
      this.heads[key] = i
    }
  }

  private crowding(i: number): void {
    const { now, nudge } = this
    const o = i * ROW
    const x = now[o + X]!
    const y = now[o + Y]!
    const z = now[o + Z]!
    let px = 0
    let pz = 0
    const cx = floor(x * 2)
    const cz = floor(z * 2)
    for (let a = cx - 1; a <= cx + 1; a++) {
      for (let b = cz - 1; b <= cz + 1; b++) {
        for (let n = this.heads[bucket(a, b)]!; n >= 0; n = this.next[n]!) {
          if (n === i || !this.alive[n]) continue
          const q = n * ROW
          const dx = x - now[q + X]!
          const dy = (y - now[q + Y]!) * 1.5
          const dz = z - now[q + Z]!
          const room = (this.length[i]! + this.length[n]!) * 0.62
          const d = sqrt(dx * dx + dy * dy + dz * dz)
          if (d >= room || d < 1e-5) continue
          const w = (1 - d / room) / max(d, 0.02)
          px += dx * w
          pz += dz * w
        }
      }
    }
    const k = 0.16 / max(1, hypot(px, pz))
    nudge[i * 2] = px * k
    nudge[i * 2 + 1] = pz * k
  }

  /** Chooses the next place to feed. */
  private browse(i: number, g: Group): void {
    const { chance, kind } = g
    const o = i * ROW
    const x = this.now[o + X]!
    const z = this.now[o + Z]!
    const L = this.length[i]!
    const far = hypot(g.x - x, g.z - z)
    const astray = far > g.wide
    let best = -Infinity
    for (let n = 0; n < 4; n++) {
      const yaw = astray ? atan2(x - g.x, z - g.z) + chance.between(-0.7, 0.7) : this.now[o + YAW]! + (chance.next() + chance.next() - 1) * 2
      const d = PIVOT * L + chance.between(...kind.stride)
      const a = x - sin(yaw) * d
      const b = z - cos(yaw) * d
      const down = -this.terrain.heightAt(a, b)
      const score = suits(g.home, down, this.groundFor(g.home, a, b)) + chance.next() * 0.3 - (this.depthAt(a, b) < needs(kind, L) ? 9 : 0)
      if (score <= best) continue
      best = score
      this.goal[i * 2] = a
      this.goal[i * 2 + 1] = b
    }
    this.bites[i] = floor(chance.between(kind.bites[0], kind.bites[1] + 1))
    this.wait[i] = 2 + kind.stride[1] / kind.hop
  }

  private think(i: number, time: number): void {
    const g = this.band[i]!
    const { kind, chance } = g
    const o = i * ROW
    const { now, terrain, bed } = this
    const x = now[o + X]!
    const y = now[o + Y]!
    const z = now[o + Z]!
    const yaw = now[o + YAW]!
    const L = this.length[i]!
    const body = kind.deep * L
    const ground = terrain.heightAt(x, z)
    const quirk = this.quirk[i]!

    this.sea.flow(x, y, z, time, ground, this.flow)
    const carry = this.mode[i] === FOLLOW ? 0.8 : 0.5
    this.surge[i * 2] = clamp(this.flow.x * carry, -0.45, 0.45)
    this.surge[i * 2 + 1] = clamp(this.flow.z * carry, -0.45, 0.45)
    this.lid[i] = min(this.sea.height(x, z, time, ground), this.roofAt(x, z)) - body - 0.07 - L * 0.1
    this.crowding(i)

    if (kind.shelter && this.night > 0.34 + 0.34 * quirk) {
      this.mode[i] = REST
      this.surge[i * 2] = this.surge[i * 2 + 1] = 0
      this.wantY[i] = bed.topAt(x, z) + body + 0.011
      this.wantSpeed[i] = 0
      this.wantYaw[i] = yaw
      this.wantPitch[i] = 0
      return
    }
    if (this.mode[i] === REST) this.mode[i] = FOLLOW

    // Each fish notices in its own time that the others are leaving or settling.
    const follow = g.moving || kind.habit === 'hover'
    if (follow !== (this.mode[i] === FOLLOW)) {
      const keen = 1 / (0.5 + quirk * 2.5)
      if (chance.next() < keen * PAUSE * 2) {
        this.mode[i] = follow ? FOLLOW : GO
        if (!follow) this.browse(i, g)
      }
    }
    this.wait[i]! -= PAUSE

    let want = 0
    let wantYaw = this.wantYaw[i]!
    let high = kind.low
    let pitch = 0
    const mode = this.mode[i]!
    if (mode === FOLLOW) {
      const settled = !g.moving
      const sway = time * (0.13 + quirk * 0.12) + quirk * 50
      const across = this.slot[i * 3]! * g.wide + sin(sway) * L * 1.2
      const along = this.slot[i * 3 + 2]! * g.wide + sin(sway * 0.77 + 2) * L * (settled ? 3 : 1.5)
      const s = sin(g.yaw)
      const c = cos(g.yaw)
      const lead = g.speed * 0.9 + (settled ? 0 : L * 1.5)
      const dx = g.x + across * c - (along + lead) * s - x
      const dz = g.z - across * s - (along + lead) * c - z
      const d = hypot(dx, dz)
      const ahead = -dx * sin(yaw) - dz * cos(yaw)
      if (settled) {
        want = d > L * 0.8 ? min(kind.hop, d * 0.8) : 0
        if (d > L * 0.8) wantYaw = atan2(-dx, -dz)
        else if (chance.next() < 0.02) wantYaw += chance.between(-0.9, 0.9)
      } else {
        want = clamp(g.speed + (ahead - lead) * 0.9, kind.travel * 0.35, kind.travel * 2.3)
        wantYaw = atan2(-dx, -dz)
      }
      high = max(kind.low, g.high + this.slot[i * 3 + 1]! * min(0.35, g.wide * 0.3))
    } else {
      const dx = this.goal[i * 2]! - x
      const dz = this.goal[i * 2 + 1]! - z
      const d = hypot(dx, dz)
      const stop = PIVOT * L * cos(kind.tilt) + 0.01
      if (d > stop * 0.7) wantYaw = atan2(-dx, -dz)
      const facing = cos(turnTo(yaw, wantYaw))
      if (mode === GO) {
        want = d - stop > 0 ? min(kind.hop * (0.8 + quirk * 0.5), (d - stop) * 1.6 + 0.02) * max(0.25, facing) : -0.03
        high = kind.low + min(0.25, max(0, d - L * 2) * 0.22)
        pitch = d < L * 2 && this.bites[i]! > 0 ? -kind.tilt * smooth(L * 2, stop, d) * 0.7 : 0
        if (abs(d - stop) < 0.035 && facing > 0.8) {
          this.mode[i] = this.bites[i]! > 0 ? BITE : LOOK
          this.wait[i] = this.bites[i]! > 0 ? 0.3 : kind.perches ? chance.between(6, 30) : chance.between(0.2, 1.4)
        } else if (this.wait[i]! < 0) this.browse(i, g)
      } else if (mode === BITE) {
        want = clamp((d - stop) * 1.5, -0.05, kind.hop)
        pitch = -kind.tilt * (0.85 + quirk * 0.3)
        if (this.wait[i]! < 0) {
          this.wait[i] = chance.between(0.28, 0.75)
          if ((this.bites[i]! -= 1) < 0 || d > L * 2.5) {
            const rest = chance.next() < 0.22
            this.mode[i] = rest ? LOOK : GO
            if (rest) this.wait[i] = chance.between(0.5, 2.5)
            else this.browse(i, g)
          }
        }
      } else {
        high = kind.perches ? 0 : kind.low + 0.05 + quirk * 0.06
        pitch = kind.perches ? 0 : 0.05
        if (this.wait[i]! < 0) {
          this.mode[i] = GO
          this.browse(i, g)
        }
      }
    }

    // Looks where it is really going, which the water has a say in.
    const vx = -sin(yaw) * max(0.05, this.speed[i]!) + this.drift[i * 2]!
    const vz = -cos(yaw) * max(0.05, this.speed[i]!) + this.drift[i * 2 + 1]!
    let floor = bed.topAt(x, z)
    for (const t of [0.25, 0.55, 0.95]) floor = max(floor, bed.topAt(x + vx * t, z + vz * t) - 0.04 * t)
    const thin = this.depthAt(x + vx * REACH, z + vz * REACH)
    if (thin < needs(kind, L) && thin < this.sea.level - ground) {
      wantYaw = atan2(x - g.x, z - g.z)
      if (mode === GO) this.browse(i, g)
      want = max(want, kind.hop * 0.6)
    }
    for (const t of this.threats) {
      const near = hypot(x - t.x, y - t.y, z - t.z) / (t.r * (0.75 + 0.5 * quirk))
      if (near > 1) continue
      // Each darts off a little to its own side, which opens a hole in the shoal.
      wantYaw = atan2(t.x - x, t.z - z) + (quirk - 0.5) * 1.3
      want = max(want, kind.travel * (1.5 + 1.1 * (1 - near)) + 0.35)
      pitch = 0
      if (mode === BITE) this.mode[i] = GO
    }
    let level = g.passingDepth ? max(floor + body + kind.low, this.sea.level - g.passingDepth + 0.45 * this.slot[i * 3 + 1]!) : kind.hangs !== undefined ? this.lid[i]! - kind.hangs - 0.12 * quirk : floor + body + high
    if (this.close.length || this.fear[i]!) {
      const { act } = this
      act.speed = want
      act.yaw = wantYaw
      act.y = level
      if (this.meet(i, g, floor + body, time)) {
        want = act.speed
        wantYaw = act.yaw
        level = act.y
        pitch = 0
        if (mode === BITE) this.mode[i] = GO
      }
    }
    this.wantSpeed[i] = want
    this.wantYaw[i] = wantYaw
    this.wantPitch[i] = pitch
    this.wantY[i] = min(this.lid[i]! - 0.03, level)
  }

  /** What people make a fish do, written to `act`. Returns false if it goes on as it was. `low` is as near the ground as it can lie. */
  private meet(i: number, g: Group, low: number, time: number): boolean {
    const { kind } = g
    const { act } = this
    const o = i * ROW
    const x = this.now[o + X]!
    const y = this.now[o + Y]!
    const z = this.now[o + Z]!
    const L = this.length[i]!
    const quirk = this.quirk[i]!
    let who: Visitor | undefined
    let gap = HEED
    let bx = 0
    let by = 0
    let bz = 0
    for (const p of this.close) {
      const rx = x - p.x
      const ry = y - p.y
      const rz = z - p.z
      if (abs(rx) > HEED + 1 || abs(rz) > HEED + 1) continue
      const along = clamp(rx * p.ux + ry * p.uy + rz * p.uz, -p.half, p.half)
      const dx = rx - p.ux * along
      const dy = ry - p.uy * along
      const dz = rz - p.uz * along
      // Somebody wild counts from farther off than somebody quiet.
      const d = max(0.01, hypot(dx, dy, dz) - 0.2)
      if (d - p.stir >= gap - (who?.stir ?? 0)) continue
      who = p
      gap = d
      bx = dx
      by = dy
      bz = dz
    }
    const was = this.fear[i]!
    let fear = max(0, was - PAUSE / (1.6 + 2.6 * quirk))
    const flat = max(0.01, hypot(bx, bz))
    bx /= flat
    bz /= flat
    const away = atan2(-bx, -bz)
    const small = L < 0.2 && kind.manner !== 'guard'

    if (who) {
      const pace = hypot(who.vx, who.vz)
      // Less wary of somebody who has gone past, which lets a shoal close again behind.
      const coming = pace > 0.2 ? ((who.vx * bx + who.vz * bz) / pace) * min(1, pace) : 0
      const flight = kind.shy * (0.75 + 0.5 * quirk) * (0.26 + 0.74 * who.stir) * (1 + 0.3 * coming) + L * 0.5
      const nest = kind.manner === 'guard' && hypot(who.x - g.homeX, who.z - g.homeZ) < GUARDED + who.half
      if (gap < flight * (nest ? 0.4 : 1)) {
        if (who.stir > ROUGH) {
          if (was < 0.3 || cos(this.bolt[i]! - away) < 0) this.bolt[i] = this.escape(x, z, bx, bz, who, away, small, quirk)
          fear = max(fear, 0.55 + 0.45 * who.stir)
        } else if (kind.manner === 'graze' || kind.manner === 'shadow') {
          // Gives a quiet diver room, no more.
          act.yaw = away + (quirk - 0.5) * 1.4
          act.speed = max(act.speed, kind.hop * (1.1 + 0.8 * (1 - gap / flight)))
          this.fear[i] = fear
          return true
        }
      }
    }
    const gx = g.x - x
    const gz = g.z - z
    const lost = was > 0 && hypot(gx, gz) > max(0.5, g.wide * 0.9)
    // Keeps in mind what happened until it is back among the others.
    if (lost) fear = max(fear, 0.05)
    this.fear[i] = fear
    if (fear > 0.45) {
      act.yaw = this.bolt[i]!
      act.speed = (kind.travel * 1.9 + 0.5) * smooth(0.4, 0.62, fear)
      if (small) act.y = low + 0.012
      return true
    }
    if (small && fear > 0.22) {
      // Keeps down in the coral until its heart has slowed.
      act.y = low + 0.02
      act.speed *= 0.4
      return true
    }
    if (lost) {
      act.yaw = atan2(-gx, -gz) + (quirk - 0.5) * 0.5
      act.speed = max(act.speed, kind.travel * (1.2 + 0.5 * quirk))
      act.y = max(act.y, low + min(0.3, kind.high[0]))
      return true
    }
    return !!who && who.stir <= ROUGH * (kind.manner === 'guard' ? 3 : 1) && this.attend(i, g, low, time, who, gap, y - by, away)
  }

  /** The way out: off and to the side of somebody swimming by, and for small fish towards the nearest coral. */
  private escape(x: number, z: number, bx: number, bz: number, { vx, vz }: Visitor, away: number, small: boolean, quirk: number): number {
    const pace = hypot(vx, vz)
    let yaw = away + (quirk - 0.5) * 0.7
    if (pace > 0.4) {
      const along = (bx * vx + bz * vz) / pace
      const sx = bx - (vx / pace) * along
      const sz = bz - (vz / pace) * along
      const side = hypot(sx, sz)
      // Right in the way, either side will do.
      const turn = quirk < 0.5 ? 1 : -1
      const px = side > 0.15 ? sx / side : (turn * vz) / pace
      const pz = side > 0.15 ? sz / side : (-turn * vx) / pace
      yaw = atan2(-(bx * 0.6 + px), -(bz * 0.6 + pz)) + (quirk - 0.5) * 0.5
    }
    if (!small) return yaw
    let best = -Infinity
    let to = yaw
    for (const turn of [0, 0.7, -0.7]) {
      const a = x - sin(yaw + turn) * 1.1
      const b = z - cos(yaw + turn) * 1.1
      const score = this.reefAt(a, b) - 0.12 * abs(turn) + (this.depthAt(a, b) < 0.5 ? -9 : 0)
      if (score <= best) continue
      best = score
      to = yaw + turn
    }
    return to
  }

  /** Takes an interest in somebody quiet, `gap` metres off at the height `beside`. */
  private attend(i: number, g: Group, low: number, time: number, p: Visitor, gap: number, beside: number, away: number): boolean {
    const { kind } = g
    const { act } = this
    const o = i * ROW
    const x = this.now[o + X]!
    const z = this.now[o + Z]!
    const L = this.length[i]!
    const quirk = this.quirk[i]!
    const astray = hypot(x - g.homeX, z - g.homeZ)
    const face = away + PI
    /** Seconds into a round of lunging in and backing off again. */
    const round = (time + quirk * 40) % (3.6 + 2.4 * quirk)
    let ring: number
    let lunge = false

    if (kind.manner === 'guard') {
      if (hypot(p.x - g.homeX, p.z - g.homeZ) > GUARDED + p.half || gap > 4 || astray > GUARDED + 0.8) return false
      lunge = round < 1.15
      ring = lunge ? 0.12 + L * 0.5 : 1 + 0.3 * quirk
    } else if (kind.manner === 'shadow') {
      if (gap > 8.5 || astray > 9) return false
      ring = 3.1 + quirk
      act.y = clamp(beside, low + 0.5, low + 3)
      const off = gap - ring
      act.yaw = off < -0.5 ? away + 0.5 : face
      act.speed = off < -0.5 ? kind.travel : off > 0.5 ? min(kind.travel * 1.6, off * 0.4) : 0.012
      return true
    } else if (kind.manner === 'curious' || kind.manner === 'nip') {
      const keen = quirk > 0.2 && sin(time * 0.17 + quirk * 60) > -0.35
      if (!keen || gap > 4.2 || astray > g.home.range + 2) return false
      lunge = kind.manner === 'nip' && round < 0.7
      ring = lunge ? L * 0.45 : 0.45 + 0.75 * quirk + L
    } else return false

    act.y = clamp(beside + (quirk - 0.5) * 0.5, low + 0.04, low + 1.6)
    const off = gap - ring
    if (lunge) {
      act.yaw = face
      act.speed = off > 0.03 ? kind.travel * 1.8 + 0.45 : 0.02
    } else if (off > 0.15) {
      // Comes round by its own side, so that they do not queue up.
      act.yaw = face + (quirk - 0.5) * 1.2 * min(1, off)
      act.speed = min(kind.travel * 1.3, 0.05 + off * 0.7)
    } else {
      // Eyes on them, and oars backwards when too near.
      act.yaw = face
      act.speed = off < -0.12 ? max(off * 0.9, -0.5) : 0.01
    }
    return true
  }

  private move(i: number): void {
    const g = this.band[i]!
    const { kind } = g
    const { now, bed, speed, turning, rise } = this
    const o = i * ROW
    const L = this.length[i]!
    const quirk = this.quirk[i]!
    const mode = this.mode[i]!
    const want = this.wantSpeed[i]!

    // Tails work in bursts with a glide after each.
    this.beat[i]! -= TICK
    if (this.beat[i]! < 0) {
      const gliding = this.push[i]! > 0.5
      const brisk = want > kind.travel * 1.3
      this.push[i] = gliding && !brisk ? 0 : 1
      this.beat[i] = gliding ? g.chance.between(0.25, 0.9) : g.chance.between(0.45, 1.3)
    }
    const tail = kind.stroke === 'tail'
    const push = tail && mode === FOLLOW ? this.push[i]! : 1
    const goal = tail && mode === FOLLOW ? want * (push ? 1.22 : 0.72) : want
    speed[i]! += (goal - speed[i]!) * ease(goal > speed[i]! ? (want > kind.travel * 1.7 + 0.4 ? 8 : 3.2) : want < 0.05 ? 2.6 : 1.1)
    const v = speed[i]!
    const pace = max(0, v) / L

    const yaw = now[o + YAW]!
    const scared = this.fear[i]! > 0.45
    const most = 2.9 * (0.14 / L) ** 0.3 * (scared ? 1.6 : 0.42 + 0.58 * min(1, pace / 1.6))
    const turn = clamp(turnTo(yaw, this.wantYaw[i]!) * 2.6, -most, most)
    turning[i]! += (turn - turning[i]!) * ease(6)
    const w = turning[i]!
    now[o + YAW] = yaw + w * TICK

    const still = ease(4.5)
    this.drift[i * 2]! += (this.surge[i * 2]! + this.nudge[i * 2]! - this.drift[i * 2]!) * still
    this.drift[i * 2 + 1]! += (this.surge[i * 2 + 1]! + this.nudge[i * 2 + 1]! - this.drift[i * 2 + 1]!) * still
    const pitch = now[o + PITCH]!
    const ahead = v * cos(pitch)
    let x = now[o + X]! + (-sin(yaw) * ahead + this.drift[i * 2]!) * TICK
    let z = now[o + Z]! + (-cos(yaw) * ahead + this.drift[i * 2 + 1]!) * TICK
    const from = this.terrain.heightAt(now[o + X]!, now[o + Z]!)
    const to = this.terrain.heightAt(x, z)
    if (this.sea.level - to < needs(kind, L) * 0.85 && to > from) {
      x = now[o + X]!
      z = now[o + Z]!
    }
    // Goes round rocks that reach the surface.
    const under = bed.topAt(now[o + X]!, now[o + Z]!)
    const blocked = (a: number, b: number) => {
      const rock = bed.topAt(a, b)
      return this.sea.level - rock < covers(kind, L) && rock > under
    }
    if (blocked(x, z)) {
      if (!blocked(x, now[o + Z]!)) z = now[o + Z]!
      else {
        x = now[o + X]!
        if (blocked(x, z)) z = now[o + Z]!
      }
    }

    const nose = PIVOT * L * cos(pitch)
    const sunk = PIVOT * L * sin(pitch)
    const snout = bed.topAt(x - sin(yaw) * nose, z - cos(yaw) * nose) - sunk
    let wanted = this.wantY[i]!
    let lean = this.wantPitch[i]!
    if (mode === BITE) {
      const peck = sin(now[o + SIDE]! * 0.9 + quirk * 9)
      wanted = snout + 0.012 + 0.012 * peck
      lean += 0.07 * peck
    } else if (mode !== GO || lean === 0) lean += atan2(rise[i]! * 0.9, max(0.02, v) + L * 1.1)
    const limit = 0.1 + 0.75 * max(0, v)
    rise[i]! += (clamp((wanted - now[o + Y]!) * 2.6, -limit, limit) - rise[i]!) * ease(5)
    const tip = now[o + PITCH]! + (lean - pitch) * ease(mode === BITE || mode === GO ? 3.6 : 2.6)
    let y = now[o + Y]! + rise[i]! * TICK
    y = min(y, max(this.lid[i]! + 0.03, now[o + Y]! - 0.02))
    const back = (1 - PIVOT) * L * cos(pitch)
    const stern = bed.topAt(x + sin(yaw) * back, z + cos(yaw) * back) + (1 - PIVOT) * L * sin(pitch)
    const least = max(bed.topAt(x, z) + kind.deep * L * cos(pitch) + 0.008, min(this.lid[i]!, max(snout + 0.006, stern + 0.01)))
    if (y < least) {
      y = least
      rise[i] = max(rise[i]!, 0)
    }
    now[o + X] = x
    now[o + Y] = y
    now[o + Z] = z
    now[o + PITCH] = tip

    const settle = ease(5)
    const lower = (slot: number, value: number) => (now[o + slot]! += (value - now[o + slot]!) * settle)
    lower(ROLL, clamp(w * (0.05 + 0.07 * pace), -0.45, 0.45))
    lower(BEND, clamp(w * 0.3, -0.7, 0.7))
    const hard = clamp((goal - v) / (0.5 * L), 0, 1)
    const oars = !tail && want < kind.travel * 1.5
    const work = (push ? 0.3 + 0.24 * pace : 0.03) + hard * 0.3
    lower(BEAT, oars ? 0.1 + 0.05 * pace + hard * 0.25 : clamp(pace < 0.25 ? 0.09 + abs(w) * 0.08 : work, 0, 1.15))
    now[o + TAIL]! += 2 * PI * (oars ? 1 + 0.35 * pace : 1 + 0.92 * min(pace, 8)) * (0.92 + quirk * 0.16) * TICK
    const row = tail ? clamp(1.1 - pace * 0.55, 0.12, 1) * (push ? 1 : 0.55) : 0.95
    lower(FLAP, mode === REST ? 0.08 : oars || tail ? row : 0.15)
    now[o + SIDE]! += 2 * PI * (tail ? 1.7 : 1.9 + 0.55 * min(pace, 5)) * (0.88 + quirk * 0.24) * TICK
    lower(FINS, mode === REST ? 0.22 : clamp(0.95 - pace * 0.28 + abs(w) * 0.25 + (mode === LOOK ? 0.2 : 0), 0.2, 1))
  }
}

const bucket = (a: number, b: number) => (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & 4095
