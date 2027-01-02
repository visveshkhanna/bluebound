import { CRAFTS } from '../sim/craft'
import { AFLOAT, createSwimmer } from '../sim/step'
import { TICK, type Environment, type Intent, type Swimmer, type Vec3, type World } from '../sim/types'
import { Alarm, dangerOf, type DangerOf, type Lookout } from './alarm'
import { createBall, flying, launch, WINDUP, type Ball } from './ball'
import { Beach, DRY, type Spot } from './beach'
import { staysDry, type Member } from './cast'
import { Chance } from './chance'
import { createDuty, Lifeguard, type Duty } from './lifeguard'
import { ON_SAND, type Act, type Gesture, type Manner } from './manner'
import { launches } from '../sim/launch'
import { Tubers, tubersOf } from './tubers'
import { Paddlers, paddlersOf, roundTrip, type Outing } from './paddlers'
import { Lineup, surfersOf, type Surf } from './surfers'
import { aside, createMind, interestsOf, meet, tire, watch, wonder, type Interest, type Mind, type Situation } from './mind'

const { PI, sin, cos, hypot, abs, min, max, atan2 } = Math
const wrap = (a: number) => atan2(sin(a), cos(a))
const clamp = (v: number, lo: number, hi: number) => min(hi, max(lo, v))
/** Each person thinks again after this many ticks. */
const THINK = 6
/** The crowd looks round at the water and the sky after this many. */
const LOOK_ROUND = 30
/** Nobody comes or goes nearer to a player than this, in metres. */
const OUT_OF_SIGHT = 62
export const PLATFORM = 2.1
/** Metres that the sea rises or falls before people look at the beach anew. */
const TURNED = 0.12
/** Rain from 0 to 1 at which people look for shelter, and at which the dry ones give up. */
const SHOWER = 0.3
/** Tallest swell, in metres from rest to crest, that people who came for the beach go into. */
const MILD = 0.45

/** Something put down on the beach. */
export interface Prop extends Spot {
  kind: 'towel' | 'umbrella' | 'bag' | 'chair' | 'tower' | 'gear'
  yaw: number
  seed: number
  /** False while it is packed away. */
  out: boolean
  /** World time at which it was last put out. */
  since: number
}

/** Somewhere to sit or lie that belongs to one person. */
interface Place extends Spot {
  yaw: number
  chair: boolean
  prop: Prop
  bag: Prop | undefined
  gear: Prop | undefined
}

export type Doing =
  | 'rest' | 'chat' | 'stroll' | 'jog' | 'photo' | 'catch' | 'paddle' | 'float' | 'bob' | 'laps' | 'snorkel' | 'leave' | 'guard'
  // Answers to rain and danger, never chosen freely.
  | 'shelter' | 'flee' | 'gather' | 'help'
  // Out on a board all day.
  | 'surf'
type Choice = Exclude<Doing, 'leave' | 'guard' | 'shelter' | 'flee' | 'gather' | 'help' | 'surf'>
/** Not for people in their everyday clothes. */
const SEAGOING: ReadonlySet<Doing> = new Set<Doing>(['paddle', 'float', 'bob', 'laps', 'snorkel'])
/** Nothing else calls people away from these. */
const PRESSED: ReadonlySet<Doing> = new Set<Doing>(['flee', 'gather', 'help', 'guard'])

type Task =
  | { kind: 'go'; x: number; z: number; near: number; way?: Spot[]; dry?: boolean; gait?: 'jog' | 'run' }
  | { kind: 'settle'; x: number; z: number; yaw: number }
  // `until` is filled in once they get there.
  | { kind: 'do'; acts: readonly Act[]; x: number; z: number; yaw: number; lasts: number; until?: number; group?: Group; ball?: Ball; habits?: Habits; vigil?: boolean }
  | { kind: 'swim'; points: readonly Spot[]; act: Act; lasts: number; until?: number; next: number; pause: number; group?: Group; with?: string }
  | { kind: 'raise'; prop: Prop; until: number }
  | { kind: 'wear'; on: boolean }
  | { kind: 'pack'; out: boolean; until: number }
  | { kind: 'away'; until: number }

/** How likely someone is to take up each thing to do with their hands. */
type Habits = Partial<Record<Gesture | 'none', number>>

interface Group extends Spot {
  members: string[]
  speaker: string
  next: number
  until: number
}

interface Party extends Spot {
  members: Person[]
  /** When they have had enough of the beach. */
  until: number
  umbrella: Prop | undefined
  /** Brought for rain, and kept rolled up until then. */
  rolled: boolean
  /** What they do about a shower, and when they get round to it. */
  plan: { way: 'stay' | 'shelter' | 'leave'; at: number } | undefined
}

/** One of the other people. Plain data apart from links to the things they use. */
export interface Person extends Manner {
  readonly id: string
  readonly member: Member
  readonly body: Swimmer
  doing: Doing
  /** Gone from the beach for now. */
  away: boolean
  carrying: boolean
  /** Wearing mask, snorkel and fins. */
  geared: boolean
  /** Stands on something above the sand. */
  lifted: number
  intent: Intent
  tasks: Task[]
  readonly place: Place | undefined
  readonly party: Party
  actUntil: number
  /** What to lie down as once turned round. */
  after: Act | undefined
  busyUntil: number
  readonly mind: Mind
  /** World time at which the gesture began. */
  since: number
  /** What the hands are busy with, and until when. */
  habit: Gesture | undefined
  habitUntil: number
  /** Somewhere to step out of a walker's way. */
  dodge: { x: number; z: number; until: number } | undefined
  /** World time at which they take in an alarm, or nothing once they have. */
  alert: number | undefined
  /** A lifeguard's watch, or a rescue. */
  duty: Duty | undefined
  /** For those who came to surf. */
  surf: Surf | undefined
  /** For those out on a kayak or a board. */
  outing: Outing | undefined
  /** Took their things home. */
  packed: boolean
  veer: number
  stuck: { x: number; z: number; since: number; tries: number }
}

/** A round-ended line that nobody walks through. */
export interface Hazard {
  ax: number
  az: number
  bx: number
  bz: number
  r: number
  vx: number
  vz: number
  /** The person or thing this is, so that owners can ignore it. */
  of: unknown
}

const CAPS: Record<Choice, number> = { rest: 99, chat: 10, stroll: 5, jog: 2, photo: 2, catch: 3, paddle: 5, float: 2, bob: 3, laps: 4, snorkel: 4 }

/** The same at a pool, where nobody runs on the deck. */
const LENGTHS: typeof CAPS = { ...CAPS, jog: 0, catch: 0, stroll: 3, laps: 7, snorkel: 0 }

/** Something others can hear, or a rescue. */
export type Cue = { kind: 'whistle' | 'shout' | 'laugh' | 'hoot'; at: Vec3 } | { kind: 'rescued'; by: 'lifeguard' | 'friend' }

interface Game extends Spot {
  ball: Ball
  until: number
}

/** Everyone on the beach who is not a player. Moves them only through intents. */
export class Crowd {
  readonly people: Person[] = []
  readonly props: Prop[] = []
  private readonly berths: Hazard[] = []
  readonly beach: Beach
  readonly intents: Record<string, Intent> = {}
  readonly chance: Chance
  private readonly fixed: Hazard[] = []
  private readonly near: Hazard[] = []
  private gates: Spot[] = []
  private waist: Spot[] = []
  private readonly lanes: [Spot, Spot][] = []
  private reef: Spot[] = []
  private calm: Spot[] = []
  private groups: Group[] = []
  private guests: Swimmer[] = []
  private time = 0
  get now(): number {
    return this.time
  }
  private paths = 0
  private readonly overnight = new Set<Person>()
  private hour: number | undefined
  /** Rain from 0 to 1. The sky belongs to the view, so it is handed in. */
  rain = 0
  private raining = false
  /** How dangerous each kind of animal is, from 0 to 5. */
  dangerOf: DangerOf = dangerOf
  readonly alarm = new Alarm()
  private readonly interests: Interest[] = []
  /** What was heard in the last tick. */
  readonly cues: Cue[] = []
  readonly games: Game[] = []
  private readonly lifeguard: Lifeguard
  private readonly lineup: Lineup | undefined
  private readonly paddlers: Paddlers | undefined
  private readonly tubers: Tubers | undefined
  /** World time of the last shout, so that a crowd does not become a din. */
  private shouted = -Infinity
  private laughed = -Infinity
  private firm: Spot[] = []
  /** How much lower the dry ground lies here than sand that people sit on. */
  private readonly low: number

  constructor(
    seed: number,
    private readonly env: Environment,
    readonly entry: { id: string; name: string; x: number; z: number; facing: [number, number] },
    cast: readonly Member[],
    /** The highest the sea gets today. Nobody puts a towel below that. */
    high = env.sea.level,
  ) {
    this.chance = new Chance(seed)
    const beach = (this.beach = new Beach(env, entry))
    if (high > beach.level) beach.rise(high)
    const { lido } = env
    this.low = lido?.low ?? 0
    // Kayaks, boards and a dinghy lie here, with the sand towards the water free.
    if (!lido) for (const { x, z, yaw } of launches(env, entry, 3)) {
      this.solid(x - 1.3 * sin(yaw), z - 1.3 * cos(yaw), x + 1.3 * sin(yaw), z + 1.3 * cos(yaw), 0.7, 'craft')
      this.berths.push({ ax: x + 2 * sin(yaw), az: z + 2 * cos(yaw), bx: x - 9 * sin(yaw), bz: z - 9 * cos(yaw), r: 0, vx: 0, vz: 0, of: 0 })
    }
    if (lido) {
      const [a, b, r] = lido.block
      this.solid(a.x, a.z, b.x, b.z, r, 'platform')
    }
    if (!env.ice) this.putTower()
    this.lifeguard = new Lifeguard(this, this.props.find((p) => p.kind === 'tower'), (x, z) => env.terrain.heightAt(x, z), env.sea)
    const surfers = surfersOf(cast, entry, env, seed)
    const trip = roundTrip(env, entry)
    const paddlers = trip ? paddlersOf(cast.filter((m) => !surfers.includes(m)), seed) : []
    const tubers = env.sea.river ? tubersOf(cast.filter((m) => !surfers.includes(m) && !paddlers.includes(m)), seed) : []
    this.settleParties(cast.filter((m) => !surfers.includes(m) && !paddlers.includes(m) && !tubers.includes(m)))
    if (beach.level !== env.sea.level) beach.rise(env.sea.level)
    this.chart()
    this.begin()
    if (trip && paddlers.length) {
      this.paddlers = new Paddlers(this, env, trip, seed)
      const party: Party = { x: entry.x, z: entry.z, members: [], until: Infinity, umbrella: undefined, rolled: false, plan: undefined }
      for (const m of paddlers) this.paddlers.join(this.person(m, party, undefined))
    }
    if (tubers.length) {
      this.tubers = new Tubers(this, env, seed)
      const party: Party = { x: entry.x, z: entry.z, members: [], until: Infinity, umbrella: undefined, rolled: false, plan: undefined }
      for (const m of tubers) this.tubers.join(this.person(m, party, undefined))
    }
    if (surfers.length) {
      this.lineup = new Lineup(this, env, env.sea.field.peel!.spot, seed, this.gates)
      const party: Party = { x: entry.x, z: entry.z, members: [], until: Infinity, umbrella: undefined, rolled: false, plan: undefined }
      for (const m of surfers) this.lineup.join(this.person(m, party, undefined))
    }
  }

  // ---- setting up

  /** Looks for the places that depend on where the sea stands. */
  private chart(): void {
    const { beach, entry, env } = this
    const fromHome = (s: Spot) => hypot(s.x - entry.x, s.z - entry.z)
    const spaced = (from: Spot[], gap: number, most: number) => {
      const out: Spot[] = []
      for (const s of from) if (out.length < most && out.every((o) => hypot(o.x - s.x, o.z - s.z) > gap)) out.push(s)
      return out
    }
    const { lido } = env
    this.gates = lido?.gates ?? spaced(beach.find(entry, (h, d, s) => h > 1.9 && d > 14 && fromHome(s) > 40).reverse(), 12, 14)
    // Nobody goes in where the waves would knock them over.
    const mild = (s: Spot) => env.sea.reach(s.x, s.z) < MILD
    this.waist = spaced(beach.find(entry, (h, d, s) => h < -0.6 && h > -0.8 && d > -34 && mild(s)), 4, 24)
    // Out of their depth if they can be. Some beaches stay chest deep a long way out.
    const swims = (most: number, far: number, gap: number, count: number) => {
      const spots = (least: number) => spaced(beach.find(entry, (h, d, s) => h < -least && h > -most && d < -12 && d > -far && mild(s)), gap, count)
      return spots(1.7)
    }
    this.calm = lido ? spaced(beach.find(entry, (h, d, s) => h < -1.25 && h > -2 && d < -2 && lido.lanes.every(([a]) => abs(a.x - s.x) > 1.6)), 4, 8) : swims(2.6, 70, 9, 10)
    this.reef = lido ? [] : swims(3.2, 80, 12, 14)
    this.firm = beach.find(entry, (h, d, s) => h > DRY + 0.05 && d > 1 && d < 7 && fromHome(s) < 90)
    this.lanes.length = 0
    if (lido) this.lanes.push(...lido.lanes)
    else this.findLanes()
  }

  private findLanes(): void {
    const { beach } = this
    const starts = beach.find(this.entry, (h, d, s) => h < -1.6 && d < -16 && d > -85 && this.env.sea.reach(s.x, s.z) < MILD)
    for (const a of starts) {
      if (this.lanes.length > 5) return
      if (this.lanes.some(([p]) => hypot(p.x - a.x, p.z - a.z) < 10)) continue
      for (let k = 0; k < 12; k++) {
        const angle = (k / 12) * 2 * PI
        const b = { x: a.x + 24 * sin(angle), z: a.z + 24 * cos(angle) }
        let fine = true
        for (let t = 0; t <= 24 && fine; t += 2) {
          const x = a.x + t * sin(angle)
          const z = a.z + t * cos(angle)
          fine = beach.isOpen(x, z) && beach.heightAt(x, z) < -1
        }
        if (!fine) continue
        this.lanes.push([a, b])
        break
      }
    }
  }

  private free(x: number, z: number, room: number): boolean {
    return this.fixed.every((h) => gap(h, x, z) > room)
  }

  /** The way a player walks in stays clear. */
  private inTheWay(x: number, z: number, room: number): boolean {
    const { entry } = this
    const yaw = this.beach.seaward(entry.x, entry.z)
    const path = { ax: entry.x, az: entry.z, bx: entry.x - 40 * sin(yaw), bz: entry.z - 40 * cos(yaw), r: 0, vx: 0, vz: 0, of: 0 }
    return gap(path, x, z) < room || this.berths.some((b) => gap(b, x, z) < min(room, 1.9))
  }

  private put(kind: Prop['kind'], x: number, z: number, yaw: number, out = true): Prop {
    const prop: Prop = { kind, x, z, yaw, seed: this.chance.next(), out, since: -Infinity }
    this.props.push(prop)
    return prop
  }

  private putTower(): void {
    const { beach, entry } = this
    const fits = beach.find(entry, (h, d, s) => h + this.low > 0.9 && (this.low ? d > 1.5 && d < 4 && h < 0.6 : d > 7 && d < 13) && !this.inTheWay(s.x, s.z, this.low ? 4 : 9))
    const range = fits.filter((s) => hypot(s.x - entry.x, s.z - entry.z) > (this.low ? 9 : 15) && hypot(s.x - entry.x, s.z - entry.z) < 60)
    // Level enough that its ladder reaches the sand.
    const even = (s: Spot) => [0, 1, 2, 3].every((k) => abs(beach.heightAt(s.x + 2 * sin((k * PI) / 2), s.z + 2 * cos((k * PI) / 2)) - beach.heightAt(s.x, s.z)) < 0.16)
    const at = (this.low ? undefined : range.find(even)) ?? range[0]
    if (!at) return
    this.put('tower', at.x, at.z, beach.seaward(at.x, at.z))
    this.solid(at.x, at.z, at.x, at.z, 1.75, 'tower')
  }

  private solid(ax: number, az: number, bx: number, bz: number, r: number, of: unknown): void {
    this.fixed.push({ ax, az, bx, bz, r, vx: 0, vz: 0, of })
    const n = Math.ceil(hypot(bx - ax, bz - az))
    for (let k = 0; k <= n; k++) this.beach.litter(ax + ((bx - ax) * k) / max(1, n), az + ((bz - az) * k) / max(1, n), 3)
  }

  private settleParties(cast: readonly Member[]): void {
    const { beach, chance, entry } = this
    const fromHome = (s: Spot) => hypot(s.x - entry.x, s.z - entry.z)
    if (this.env.ice) {
      // Nobody spreads a towel on snow. They come in small groups, and keep to them.
      const ground = beach.find(entry, (h, d, s) => h > 0.6 && d > 3 && d < 34 && fromHome(s) < 60 && !this.inTheWay(s.x, s.z, 4))
      for (let i = 0; i < cast.length && ground.length; i += 3) {
        const at = chance.pick(ground)
        const party: Party = { ...at, members: [], until: Infinity, umbrella: undefined, rolled: false, plan: undefined }
        cast.slice(i, i + 3).forEach((m, k) => {
          const { position } = this.person(m, party, undefined).body
          Object.assign(position, { x: at.x + sin(k * 2.1), z: at.z + cos(k * 2.1) })
          position.y = beach.heightAt(position.x, position.z)
        })
      }
      return
    }
    const guard = cast.find((m) => m.guard)
    const rest = cast.filter((m) => m !== guard)
    const tower = this.props.find((p) => p.kind === 'tower')
    if (guard && tower) {
      const party: Party = { x: tower.x, z: tower.z, members: [], until: Infinity, umbrella: undefined, rolled: false, plan: undefined }
      const p = this.person(guard, party, undefined)
      p.doing = 'guard'
      p.duty = createDuty()
      Object.assign(p.body.abilities, { runSpeed: 4.8, swimSpeed: 1.4, fastSwimSpeed: 2.05 })
      p.body.stroke = 'freestyle'
      p.lifted = PLATFORM
      const back = 0.1
      Object.assign(p.body.position, { x: tower.x + back * sin(tower.yaw), z: tower.z + back * cos(tower.yaw), y: this.env.terrain.heightAt(tower.x, tower.z) + PLATFORM })
      p.body.yaw = tower.yaw
      p.act = 'chair'
    }
    const sand = beach.find(entry, (h, d, s) => h + this.low > 0.75 && h < 4 && d > (this.low ? 3.5 : 5.5) && d < 30 && fromHome(s) < 62 && !this.inTheWay(s.x, s.z, 4.5))
    const sizes = [2, 3, 1, 2, 4, 2, 3, 1, 2, 3, 2, 2, 1, 2, 3]
    for (let n = 0, i = 0; i < rest.length; n++) {
      const size = min(sizes[n % sizes.length]!, rest.length - i)
      // People sit closer together where there is little sand.
      const roomy = (apart: number) => sand.filter((s) => this.free(s.x, s.z, apart + size * 0.55))
      const wide = roomy(3.2)
      const near = wide.length ? wide : ((this.low ? [2.3] : [2.3, 1.7]).map(roomy).find((s) => s.length) ?? [])
      if (!near.length) break
      // Closer to the entry is likelier, so the crowd thins out along the beach.
      const at = near[Math.floor(chance.next() ** 1.5 * near.length)]!
      this.settleParty(rest.slice(i, i + size), at)
      i += size
    }
  }

  private settleParty(members: readonly Member[], at: Spot): void {
    const { beach, chance } = this
    const face = beach.seaward(at.x, at.z) + chance.between(-0.2, 0.2)
    const party: Party = { ...at, members: [], until: chance.between(200, 1500), umbrella: undefined, rolled: false, plan: undefined }
    const along = (d: number, back: number): Spot => ({
      x: at.x + d * cos(face) + back * sin(face),
      z: at.z - d * sin(face) + back * cos(face),
    })
    members.forEach((member, i) => {
      const s = along((i - (members.length - 1) / 2) * 1.75, chance.between(-0.35, 0.35))
      const yaw = face + chance.between(-0.14, 0.14)
      const chair = member.chair
      const prop = this.put(chair ? 'chair' : 'towel', s.x, s.z, yaw)
      const f = { x: -sin(yaw), z: -cos(yaw) }
      const [front, back] = chair ? [0.25, 0.3] : [0.72, 0.72]
      const place: Place = { ...s, yaw, chair, prop, bag: undefined, gear: undefined }
      this.solid(s.x + f.x * front, s.z + f.z * front, s.x - f.x * back, s.z - f.z * back, 0.42, place)
      // Bags and gear lie by the head end, between neighbours.
      const beside = (side: number, behind: number): Spot => ({ x: s.x + side * cos(yaw) + behind * sin(yaw), z: s.z - side * sin(yaw) + behind * cos(yaw) })
      if (i % 2 === 0 || chance.next() < 0.4) {
        const b = beside(0.72, 0.75)
        place.bag = this.put('bag', b.x, b.z, yaw + chance.between(-0.6, 0.6))
      }
      if (member.snorkel) {
        const g = beside(-0.86, -0.3)
        place.gear = this.put('gear', g.x, g.z, yaw + chance.between(-0.4, 0.4))
      }
      this.person(member, party, place)
    })
    const shaded = members.length > 1 ? chance.next() < 0.75 : chance.next() < 0.3
    party.rolled = !shaded && chance.next() < 0.6
    if (shaded || party.rolled) {
      const u = along(members.length % 2 ? 0.87 : 0, 1.15)
      party.umbrella = this.put('umbrella', u.x, u.z, chance.between(0, 6), shaded)
      this.solid(u.x, u.z, u.x, u.z, 0.1, party.umbrella)
    }
  }

  companion(member: Member): Person {
    const p = this.person(member, { ...this.entry, members: [], until: Infinity, umbrella: undefined, rolled: false, plan: undefined }, undefined, false)
    p.away = true
    return p
  }

  private person(member: Member, party: Party, place: Place | undefined, beachgoer = true): Person {
    const { chance, entry } = this
    const body = createSwimmer(member.id, entry, this.env)
    body.height = member.height
    body.stroke = chance.next() < 0.5 ? 'freestyle' : 'breaststroke'
    const mind = createMind(chance)
    const { sporty } = mind.temper
    Object.assign(body.abilities, { walkSpeed: chance.between(0.95, 1.2) + 0.18 * sporty, runSpeed: 3.5 + 1.2 * sporty, swimSpeed: 0.72 + 0.42 * sporty, fastSwimSpeed: 1.45 + 0.4 * sporty })
    const p: Person = {
      id: member.id, member, body, place, party, seed: chance.next(), act: 'stand', doing: 'rest', away: false, carrying: false, geared: false, lifted: 0,
      intent: { forward: 0, strafe: 0, vertical: 0, yaw: body.yaw, pitch: 0, fast: false, stroke: body.stroke, activity: 'swim' },
      mind, tasks: [], actUntil: 0, after: undefined, busyUntil: 0, veer: 0, gesture: undefined, since: 0, habit: undefined, habitUntil: 0,
      dodge: undefined, alert: undefined, duty: undefined, surf: undefined, outing: undefined, packed: false,
      stuck: { x: 0, z: 0, since: 0, tries: 0 },
    }
    party.members.push(p)
    if (beachgoer) this.people.push(p)
    return p
  }

  /** Puts everyone straight into the middle of something, so the beach is alive from the first moment. */
  private begin(): void {
    const first: Doing[] = ['rest', 'rest', 'chat', 'rest', 'paddle', 'stroll', 'rest', 'snorkel', 'catch', 'rest', 'chat', 'laps', 'rest', 'bob', 'jog', 'paddle', 'rest', 'stroll', 'photo', 'chat', 'rest', 'float', 'rest']
    if (this.env.lido) first.splice(0, first.length, 'rest', 'laps', 'chat', 'laps', 'rest', 'laps', 'rest', 'bob', 'laps', 'rest', 'laps', 'stroll', 'rest', 'float', 'chat', 'rest')
    const left = [...first]
    for (const p of this.people) {
      if (p.tasks.length || p.doing === 'guard') continue
      // What does not suit one person waits for the next.
      for (let k = 0; k < left.length && !p.tasks.length; k++) {
        this.start(p, left[k]!)
        if (p.tasks.length) left.splice(k, 1)
      }
      if (!left.length) left.push(...first)
      if (!p.tasks.length) this.start(p, 'rest')
    }
    for (const p of this.people) this.skip(p)
  }

  /** Carries out the travelling part of someone's plans at once. */
  private skip(p: Person): void {
    const { position } = p.body
    const ground = (s: Spot) => this.env.terrain.heightAt(s.x, s.z)
    if (p.doing === 'stroll' || p.doing === 'jog') {
      // Already part of the way along, and never on top of someone else.
      const way = p.tasks.filter((t) => t.kind === 'go')
      const at = way.find((t) => this.people.every((o) => o === p || hypot(o.body.position.x - t.x, o.body.position.z - t.z) > 5))
      if (!at) return
      Object.assign(position, { x: at.x, z: at.z, y: ground(at) })
      p.tasks.splice(0, p.tasks.indexOf(at) + 1)
      return
    }
    while (p.tasks.length > 1 && !(p.tasks[0]!.kind === 'do' && p.doing !== 'snorkel')) {
      const t = p.tasks.shift()!
      if (t.kind === 'go' || t.kind === 'settle') Object.assign(position, { x: t.x, z: t.z, y: ground(t) })
      if (t.kind === 'settle') p.body.yaw = p.intent.yaw = t.yaw
      if (t.kind === 'wear') this.wear(p, t.on)
    }
    const t = p.tasks[0]
    if (t?.kind === 'swim') {
      const s = t.points[0]!
      if (this.env.sea.level - ground(s) <= AFLOAT * p.body.height) return
      Object.assign(position, { x: s.x, z: s.z, y: this.env.sea.level - 0.15 })
      Object.assign(p.body, { prone: 1, mode: 'surface', grounded: false })
    } else if (t?.kind === 'do') {
      Object.assign(position, { x: t.x, z: t.z, y: ground(t) })
      p.body.yaw = p.intent.yaw = t.yaw
      t.lasts *= this.chance.between(0.3, 1)
    }
  }

  // ---- every tick

  /** Decides what everyone does next. Call before `step`, and pass it `intents`. */
  think(world: World): void {
    // Changing month replaces the crowd in the same world.
    if (this.hour === undefined) world.crafts?.splice(CRAFTS.length)
    this.time = world.time
    this.paths = 0
    this.guests.length = 0
    for (const id in world.swimmers) if (!this.intents[id]) this.guests.push(world.swimmers[id]!)
    this.cues.length = 0
    const jumped = this.hour === undefined || abs(wrap(((world.day.hour - this.hour) / 12) * PI)) > 0.01
    this.hour = world.day.hour
    if (abs(this.env.sea.level - this.beach.level) > TURNED) {
      this.beach.rise(this.env.sea.level)
      this.chart()
    }
    if (world.tick % LOOK_ROUND === 0) this.survey(world)
    this.converse()
    for (const game of this.games) this.play(game)
    if (this.games.some((g) => this.finished(g))) this.games.splice(0, this.games.length, ...this.games.filter((g) => !this.finished(g)))
    this.lineup?.begin(world, this.guests, jumped)
    this.paddlers?.begin(world, this.guests, jumped)
    this.people.forEach((p, i) => {
      if (p.surf) this.lineup!.think(p, world, this.guests, i % THINK)
      else if (this.tubers?.holds(p)) this.tubers.think(p, world, this.guests)
      else if (p.outing) this.paddlers!.think(p, world, this.guests, i % THINK)
      else if (!this.awayOvernight(p, world.day.hour, jumped) && ((world.tick + i) % THINK === 0 || !this.intents[p.id])) this.decide(p)
      this.lifeguard.climb(p)
      this.intents[p.id] = p.intent
      // Those off the sand are not held by the ground, so they stay out of the simulation.
      if (p.away || p.lifted) delete world.swimmers[p.id]
      else world.swimmers[p.id] = p.body
    })
  }

  /** Whether the beach is closed to someone at this hour. */
  private closed({ place, seed }: Person, hour = this.hour ?? 12): boolean {
    return !!place && seed > 0.17 && (hour >= 17.5 + seed * 1.5 || hour < 5.5 + seed)
  }

  private awayOvernight(p: Person, hour: number, jumped: boolean): boolean {
    const { place, body } = p
    if (!place || p.duty?.wildlife) return false
    const closed = this.closed(p, hour)
    if (closed === this.overnight.has(p)) return closed
    // As dusk falls people walk home. Only when the clock is turned do they come and go at once.
    if (closed && !jumped) {
      if (!p.away && p.doing !== 'leave' && !PRESSED.has(p.doing)) this.start(p, 'leave')
      return false
    }
    // A change of hour should never put someone on top of a player.
    if (this.guests.some(({ position }) => hypot(position.x - body.position.x, position.z - body.position.z) < 9)) return p.away
    if (closed) {
      if (p.away) return false
      this.overnight.add(p)
    } else this.overnight.delete(p)
    p.away = closed
    place.prop.out = place.chair || !closed
    if (place.bag) place.bag.out = !closed && !p.carrying
    if (place.gear) place.gear.out = !closed && !p.geared
    this.shade(p.party)
    return closed
  }

  /** Umbrellas stand for as long as any of their people are there. */
  private shade(party: Party): void {
    const { umbrella } = party
    if (!umbrella || (party.rolled && !umbrella.out)) return
    const out = party.members.some((m) => !m.packed && !this.overnight.has(m))
    if (out && !umbrella.out) umbrella.since = this.time
    umbrella.out = out
  }

  // ---- rain, danger and wonders

  /** Takes in the world twice a second: what there is to watch, what there is to fear, and the sky. */
  private survey(world: World): void {
    const { interests, alarm, time, chance, lookouts } = this
    interests.length = 0
    interestsOf(world, interests)
    this.lifeguard.watch(this.guests, time)
    if (this.rain > SHOWER !== this.raining) this.turnWeather()

    lookouts.length = 0
    for (const { id, body, member, away, lifted, duty } of this.people) {
      if (!away) lookouts.push({ id, x: body.position.x, z: body.position.z, wet: !lifted && (immersed(body, this.beach.level) || (!!body.ride && body.ride.phase !== 'carry')), guard: member.guard && !!duty })
    }
    for (const guest of this.guests) if (immersed(guest, this.beach.level)) lookouts.push({ id: guest.id, x: guest.position.x, z: guest.position.z, wet: true, guard: false })
    const was = alarm.phase
    const by = alarm.look(time, LOOK_ROUND * TICK, world.creatures, this.dangerOf, lookouts, (x, z) => this.beach.toShore(x, z), chance)
    if (alarm.phase === 'alarm' && was !== 'alarm') this.warn(by)
  }
  private readonly lookouts: Lookout[] = []

  private turnWeather(): void {
    const { chance, time } = this
    this.raining = this.rain > SHOWER
    const parties = new Set(this.people.filter((p) => p.place).map((p) => p.party))
    for (const party of parties) {
      if (!this.raining) {
        party.plan = undefined
        continue
      }
      const hardy = party.members.reduce((sum, m) => sum + m.mind.temper.bold + m.mind.temper.sporty, 0) / (2 * party.members.length)
      // Whoever carried an umbrella here puts it up.
      const way = party.rolled || (party.umbrella && hardy <= 0.68 && chance.next() < 0.7) ? 'shelter' : hardy > 0.68 ? 'stay' : 'leave'
      party.plan = { way, at: time + chance.between(3, 26) }
    }
  }

  /** Someone has seen danger. Word of it spreads from them. */
  private warn(by: string | undefined): void {
    const { time, chance } = this
    const first = this.people.find((p) => p.id === by)
    for (const p of this.people) {
      if (p.away || p.duty) continue
      const d = first ? hypot(p.body.position.x - first.body.position.x, p.body.position.z - first.body.position.z) : 30
      // A face in the water hears little.
      const deaf = p.act === 'snorkel' ? chance.between(2, 5) : 0
      p.alert = p === first ? time : time + 0.5 + d * 0.022 + chance.between(0, 1.6) + deaf
    }
    if (first && !first.duty) {
      this.cry('shout', first)
      if (!first.body.prone) this.show(first, 'shout')
    }
  }

  /** What someone does about an alarm once it has reached them. */
  private respond(p: Person): void {
    const { beach, chance, alarm, time } = this
    p.alert = undefined
    if (alarm.phase !== 'alarm' || p.doing === 'leave') return
    const { x, y, z } = p.body.position
    const wet = y < beach.level
    const { sleepy, bold } = p.mind.temper
    const threat = alarm.threat!
    const d = hypot(threat.x - x, threat.z - z)
    if (!wet && !SEAGOING.has(p.doing) && (d > 130 || chance.next() < 0.5 * sleepy)) return
    const edge = beach.find({ x, z }, (h, shore) => h > DRY + 0.15 && shore > 1.5 && shore < 7)
    const spot = edge.find((s) => this.people.every((o) => o === p || o.away || !headedFor(o, s, 1.4))) ?? edge[0]
    if (!spot || (!wet && hypot(spot.x - x, spot.z - z) > 45)) return
    const at = { x: spot.x + chance.between(-0.6, 0.6), z: spot.z + chance.between(-0.6, 0.6) }
    p.after = undefined
    p.busyUntil = wet ? 0 : p.busyUntil
    p.doing = wet ? 'flee' : 'gather'
    if (wet) p.act = 'stand'
    p.tasks = [
      { kind: 'go', ...at, near: 0.9, ...(wet || (bold > 0.6 && d < 60) ? { gait: 'run' as const } : {}) },
      {
        kind: 'do', acts: ['stand', 'stand', 'fidget'], ...at, yaw: beach.seaward(at.x, at.z), lasts: Infinity, vigil: true,
        habits: wet ? { none: 3, point: 1, shade: 1 } : { none: 2, point: 0.5 + 1.5 * bold, shade: 2, film: 1.2 * bold, shout: bold },
      },
    ]
    if (wet && time > this.shouted + 1 && chance.next() < 0.6) this.cry('shout', p)
  }

  /** Lets others hear someone. */
  cry(kind: 'whistle' | 'shout' | 'laugh' | 'hoot', p: Person): void {
    if (kind === 'shout') {
      if (this.time - this.shouted < 0.8) return
      this.shouted = this.time
    } else if (kind === 'laugh') {
      if (this.alarm.phase !== 'calm' || this.time - this.laughed < 4) return
      this.laughed = this.time
    }
    const { x, y, z } = p.body.position
    this.cues.push({ kind, at: { x, y: p.body.prone > 0.5 ? y + 0.2 : y + p.body.height * 0.9, z } })
  }

  /** Begins, changes or ends what someone's hands are doing. */
  show(p: Person, gesture: Gesture | undefined): void {
    if (p.gesture === gesture) return
    p.gesture = gesture
    p.since = this.time
  }

  guest(id: string | undefined): Swimmer | undefined {
    return id === undefined ? undefined : this.guests.find((g) => g.id === id)
  }

  /** A player comes round on the sand, with whoever helped beside them. */
  wake(player: Swimmer): void {
    this.lifeguard.attend(player, this.time)
  }

  /** A player needs help, for whoever finds out before it shows in their vitals. */
  help(id: string): void {
    this.lifeguard.call(id, this.time)
  }

  /** Hurries someone to a moving goal by land and water. True once they are there. */
  race(p: Person, goal: Spot, near: number): boolean {
    return this.make(p, goal, near, 'run')
  }

  /** One step on foot towards a place, round whatever is in the way. */
  steer(p: Person, goal: Spot): void {
    const { body: { position: { x, z } }, intent } = p
    if (this.beach.isOpen(x, z)) return this.head(p, goal, 1, false)
    // Too far along the coast for anybody to be in the way.
    intent.yaw = atan2(x - goal.x, z - goal.z)
    intent.forward = 1
  }

  amble(p: Person, goal: Spot, near: number): boolean {
    return this.make(p, goal, near)
  }

  private make(p: Person, goal: Spot, near: number, gait?: 'run'): boolean {
    const t = p.tasks[0]
    if (t?.kind !== 'go' || t.gait !== gait || hypot(t.x - goal.x, t.z - goal.z) > 3) {
      p.tasks = [{ kind: 'go', x: goal.x, z: goal.z, near, ...(gait ? { gait } : {}) }]
    } else Object.assign(t, { x: goal.x, z: goal.z })
    p.act = 'stand'
    return this.travel(p, p.tasks[0] as Task & { kind: 'go' })
  }

  // ---- catch

  private playing(p: Person, { ball }: Game): boolean {
    const t = p.tasks[0]
    return t?.kind === 'do' && t.ball === ball
  }

  private finished(game: Game): boolean {
    const { time, people, guests } = this
    return time > game.until && people.every((p) => !this.playing(p, game)) && (time > game.until + 60 || guests.every((g) => hypot(g.position.x - game.x, g.position.z - game.z) > 15))
  }

  private play(game: Game): void {
    const { ball } = game
    const { time, chance } = this
    const here = this.people.filter((p) => ball.players.includes(p.id) && this.playing(p, game))
    const who = (id: string | undefined) => here.find((p) => p.id === id)
    const chest = (p: Person, ahead: number, high: number): Vec3 => {
      const { position: at, yaw, height, prone } = p.body
      return { x: at.x - sin(yaw) * ahead, y: at.y + height * high * (1 - prone), z: at.z - cos(yaw) * ahead }
    }
    if (ball.flight) {
      const { at, lasts, wide } = ball.flight
      if (time < at + lasts) return
      const to = who(ball.to)
      if (to && !wide) {
        ball.flight = undefined
        ball.holder = to.id
        ball.to = undefined
        ball.at = time + chance.between(0.9, 3.4)
        if (chance.next() < 0.1) this.cry('laugh', to)
        return
      }
      flying(ball.flight, time, ball.lies)
      const ground = this.beach.level + max(0, this.beach.heightAt(ball.lies.x, ball.lies.z)) + 0.1
      if (ball.lies.y > ground) return
      ball.lies.y = ground
      ball.flight = undefined
      if (chance.next() < 0.4 && to) this.cry('laugh', to)
      return
    }
    if (here.length < 2) {
      const last = this.people.find((p) => p.id === ball.holder)
      if (last && !who(ball.holder) && ball.at < time) {
        // Dropped by someone with other things on their mind.
        ball.lies = { ...last.body.position, y: this.beach.level + max(0, this.beach.heightAt(last.body.position.x, last.body.position.z)) + 0.1 }
        ball.holder = undefined
      }
      return
    }
    const holder = who(ball.holder)
    if (!holder) {
      if (!who(ball.to)) ball.to = here[0]!.id
      return
    }
    if (time < ball.at) return
    if (holder.gesture !== 'throw') {
      ball.to = chance.pick(here.filter((p) => p !== holder)).id
      this.show(holder, 'throw')
      return
    }
    const to = who(ball.to)
    if (!to) ball.to = undefined
    else if (time - holder.since > WINDUP) launch(ball, chest(holder, 0.3, 1.02), to.id, chest(to, 0.36, 0.72), time, chance)
  }

  /** Keeps bodies out of each other and out of solid things. Call after `step`. */
  settle(): void {
    const { people, guests } = this
    for (let i = 0; i < people.length; i++) {
      const p = people[i]!
      if (p.away || p.lifted) continue
      for (let j = i + 1; j < people.length; j++) {
        const o = people[j]!
        if (!o.away && !o.lifted) part(p, o)
      }
      for (const g of guests) this.hold(g, hazardOf(p, this.scratch), p.body)
    }
    for (const g of guests) for (const h of this.fixed) if (h.of === 'tower' || stands(h.of)) this.hold(g, h)
  }
  private readonly scratch: Hazard = { ax: 0, az: 0, bx: 0, bz: 0, r: 0, vx: 0, vz: 0, of: undefined }

  /** Keeps a player out of something solid. */
  private hold(g: Swimmer, h: Hazard, body?: Swimmer): void {
    const r = h.r * 0.85 + (g.prone > 0.5 ? 0.24 : 0.2)
    const d = gap(h, g.position.x, g.position.z) + h.r - r
    if (d >= 0) return
    if (body) {
      const [low, high] = span(body)
      const [a, b] = span(g)
      if (a > high || b < low) return
    }
    const away = outOf(h, g.position.x, g.position.z)
    const x = g.position.x - away.x * d
    const z = g.position.z - away.z * d
    const y = this.env.terrain.heightAt(x, z)
    if (y > this.env.bounds.maxLandHeight || y - g.position.y > 0.3) return
    Object.assign(g.position, { x, z, y: g.grounded ? max(y, g.position.y - 0.05) : g.position.y })
  }

  private depthAt(x: number, z: number): number {
    const floor = this.env.terrain.heightAt(x, z)
    return this.env.sea.height(x, z, this.time, floor) - floor
  }

  private decide(p: Person): void {
    const { intent, body, mind } = p
    const { time } = this
    const sprints = intent.fast
    intent.forward = intent.strafe = intent.vertical = 0
    intent.fast = false
    intent.pitch = 0
    intent.stroke = body.stroke
    p.gaze = undefined
    if (p.away) {
      if (p.tasks[0]) this.proceed(p, p.tasks[0])
      return
    }
    tire(mind, body.effort > 0.3 && sprints ? 'sprint' : body.prone > 0.5 && body.effort > 0.3 ? 'easy' : ON_SAND.has(p.act) || p.act === 'chair' ? 'rest' : 'none', THINK * TICK)
    if (p.duty) {
      this.lifeguard.think(p)
      this.look(p)
      return
    }
    if (p.alert !== undefined && time > p.alert) this.respond(p)
    this.mindRain(p)
    if (mind.energy < 0.08 && TIRING.has(p.doing)) p.tasks = []
    if (!p.tasks.length) this.choose(p)
    const t = p.tasks[0]
    if (t) this.proceed(p, t)
    this.look(p)
    this.occupy(p)
  }

  private proceed(p: Person, t: Task): void {
    if (t.kind !== 'do' && p.act !== 'stand' && t.kind !== 'swim') {
      if (ON_SAND.has(p.act) || p.act === 'chair') p.busyUntil = this.time + 2.2
      p.act = 'stand'
    }
    // Swimmers still have to stay afloat while they wait.
    if (this.time < p.busyUntil && p.body.prone < 0.1) return
    if (this.run(p, t)) {
      p.tasks.shift()
      p.stuck.since = this.time
      p.stuck.tries = 0
    }
  }

  private mindRain(p: Person): void {
    const { plan } = p.party
    const { time } = this
    if (!plan || time < plan.at + p.seed * 6 || PRESSED.has(p.doing) || p.doing === 'leave' || plan.way === 'stay') return
    if (plan.way === 'shelter' && this.rain > 0.75 && time > plan.at + 50 + 60 * p.party.members[0]!.seed) plan.way = 'leave'
    if (plan.way === 'leave') this.start(p, 'leave')
    else if (p.doing !== 'shelter') this.start(p, 'shelter')
  }

  private run(p: Person, t: Task): boolean {
    const { body, intent } = p
    const { x, z } = body.position
    const { time, chance } = this
    switch (t.kind) {
      case 'go':
        return this.travel(p, t)
      case 'settle': {
        const d = hypot(t.x - x, t.z - z)
        if (d < 0.07) {
          intent.yaw = t.yaw
          return abs(wrap(body.yaw - t.yaw)) < 0.12
        }
        // The last step is taken already facing the right way, which also backs people into chairs.
        intent.yaw = d > 0.45 && !p.place?.chair ? atan2(x - t.x, z - t.z) : t.yaw
        const pace = min(0.6, d * 1.6) / body.abilities.walkSpeed
        const dx = (t.x - x) / d
        const dz = (t.z - z) / d
        intent.forward = pace * (-dx * sin(intent.yaw) - dz * cos(intent.yaw))
        intent.strafe = pace * (dx * cos(intent.yaw) - dz * sin(intent.yaw))
        if (abs(wrap(body.yaw - intent.yaw)) > 0.9) intent.forward = intent.strafe = 0
        return false
      }
      case 'do':
        return this.behave(p, t)
      case 'wear':
        this.wear(p, t.on)
        return true
      case 'swim': {
        t.until ??= time + t.lasts
        if (time > (t.group?.until ?? t.until)) {
          if (t.group) t.group.members = t.group.members.filter((id) => id !== p.id)
          return true
        }
        if (body.prone < 0.9) {
          this.head(p, t.points[t.next]!, 1, true)
          intent.fast = true
          intent.forward = max(0.4, intent.forward)
          return false
        }
        if (t.group) {
          this.bob(p, t, t.group)
          return false
        }
        p.act = t.act
        if (t.act === 'float') return false
        const goal = t.points[t.next]!
        const friend = t.with === undefined ? undefined : this.people.find((o) => o.id === t.with)
        if (time < t.pause) {
          // Friends wait for each other at the end of a length, and have a word.
          if (friend && friend.doing === p.doing) {
            const { x: fx, z: fz } = friend.body.position
            if (hypot(fx - x, fz - z) < 5) {
              p.intent.yaw = atan2(x - fx, z - fz)
              p.act = Math.floor(time / 4 + p.seed * 2) % 2 ? 'talk' : 'listen'
            }
          }
          return false
        }
        if (hypot(goal.x - x, goal.z - z) < 1.3) {
          t.next = (t.next + 1) % t.points.length
          if (t.act === 'snorkel') t.pause = time + chance.between(1, 9)
          else if (friend && friend.doing === p.doing) t.pause = time + min(14, hypot(friend.body.position.x - x, friend.body.position.z - z) / 0.9) + chance.between(1, 9)
          else if (chance.next() < 0.15 + 0.5 * (1 - p.mind.energy)) t.pause = time + chance.between(3, 8)
        }
        this.head(p, goal, t.act === 'snorkel' ? 0.45 : 1, true)
        return false
      }
      case 'raise': {
        intent.yaw = atan2(x - t.prop.x, z - t.prop.z)
        if (t.prop.out) return true
        if (!t.until) t.until = time + 1.4
        if (time < t.until) return false
        t.prop.out = true
        t.prop.since = time
        return true
      }
      case 'pack': {
        if (!p.place) return true
        intent.yaw = p.place.yaw + 2.2
        p.place.prop.out = t.out || p.place.chair
        if (p.place.bag) p.place.bag.out = t.out
        if (p.place.gear) p.place.gear.out = t.out
        p.carrying = !t.out && !!p.place.bag
        p.packed = !t.out
        this.shade(p.party)
        if (!t.until) t.until = time + 2.5
        return time > t.until
      }
      case 'away': {
        p.away = true
        if (time < t.until) return false
        if (this.closed(p) || this.rain > 0.1) {
          // Nobody comes back the moment the sun does.
          t.until = time + chance.between(8, 90)
          return false
        }
        const gate = this.gate(p.body.position, 30)
        if (!gate) return false
        Object.assign(body.position, { x: gate.x, z: gate.z, y: this.env.terrain.heightAt(gate.x, gate.z) })
        Object.assign(body.velocity, { x: 0, y: 0, z: 0 })
        p.party.until = max(p.party.until, time + chance.between(300, 900))
        p.away = false
        return true
      }
    }
  }

  /** A way in or out that no player would see someone vanish at. */
  private gate(from: Spot, most = Infinity): Spot | undefined {
    const fine = this.gates.filter((g) => this.guests.every((s) => hypot(s.position.x - g.x, s.position.z - g.z) > OUT_OF_SIGHT))
    fine.sort((a, b) => hypot(a.x - from.x, a.z - from.z) - hypot(b.x - from.x, b.z - from.z))
    return most < Infinity ? fine[Math.floor(this.chance.next() * fine.length)] : fine[0]
  }

  // ---- moving

  private travel(p: Person, t: Task & { kind: 'go' }): boolean {
    const { body, intent, stuck } = p
    const { x, z } = body.position
    const d = hypot(t.x - x, t.z - z)
    if (d < t.near) return true
    const goal = this.beach.heightAt(t.x, t.z)
    const wet = body.position.y < this.beach.level + DRY || goal < DRY
    // Nobody wades to get somewhere while there is danger in the water.
    const wary = t.gait !== 'run' && this.beach.toShore(x, z) > 0 && goal >= DRY && !p.duty && this.alarm.phase !== 'calm'
    if (wary && !t.dry) t.way = undefined
    if (!t.way) {
      if (this.paths++ > 0) {
        // Nobody in a hurry waits to work out the way.
        if (t.gait && d > 3) this.head(p, t, 1, body.prone > 0.5, t.gait)
        return false
      }
      t.dry = wary
      t.way = this.beach.path(body.position, t, wary || (!wet && staysDry(p.member))) ?? (t.gait === 'run' ? [{ x: t.x, z: t.z }] : undefined)
      if (!t.way) {
        p.tasks = wary ? [{ kind: 'do', acts: ['stand'], x, z, yaw: this.beach.seaward(x, z), lasts: this.chance.between(8, 20), habits: { none: 1 } }] : []
        return false
      }
    }
    const { way } = t
    while (way.length > 1 && (hypot(way[0]!.x - x, way[0]!.z - z) < 1.1 || this.beach.clear(body.position, way[1]!, t.dry || staysDry(p.member)))) way.shift()
    const next = way[0]!
    if (way.length === 1) Object.assign(next, { x: t.x, z: t.z })
    if (t.gait) intent.stroke = 'freestyle'
    this.head(p, next, min(1, 0.35 + d * 0.5), body.prone > 0.5 && !this.beach.isOpen(next.x, next.z), t.gait)
    // Swimmers stand up once the water is shallow enough.
    if (body.prone > 0 && this.depthAt(x, z) < 0.8 && (this.beach.heightAt(t.x, t.z) > -1.2 || d > 12)) intent.vertical = 1
    // In a hurry to get out deep, they dive in as soon as it holds them.
    else if (t.gait === 'run' && body.prone < 1 && this.beach.heightAt(t.x, t.z) < -1.2 && this.depthAt(x, z) > 0.64 * body.height) intent.vertical = -1

    if (hypot(stuck.x - x, stuck.z - z) > 0.7) Object.assign(stuck, { x, z, since: this.time, tries: 0 })
    else if (this.time - stuck.since > 4) {
      stuck.since = this.time
      delete t.way
      if (++stuck.tries > 3 && t.gait !== 'run') p.tasks = []
    }
    return false
  }

  /** Steers towards a point, round whatever is in the way. */
  private head(p: Person, goal: Spot, pace: number, swimming: boolean, gait?: 'jog' | 'run'): void {
    const { body, intent } = p
    const { x, y, z } = body.position
    const yaw = atan2(x - goal.x, z - goal.z)
    const swims = body.prone > 0.5
    const { abilities } = body
    intent.fast = gait === 'run' || (gait === 'jog' && !swims)
    if (gait === 'jog' && !swims) pace *= JOG
    const top = swims ? (intent.fast ? abilities.fastSwimSpeed : abilities.swimSpeed) : intent.fast ? abilities.runSpeed : abilities.walkSpeed
    this.gather(p)
    const own = swims ? 0.5 : 0.27
    const needs = swimming ? -0.5 : staysDry(p.member) ? 0.2 : -Infinity
    const highest = swimming ? needs : Infinity
    const here = this.beach.heightAt(x, z)
    // Once stuck in a corner, rough ground is better than staying.
    const edge = !swimming && (p.stuck.tries > 0 || (gait === 'run' && y < this.beach.level + DRY)) ? 0.5 : 8
    let best = Infinity
    // Someone running looks no further ahead than they could stop.
    const reach = min(1, 1.5 / top)
    for (const offset of TURNS) {
      const a = yaw + offset
      for (const share of PACES) {
        let cost = abs(offset) * 0.55 + (1 - share) * 0.9 + abs(wrap(offset - p.veer)) * 0.12
        // Obstacles can only add to this cost.
        if (cost >= best) continue
        const vx = -sin(a) * top * pace * share
        const vz = -cos(a) * top * pace * share
        if (share > 0) {
          const ax = x - sin(a) * 1.3
          const az = z - cos(a) * 1.3
          const h = this.beach.heightAt(ax, az)
          const bad = swimming ? h > max(highest, here) : this.beach.edgeBetween(x, z, ax, az) || !this.beach.isOpen(ax, az) || (h < needs && h < here)
          if (bad) cost += edge
        }
        for (const h of this.near) {
          if (swims && h.r < 0.2) continue
          let worst = 0
          for (const ahead of LOOK) {
            const s = ahead * reach
            const clear = gapMoving(h, x + vx * s, z + vz * s, s) - own
            const c = clear < 0 ? (1.3 - ahead * 0.35) * (4 - 7 * clear) : clear < 0.25 ? (0.25 - clear) * 1.2 : 0
            if (c > worst) worst = c
          }
          cost += worst
          if (cost >= best) break
        }
        if (cost < best) {
          best = cost
          intent.yaw = a
          intent.forward = pace * share
          this.chosen = offset
        }
      }
    }
    p.veer = this.chosen
    if (y > -0.5) intent.forward *= clamp(cos(wrap(intent.yaw - body.yaw)) * 1.3, 0.05, 1)
  }
  private chosen = 0

  private gather(p: Person): void {
    const { near } = this
    const { x, z } = p.body.position
    near.length = 0
    for (const h of this.fixed) if (h.of !== p.place && (typeof h.of === 'string' || !isUmbrella(h.of) || stands(h.of)) && gap(h, x, z) < 4) near.push(h)
    for (const o of this.people) {
      if (o === p || o.away || o.lifted || hypot(o.body.position.x - x, o.body.position.z - z) > 6) continue
      near.push(hazardOf(o))
    }
    for (const g of this.guests) if (hypot(g.position.x - x, g.position.z - z) < 7) near.push(hazardOfBody(g))
  }

  // ---- doing things

  private behave(p: Person, t: Task & { kind: 'do' }): boolean {
    const { body, intent } = p
    const { time, chance } = this
    const { x, z } = body.position
    const { group } = t
    t.until ??= time + t.lasts
    const { phase, since } = this.alarm
    const over = t.vigil ? phase === 'calm' && time > since + 2 + p.seed * 24 : time > (group?.until ?? t.until)
    if (over) {
      if (group) group.members = group.members.filter((id) => id !== p.id)
      p.act = ON_SAND.has(p.act) || p.act === 'chair' ? p.act : 'stand'
      return true
    }
    if (group) {
      const others = this.people.filter((o) => o !== p && group.members.includes(o.id))
      const cx = others.reduce((s, o) => s + o.body.position.x, 0) / max(1, others.length)
      const cz = others.reduce((s, o) => s + o.body.position.z, 0) / max(1, others.length)
      if (others.length && hypot(cx - x, cz - z) < 4) intent.yaw = atan2(x - cx, z - cz)
      const here = others.some((o) => o.tasks[0]?.kind === 'do')
      if (here) this.speak(p, group)
      else p.act = 'stand'
    } else if (time > p.actUntil) {
      if (p.after) {
        p.act = p.after
        p.after = undefined
        p.actUntil = time + chance.between(28, 90)
      } else {
        const next = chance.pick(t.acts)
        const turns = (next === 'prone') !== (p.act === 'prone') && ON_SAND.has(next)
        // Rolling over goes by way of standing up, facing the other way.
        if (turns && ON_SAND.has(p.act)) {
          p.act = 'stand'
          p.after = next
          p.actUntil = time + 4.4
        } else {
          p.act = next
          p.actUntil = time + (ON_SAND.has(next) || next === 'chair' ? chance.between(28, 90) : chance.between(5, 12))
        }
      }
    }
    if (!group) intent.yaw = t.yaw + (p.act === 'prone' || p.after === 'prone' ? PI : 0)
    if (t.vigil && this.alarm.threat) intent.yaw = atan2(x - this.alarm.threat.x, z - this.alarm.threat.z)
    // A wave can lift a wader off their feet.
    if (body.prone > 0) intent.vertical = 1
    const upright = !ON_SAND.has(p.act) && p.act !== 'chair' && body.prone === 0
    const fetch = t.ball ? this.follow(p, t.ball) : undefined
    const clear = upright && !t.ball ? this.stepAside(p) : undefined
    const at = fetch ?? clear ?? t
    const d = hypot(at.x - x, at.z - z)
    // Going after a ball, and back from it, they go round whoever is in the way.
    if (t.ball && d > 0.7 && body.prone === 0) this.head(p, at, 0.9, false)
    else if (d > 0.12 && d < 2 && body.prone === 0) {
      const pace = min(clear ? 0.95 : 0.5, d * (clear ? 3 : 1)) / body.abilities.walkSpeed
      intent.forward = (pace * (-(at.x - x) * sin(intent.yaw) - (at.z - z) * cos(intent.yaw))) / d
      intent.strafe = (pace * ((at.x - x) * cos(intent.yaw) - (at.z - z) * sin(intent.yaw))) / d
    }
    return false
  }

  /** Somewhere to stand while a player who would walk into them goes by. */
  private stepAside(p: Person): Spot | undefined {
    const { x, z } = p.body.position
    for (const g of this.guests) {
      if (p.dodge || g.prone > 0.5 || hypot(g.position.x - x, g.position.z - z) > 6) continue
      const to = aside(x, z, g)
      if (to && this.free(to.x, to.z, 0.3) && this.beach.isOpen(to.x, to.z)) p.dodge = { ...to, until: this.time + 1.8 + p.seed }
    }
    if (p.dodge && this.time > p.dodge.until) p.dodge = undefined
    return p.dodge
  }

  /** Keeps facing the ball, and goes to fetch it once dropped. */
  private follow(p: Person, ball: Ball): Spot | undefined {
    const { intent, body } = p
    const { x, z } = body.position
    const { time } = this
    const mine = ball.to === p.id
    const other = ball.holder === p.id ? ball.to : ball.holder
    const mate = this.people.find((o) => o.id === (other ?? ball.players.find((id) => id !== p.id)))
    const loose = !ball.holder && !ball.flight
    const at = loose ? ball.lies : ball.flight ? ball.flight.end : mate?.body.position
    if (at && hypot(at.x - x, at.z - z) > 0.5) intent.yaw = ball.flight && !mine ? atan2(x - at.x, z - at.z) : mine && ball.flight ? atan2(x - ball.flight.from.x, z - ball.flight.from.z) : atan2(x - at.x, z - at.z)
    p.act = 'stand'
    if (ball.holder !== p.id || p.gesture !== 'throw') this.show(p, mine && ball.flight ? 'ready' : undefined)
    if (!mine || !loose) return undefined
    const d = hypot(ball.lies.x - x, ball.lies.z - z)
    if (d < 0.95) {
      ball.holder = p.id
      ball.to = undefined
      ball.at = time + this.chance.between(1.6, 4)
      return undefined
    }
    return ball.lies
  }

  /** Friends afloat in a loose ring, treading water and talking. */
  private bob(p: Person, t: Task & { kind: 'swim' }, group: Group): void {
    const { body, intent } = p
    const { x, z } = body.position
    const spot = t.points[0]!
    const d = hypot(spot.x - x, spot.z - z)
    if (d > (t.pause ? 1.5 : 0.7)) {
      t.pause = 0
      intent.stroke = 'breaststroke'
      p.act = 'stand'
      this.head(p, spot, 0.55, true)
      return
    }
    // Nonzero once they have arrived.
    t.pause = 1
    intent.yaw = atan2(x - group.x, z - group.z)
    this.speak(p, group)
  }

  private speak(p: Person, group: Group): void {
    const { time, chance } = this
    if (group.speaker === p.id) p.act = 'talk'
    else if (time > p.actUntil || p.act === 'talk' || p.act === 'stand') {
      p.act = chance.weigh({ listen: 6, laugh: 1.2, fidget: p.member.sex === 'man' || p.body.prone > 0 ? 0 : 0.7 })
      p.actUntil = time + (p.act === 'laugh' ? 4 : chance.between(5, 11))
      if (p.act === 'laugh') this.cry('laugh', p)
    }
  }

  private converse(): void {
    const { time, chance } = this
    this.groups = this.groups.filter((g) => g.members.length > 1 && time < g.until)
    for (const g of this.groups) {
      if (time < g.next) continue
      g.speaker = chance.pick(g.members.filter((id) => id !== g.speaker))
      g.next = time + chance.between(3.5, 11)
    }
  }

  /** What someone looks at, and how they take whoever or whatever comes near. */
  private look(p: Person): void {
    const { time, chance, alarm } = this
    const { mind, body } = p
    const { x, z } = body.position
    const t = p.tasks[0]
    const vigil = t?.kind === 'do' && t.vigil
    const still = t?.kind === 'do' || (t?.kind === 'swim' && !!t.group)
    const me: Situation = {
      x, z,
      blind: p.act === 'snorkel' || p.act === 'float' || (body.prone > 0.5 && !still) || (p.act === 'supine' && mind.temper.sleepy > 0.4),
      wet: body.position.y < this.beach.level,
      free: still && !vigil && !p.duty && p.habit === undefined && !(t.kind === 'do' && t.ball),
    }
    if (alarm.threat && (vigil || (p.duty?.stage === 'stand' && alarm.phase === 'alarm') || (p.duty && p.duty.stage !== 'seat'))) {
      const at = this.guest(p.duty?.guest)?.position ?? alarm.threat
      p.gaze = { x: at.x, y: max(this.beach.level, at.y), z: at.z }
      return
    }
    if (p.doing !== 'flee') this.attend(p, me)
    if (p.gaze) return
    if (p.doing === 'guard') {
      const a = body.yaw + 0.8 * sin(time * 0.11 + p.seed * 6)
      p.gaze = { x: x - 40 * sin(a), y: this.beach.level, z: z - 40 * cos(a) }
      return
    }
    const ball = t?.kind === 'do' ? t.ball : undefined
    if (ball) {
      const mate = this.people.find((o) => o.id === (ball.holder === p.id ? ball.to : ball.holder))
      p.gaze = ball.flight ? flying(ball.flight, time + 0.05, { x: 0, y: 0, z: 0 }) : mate ? face(mate.body) : ball.holder ? undefined : ball.lies
      return
    }
    const group = t?.kind === 'do' || t?.kind === 'swim' ? t.group : undefined
    const speaker = group && this.people.find((o) => o.id === (group.speaker === p.id ? group.members.find((m) => m !== p.id) : group.speaker))
    if (speaker && hypot(speaker.body.position.x - x, speaker.body.position.z - z) < 4) {
      // Nobody stares without a break.
      if (group.speaker !== p.id || Math.floor(time / 2.3 + p.seed * 9) % 4) p.gaze = face(speaker.body)
      if (chance.next() < 0.002) this.cry('laugh', speaker)
    }
  }

  private attend(p: Person, me: Situation): void {
    const { time, chance, interests } = this
    const { mind, intent } = p
    const passing = !mind.heed || mind.heed.kind === 'glance'
    for (const g of this.guests) {
      const heed = meet(mind, me, g, time, chance)
      if (heed && passing) mind.heed = heed
    }
    if (!mind.heed) {
      const it = wonder(mind, me, interests, time, chance)
      if (it) {
        mind.heed = watch(mind, it, time, true, me, chance)
        // Whoever finds something good tells their friends.
        if (mind.heed.gesture === 'point') this.tell(p, it)
      }
    }
    const { heed } = mind
    if (!heed || time < heed.from) return
    const guest = this.guest(heed.of)
    const it = guest ? undefined : interests.find((i) => i.id === heed.of)
    if (time > heed.until || (!guest && !it)) {
      if (heed.gesture === p.gesture) this.show(p, undefined)
      mind.heed = undefined
      return
    }
    p.gaze = guest ? face(guest) : { x: it!.x, y: it!.y, z: it!.z }
    if (me.free) {
      if (time < heed.rest) this.show(p, heed.gesture)
      else if (p.gesture === heed.gesture) this.show(p, undefined)
    }
    const upright = !ON_SAND.has(p.act) && p.act !== 'chair' && !p.duty
    const t = p.tasks[0]
    if (!upright || t?.kind !== 'do' || heed.kind === 'glance') return
    const turn = atan2(me.x - p.gaze.x, me.z - p.gaze.z)
    if (heed.kind !== 'watch' || !t.group) {
      if (abs(wrap(turn - intent.yaw)) > 0.7) intent.yaw = turn
    }
    if (heed.kind === 'chat' && !t.group) p.act = mind.temper.bold > 0.45 && time - heed.from < 3.2 ? 'talk' : 'listen'
    if (heed.kind === 'chat') p.actUntil = heed.until
  }

  private tell(p: Person, it: Interest): void {
    const { time, chance } = this
    const { x, z } = p.body.position
    const t = p.tasks[0]
    const group = t && 'group' in t ? t.group : undefined
    for (const o of this.people) {
      if (o === p || o.away || o.duty || o.mind.heed?.kind === 'watch' || PRESSED.has(o.doing)) continue
      const d = hypot(o.body.position.x - x, o.body.position.z - z)
      if (!(group?.members.includes(o.id) || (o.party === p.party && d < 9) || (it.kind === 'leap' && d < 14 && chance.next() < 0.7))) continue
      const still = o.tasks[0]?.kind === 'do' && !o.habit
      o.mind.heed = watch(o.mind, it, time, false, { x: o.body.position.x, z: o.body.position.z, blind: false, wet: o.body.position.y < this.beach.level, free: still }, chance)
    }
  }

  /** Gives idle hands something to do, when nothing else has a claim on them. */
  private occupy(p: Person): void {
    const { time, chance } = this
    const t = p.tasks[0]
    if (p.mind.heed?.gesture && p.gesture === p.mind.heed.gesture) return
    if (t?.kind === 'do' && t.ball) return
    if (t?.kind === 'go' || t?.kind === 'settle') {
      p.habit = undefined
      // A hand over the head in the rain.
      const cover = this.rain > 0.5 && p.body.prone === 0 && p.seed > 0.45 && p.doing !== 'jog'
      if (p.gesture !== 'shout' || time - p.since > 1.6) this.show(p, cover ? 'cover' : undefined)
      return
    }
    if (t?.kind !== 'do' || !t.habits || p.after) {
      p.habit = undefined
      if (p.gesture !== 'shout' || time - p.since > 1.6) this.show(p, undefined)
      return
    }
    if (time > p.habitUntil) {
      const fits: Habits = {}
      const loud = this.alarm.phase === 'alarm'
      for (const k in t.habits) if (k === 'none' || (suits(k as Gesture, p.act) && (k !== 'shout' || loud))) fits[k as Gesture] = t.habits[k as Gesture]!
      const next = chance.weigh(fits as Record<Gesture | 'none', number>)
      p.habit = next === 'none' ? undefined : next
      p.habitUntil = time + (next === 'read' ? chance.between(40, 150) : next === 'lotion' ? chance.between(9, 18) : next === 'shout' ? 1.5 : chance.between(3, t.vigil ? 9 : 14))
      if (next === 'shout') this.cry('shout', p)
    }
    if (p.habit && !suits(p.habit, p.act)) {
      p.habit = undefined
      p.habitUntil = time + chance.between(4, 20)
    }
    this.show(p, p.habit)
  }

  // ---- choosing

  private count(doing: Doing): number {
    return this.people.filter((p) => p.doing === doing && !p.away).length
  }

  private choose(p: Person): void {
    const { chance, time } = this
    if (time > p.party.until && p.doing !== 'leave') {
      this.start(p, 'leave')
      if (p.tasks.length) return
    }
    const { snorkel } = p.member
    const dressed = staysDry(p.member)
    const { temper, energy } = p.mind
    const { bold, sporty, sleepy } = temper
    const inSea = p.body.position.y < this.beach.level
    const { phase, since } = this.alarm
    // After a scare people go back in little by little, the bold ones first.
    const wary = phase === 'calm' ? clamp((time - since) / (90 + 200 * (1 - bold)) - 0.25, 0, 1) : 0
    const dry = this.raining ? 0.15 : 1
    const swims = dressed ? 0 : wary * clamp(energy * 2.2 - 0.5, 0, 1)
    const weights: Record<Choice, number> = {
      rest: p.place ? (inSea ? 4 : 1.6 + 1.6 * sleepy + 2.5 * (1 - energy)) * (this.raining && !p.party.umbrella?.out ? 0.3 : 1) : 0,
      chat: (1.9 + 2 * bold) * dry,
      stroll: 1.1 + (dressed ? 1 : 0),
      jog: (dressed ? 0.3 : 1) * (sporty > 0.55 && energy > 0.5 ? 1.5 * sporty : 0),
      photo: 0.7 * dry,
      catch: energy > 0.35 ? (0.4 + 0.9 * sporty) * dry : 0,
      paddle: 1.3 * swims,
      float: 0.5 * swims,
      bob: 0.8 * swims,
      laps: (0.2 + 0.9 * sporty) * swims,
      snorkel: snorkel && !inSea ? 1.8 * swims : 0,
    }
    for (let k = 0; k < 8 && !p.tasks.length; k++) {
      const next = chance.weigh(weights)
      const again = next === p.doing && next !== 'rest'
      if (!again && this.count(next) < (this.env.lido ? LENGTHS : CAPS)[next]) this.start(p, next)
      weights[next] = 0
    }
    if (!p.tasks.length) this.start(p, p.place ? 'rest' : 'stroll')
  }

  private wear(p: Person, on: boolean): void {
    p.geared = on
    if (p.place?.gear) p.place.gear.out = !on
  }

  /** Lines up the tasks for an activity. Leaves none if it is not possible now. */
  private start(p: Person, doing: Doing): void {
    const { chance, beach, time } = this
    const from = p.body.position
    const { place, member, mind } = p
    if (staysDry(member) && (SEAGOING.has(doing) || doing === 'jog')) return
    /** People who could be asked along: friends first, then neighbours. */
    const company = (most: number, swimmers: boolean) => {
      const free = (o: Person) => o !== p && !o.away && !o.duty && !o.geared && o.body.prone === 0 && o.body.position.y > this.beach.level + DRY && !(swimmers && (staysDry(o.member) || o.mind.energy < 0.4)) && (!o.tasks.length || time === 0 || (o.tasks[0]!.kind === 'do' && o.doing === 'rest' && o.party === p.party))
      const own = p.party.members.filter(free)
      return (own.length ? own : this.people.filter((o) => free(o) && hypot(o.party.x - p.party.x, o.party.z - p.party.z) < 18)).slice(0, most)
    }
    /** Sends several people off together. */
    const together = (all: readonly Person[], tasks: (o: Person, i: number) => Task[]) => all.forEach((o, i) => {
      o.doing = doing
      o.after = undefined
      o.tasks = tasks(o, i)
    })
    const fromHere = (list: readonly Spot[]) => {
      const free = list.filter((s) => this.people.every((o) => o === p || o.away || (hypot(o.body.position.x - s.x, o.body.position.z - s.z) > 2.6 && !headedFor(o, s))))
      return free.length ? free[Math.floor(chance.next() ** 1.6 * free.length)] : undefined
    }
    const lasts = (a: number, b: number) => chance.between(a, b)
    // Gear goes back to the towel before anything else is done.
    const home: Task[] = place ? this.goHome(place) : []
    if (p.geared && doing !== 'snorkel' && doing !== 'rest' && doing !== 'leave') return
    if (doing !== 'snorkel' && p.geared && doing === 'leave') this.wear(p, false)
    switch (doing) {
      case 'rest': {
        if (!place) return
        const acts: Act[] = place.chair ? ['chair'] : member.dressed ? ['knees', 'back', 'cross'] : ['knees', 'back', 'cross', 'supine', 'supine', 'prone', 'prone']
        p.tasks = [...home, ...(p.geared ? [{ kind: 'wear', on: false } as const] : []), { kind: 'do', acts, x: place.x, z: place.z, yaw: place.yaw, lasts: lasts(90, 320) * (0.7 + 0.7 * mind.temper.sleepy), habits: { none: 4, read: p.seed * 4, film: 0.7, lotion: member.dressed ? 0.1 : 0.9 } }]
        break
      }
      case 'chat': {
        const friends = company(1 + Math.floor(chance.next() * 3), false)
        if (!friends.length) return
        const base = p.party
        // Now and then they wade in and talk there.
        const wade = [p, ...friends].every((o) => !staysDry(o.member)) && this.alarm.phase === 'calm' && !this.raining && chance.next() < 0.3 ? fromHere(this.waist) : undefined
        const spot = wade ?? beach
          .find(base, (h, d, s) => h > 0.5 && d > 2.5 && hypot(s.x - base.x, s.z - base.z) < 14 && !this.inTheWay(s.x, s.z, 2.5))
          .find((s) => this.free(s.x, s.z, 1.5) && this.groups.every((g) => hypot(g.x - s.x, g.z - s.z) > 4))
        if (!spot) return
        const all = [p, ...friends]
        const group: Group = { ...spot, members: all.map((o) => o.id), speaker: p.id, next: time + 4, until: time + lasts(60, 190) }
        this.groups.push(group)
        const turn = chance.between(0, 6)
        together(all, (_, i) => {
          const a = turn + (i / all.length) * 2 * PI + chance.between(-0.2, 0.2)
          const r = all.length === 2 ? 0.56 : 0.5 + all.length * 0.11
          const x = spot.x + r * sin(a)
          const z = spot.z + r * cos(a)
          return [{ kind: 'go', x, z, near: 0.45 }, { kind: 'settle', x, z, yaw: a }, { kind: 'do', acts: ['stand'], x, z, yaw: a, lasts: 0, group }]
        })
        return
      }
      case 'bob': {
        const friends = company(1 + Math.floor(chance.next() * 2), true)
        const s = friends.length ? fromHere(this.calm) : undefined
        if (!s) return
        const all = [p, ...friends]
        const group: Group = { ...s, members: all.map((o) => o.id), speaker: p.id, next: time + 4, until: time + lasts(90, 220) }
        this.groups.push(group)
        const turn = chance.between(0, 6)
        together(all, (o, i) => {
          const a = turn + (i / all.length) * 2 * PI
          const at = { x: s.x + 0.85 * sin(a), z: s.z + 0.85 * cos(a) }
          return [...this.ready(o), { kind: 'go', ...at, near: 2 }, { kind: 'swim', points: [at], act: 'stand', lasts: 0, next: 0, pause: 0, group }]
        })
        return
      }
      case 'catch': {
        if (this.games.length > 1 || this.env.ice) return
        const friends = company(1 + Math.floor(chance.next() * 1.6), false)
        if (!friends.length) return
        const all = [p, ...friends]
        const r = all.length === 2 ? 2.7 : 2.3
        const ring = (s: Spot, turn: number) => all.map((_, i) => ({ x: s.x + r * sin(turn + (i / all.length) * 2 * PI), z: s.z + r * cos(turn + (i / all.length) * 2 * PI) }))
        const wet = all.every((o) => !staysDry(o.member)) && this.alarm.phase === 'calm' && !this.raining && chance.next() < 0.5
        const turn = chance.between(0, 6)
        const room = (s: Spot) => hypot(s.x - from.x, s.z - from.z) < 45 && !this.inTheWay(s.x, s.z, 5) && this.people.every((o) => all.includes(o) || o.away || hypot(o.body.position.x - s.x, o.body.position.z - s.z) > 4.5)
          && ring(s, turn).every((o) => beach.isOpen(o.x, o.z) && this.free(o.x, o.z, 1.2) && (wet ? beach.heightAt(o.x, o.z) > -1 : beach.heightAt(o.x, o.z) > 0.1))
        const near = (wet ? this.waist : this.firm).filter(room)
        if (!near.length) return
        const s = near[Math.floor(chance.next() * near.length)]!
        const ball = createBall(all.map((o) => o.id), time + 2, chance)
        const until = time + lasts(70, 200)
        this.games.push({ ...s, ball, until })
        const places = ring(s, turn)
        together(all, (_, i) => [{ kind: 'go', ...places[i]!, near: 0.5 }, { kind: 'do', acts: ['stand'], ...places[i]!, yaw: turn + (i / all.length) * 2 * PI, lasts: until - time, until, ball }])
        return
      }
      case 'photo': {
        const s = fromHere(this.firm.filter((o) => hypot(o.x - from.x, o.z - from.z) < 40 && !this.inTheWay(o.x, o.z, 3)))
        if (!s) return
        const [friend] = chance.next() < 0.6 ? company(1, false) : []
        const yaw = beach.seaward(s.x, s.z) + chance.between(-0.6, 0.6)
        const stay = lasts(18, 45)
        const poser = { x: s.x - 2.3 * sin(yaw), z: s.z - 2.3 * cos(yaw) }
        if (friend && beach.heightAt(poser.x, poser.z) > -0.3) {
          friend.doing = 'photo'
          friend.after = undefined
          friend.tasks = [{ kind: 'go', ...poser, near: 0.5 }, { kind: 'do', acts: ['stand', 'laugh', 'wave'], ...poser, yaw: yaw + PI, lasts: stay }]
        }
        p.tasks = [{ kind: 'go', ...s, near: 0.5 }, { kind: 'do', acts: ['stand'], ...s, yaw, lasts: stay, habits: { film: 4, none: 1, shade: 0.5 } }]
        break
      }
      case 'jog':
      case 'stroll': {
        // Along the firm sand by the water, there and perhaps back.
        const side = chance.next() < 0.5 ? 1 : -1
        const yaw = beach.seaward(from.x, from.z)
        const ahead = (s: Spot) => side * ((s.x - from.x) * cos(yaw) - (s.z - from.z) * sin(yaw))
        const strip = beach.find(from, (h, d, s) => h > DRY + 0.05 && d > 1 && d < 5 && ahead(s) > 14 && ahead(s) < 75)
        if (!strip.length) return
        p.tasks = []
        let last = -99
        for (const s of strip) {
          if (ahead(s) < last + 14) continue
          last = ahead(s)
          p.tasks.push({ kind: 'go', x: s.x, z: s.z, near: 1.2, ...(doing === 'jog' ? { gait: 'jog' } : {}) })
          if (doing === 'stroll' && chance.next() < 0.25) p.tasks.push({ kind: 'do', acts: ['stand', 'fidget'], x: s.x + 0.7 * sin(this.people.indexOf(p) * 2.4), z: s.z + 0.7 * cos(this.people.indexOf(p) * 2.4), yaw: beach.seaward(s.x, s.z), lasts: lasts(5, 16), habits: { none: 3, shade: 1, film: 0.6 } })
        }
        // There and back again, and then a moment to breathe.
        if (doing === 'jog' && last > 20) {
          const back = p.tasks.slice(0, -1).reverse().map((t) => ({ ...(t as Task & { kind: 'go' }) }))
          p.tasks.push(...back)
          if (chance.next() < 0.5) p.tasks.push(...p.tasks.slice(0, back.length + 1).map((t) => ({ ...(t as Task & { kind: 'go' }) })))
          const end = p.tasks.at(-1) as Spot
          p.tasks.push({ kind: 'do', acts: ['stand', 'fidget'], x: end.x, z: end.z, yaw: beach.seaward(end.x, end.z), lasts: lasts(12, 30) })
        }
        break
      }
      case 'paddle': {
        const s = fromHere(this.waist)
        if (!s) return
        // Arriving, people turn to the horizon or back to the beach.
        const yaw = beach.seaward(s.x, s.z) + (chance.next() < 0.6 ? chance.between(-0.9, 0.9) : PI)
        p.tasks = [...this.ready(p), { kind: 'go', ...s, near: 0.8 }, { kind: 'do', acts: ['stand', 'stand', 'fidget'], ...s, yaw, lasts: lasts(45, 150), habits: { none: 4, shade: 1 } }]
        break
      }
      case 'float': {
        const s = fromHere(this.calm)
        if (!s) return
        p.tasks = [{ kind: 'go', ...s, near: 2 }, { kind: 'swim', points: [s], act: 'float', lasts: lasts(50, 130), next: 0, pause: 0 }]
        break
      }
      case 'laps': {
        const free = this.lanes.filter(([a]) => !this.people.some((o) => o !== p && headedFor(o, a)))
        if (!free.length) return
        const [a, b] = chance.pick(free)
        const friend = chance.next() < 0.45 ? company(1, true)[0] : undefined
        const way = atan2(b.x - a.x, b.z - a.z)
        const stay = lasts(90, 240)
        together(friend ? [p, friend] : [p], (o, i) => {
          // Side by side, an easy reach apart.
          const off = { x: 1.7 * i * cos(way), z: -1.7 * i * sin(way) }
          const points = [a, b].map((s) => ({ x: s.x + off.x, z: s.z + off.z }))
          return [...this.ready(o), { kind: 'go', ...points[0]!, near: 2.5 }, { kind: 'swim', points, act: 'stand', lasts: stay, next: 1, pause: 0, ...(friend ? { with: (i ? p : friend).id } : {}) }]
        })
        return
      }
      case 'snorkel': {
        const s = fromHere(this.reef)
        if (!s || !place) return
        const points = [s]
        const around = beach.find(s, (h, d) => h < -1.25 && d < -12).filter((o) => hypot(o.x - s.x, o.z - s.z) < 16)
        while (points.length < 7 && around.length) points.push(chance.pick(around))
        p.tasks = [...home, { kind: 'do', acts: ['knees'], x: place.x, z: place.z, yaw: place.yaw, lasts: 7 }, { kind: 'wear', on: true }, { kind: 'go', ...s, near: 3 }, { kind: 'swim', points, act: 'snorkel', lasts: lasts(110, 320), next: 0, pause: 0 }]
        break
      }
      case 'leave': {
        const gate = this.gate(from)
        if (!gate) return
        p.tasks = [...home, { kind: 'pack', out: false, until: 0 }, { kind: 'go', ...gate, near: 1.5 }, { kind: 'away', until: time + lasts(90, 260) }, ...home, { kind: 'pack', out: true, until: 0 }]
        break
      }
      case 'shelter': {
        const u = p.party.umbrella
        if (!u || !place) return
        const i = p.party.members.indexOf(p)
        const a = place.yaw + PI + ((i + 0.5) / p.party.members.length - 0.5) * 4.4
        const s = { x: u.x + 0.66 * sin(a), z: u.z + 0.66 * cos(a) }
        p.tasks = [{ kind: 'go', ...s, near: 0.5 }, { kind: 'raise', prop: u, until: 0 }, { kind: 'settle', ...s, yaw: place.yaw }, { kind: 'do', acts: member.dressed ? ['stand', 'cross'] : ['cross', 'knees'], ...s, yaw: place.yaw, lasts: lasts(40, 90), habits: { none: 4, film: 1 } }]
        break
      }
      default:
        return
    }
    p.doing = doing
  }

  /** Some put on sunscreen before they go in. */
  private ready(p: Person): Task[] {
    const { place, seed } = p
    if (!place || this.time === 0 || (seed * 7 + this.time / 97) % 1 > 0.35 || p.body.position.y < this.beach.level + DRY) return []
    const { x, z } = p.body.position
    return [{ kind: 'do', acts: ['stand'], x, z, yaw: p.body.yaw + 0.4, lasts: 11, habits: { lotion: 1 } }]
  }

  /** Walks up to the foot of the towel, or the front of the chair, and gets onto it. */
  private goHome(place: Place): Task[] {
    const out = place.chair ? 0.75 : 1.25
    const x = place.x - out * sin(place.yaw)
    const z = place.z - out * cos(place.yaw)
    return [{ kind: 'go', x, z, near: 0.35 }, { kind: 'settle', x: place.x, z: place.z, yaw: place.yaw }]
  }
}

const isUmbrella = (of: unknown) => (of as Partial<Prop>).kind === 'umbrella'
const stands = (of: unknown) => typeof of === 'object' && isUmbrella(of) && (of as Prop).out

/** In the water, where a swimmer at the surface may ride above its mean level. */
const immersed = ({ mode, position }: Readonly<Swimmer>, level: number) => mode === 'surface' || mode === 'underwater' || position.y < level - 0.3

/** Where to look to meet someone's eyes. */
const face = ({ position: { x, y, z }, prone, height }: Readonly<Swimmer>) => ({ x, y: y + (prone > 0.5 ? 0.15 : 0.92 * height), z })

/** Whether the hands are free for it in this position. */
const suits = (gesture: Gesture, act: Act) =>
  gesture === 'read' ? act === 'prone' || act === 'supine' || act === 'chair' || act === 'cross'
  : gesture === 'lotion' ? act === 'cross' || act === 'knees' || act === 'stand' || act === 'chair'
  : act !== 'prone' && act !== 'back' && act !== 'supine'

const TURNS = [0, -0.25, 0.25, -0.5, 0.5, -0.8, 0.8, -1.15, 1.15, -1.6, 1.6, -2.2, 2.2]
const PACES = [1, 0.5, 0]
/** A steady run as a share of a sprint. */
const JOG = 0.66
/** Given up when the strength runs out. */
const TIRING: ReadonlySet<Doing> = new Set<Doing>(['laps', 'snorkel', 'bob', 'jog', 'catch'])
const LOOK = [0.25, 0.6, 1.1, 1.7, 2.4]

function headedFor(p: Person, s: Spot, room = 2.6): boolean {
  return p.tasks.some((t) => (t.kind === 'go' && hypot(t.x - s.x, t.z - s.z) < room) || (t.kind === 'swim' && hypot(t.points[0]!.x - s.x, t.points[0]!.z - s.z) < 6))
}

/** Metres from a point to the surface of something. */
export function gap(h: Hazard, x: number, z: number): number {
  return gapMoving(h, x, z, 0)
}

function gapMoving(h: Hazard, x: number, z: number, t: number): number {
  const px = x - h.ax - h.vx * t
  const pz = z - h.az - h.vz * t
  const dx = h.bx - h.ax
  const dz = h.bz - h.az
  const l = dx * dx + dz * dz
  const s = l > 0 ? clamp((px * dx + pz * dz) / l, 0, 1) : 0
  return hypot(px - s * dx, pz - s * dz) - h.r
}

function outOf(h: Hazard, x: number, z: number): Spot {
  const dx = h.bx - h.ax
  const dz = h.bz - h.az
  const l = dx * dx + dz * dz
  const s = l > 0 ? clamp(((x - h.ax) * dx + (z - h.az) * dz) / l, 0, 1) : 0
  const ox = x - h.ax - s * dx
  const oz = z - h.az - s * dz
  const d = hypot(ox, oz)
  return d > 1e-4 ? { x: ox / d, z: oz / d } : { x: 1, z: 0 }
}

const LYING: ReadonlySet<Act> = new Set<Act>(['supine', 'prone', 'back'])

/** The ground a person takes up. */
export function hazardOf(p: Person, out?: Hazard): Hazard {
  const h = hazardOfBody(p.body, out)
  h.of = p
  if (p.body.prone < 0.5 && ON_SAND.has(p.act)) {
    const long = LYING.has(p.act) ? 0.75 : 0.35
    const back = p.act === 'back' || !LYING.has(p.act) ? 0.1 : long
    const { x, z } = p.body.position
    const fx = -sin(p.body.yaw)
    const fz = -cos(p.body.yaw)
    Object.assign(h, { ax: x + fx * long, az: z + fz * long, bx: x - fx * back, bz: z - fz * back, r: 0.27 })
  }
  return h
}

function hazardOfBody(s: Readonly<Swimmer>, out?: Hazard): Hazard {
  const { x, z } = s.position
  const long = 0.7 * s.prone
  const fx = -sin(s.yaw) * long
  const fz = -cos(s.yaw) * long
  const h = out ?? ({} as Hazard)
  return Object.assign(h, { ax: x + fx, az: z + fz, bx: x - fx, bz: z - fz, r: 0.27, vx: s.velocity.x, vz: s.velocity.z, of: s })
}

/** Lowest and highest point of a body. */
function span(s: Readonly<Swimmer>): [number, number] {
  const { y } = s.position
  return s.prone > 0.5 ? [y - 0.3, y + 0.3] : [y, y + s.height]
}

const SWIM_ROOM = 0.85

/** Two people standing too close step apart. */
function part(p: Person, o: Person): void {
  const a = p.body.position
  const b = o.body.position
  const dx = b.x - a.x
  if (abs(dx) >= SWIM_ROOM) return
  if (ON_SAND.has(p.act) || ON_SAND.has(o.act) || p.act === 'chair' || o.act === 'chair') return
  const swims = p.body.prone > 0.5 && o.body.prone > 0.5
  const room = swims ? SWIM_ROOM : 0.52
  const dz = b.z - a.z
  const d = hypot(dx, dz)
  if (d >= room || d < 1e-5) return
  const push = (min(0.9, (room - d) * 6) * TICK) / d / 2
  a.x -= dx * push
  a.z -= dz * push
  b.x += dx * push
  b.z += dz * push
}
