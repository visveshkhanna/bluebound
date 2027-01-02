import { AFLOAT } from '../sim/step'
import { coming, createComing, lineup, RIDEABLE, surferIntent, takeBoard, type Aim } from '../sim/surf'
import type { Environment, Swimmer, World } from '../sim/types'
import { bearings, RETREAT, type Break } from '../sim/waves'
import type { Spot } from './beach'
import { staysDry, type Member } from './cast'
import { Chance } from './chance'
import type { Crowd, Person } from './crowd'

const { PI, sin, cos, hypot, min, max, atan2, floor } = Math

/** Waves further than this from the beach, in metres, are left to other beaches. */
const FAR = 700
/** Each surfer looks round after this many ticks, and when riding after every one. */
const THINK = 6
/** Nobody comes or goes nearer to a player than this. */
const OUT_OF_SIGHT = 62
/** Metres between the player's place and the first of the others, then within a pair and between pairs. */
const ROOM = 11
const PAIR = 3.6
const APART = 7.5
/** Rain from 0 to 1 that ends a session, and how many seconds of it. */
const DOWNPOUR = 0.75
const SOAKED = 40

/** What someone in the line-up has in mind. */
export interface Surf {
  board: string
  skill: number
  seat: Spot
  /** `out` is at the seat or on the way there, `in` on the way to the beach, and `ashore` there with the board. */
  stage: 'out' | 'in' | 'ashore'
  /** Goes for the wave that is coming, or rides it. */
  goes: boolean
  /** Paddles round the end of the wave instead of through it. */
  round: boolean
  /** World time at which they last had a wave. */
  rode: number
  /** Has heard an alarm, and waits for the all-clear. */
  afraid: boolean
}

/** Who leaves the sand to those who like it, fittest first. */
export function surfersOf(cast: readonly Member[], entry: Spot, env: Environment, seed: number): Member[] {
  const spot = env.sea.field?.peel?.spot
  if (!spot || hypot(spot.from[0] - entry.x, spot.from[1] - entry.z) > FAR) return []
  const keen = (m: Member) => m.age + 1.5 * max(0, m.full) + 0.4 * Number(m.chair) + 0.3 * Number(m.snorkel) + 0.25 * Number(m.trunks === 'short' && m.sex === 'man')
  return cast.filter((m) => !staysDry(m) && !m.guard).sort((a, b) => keen(a) - keen(b)).slice(0, 3 + floor(new Chance(seed ^ 0x5a2f).next() * 4))
}

/** The other surfers. They wait together, take turns, give way to a player and go in when it is time. */
export class Lineup {
  private readonly people: Person[] = []
  private readonly chance: Chance
  /** The end of the wave, where one can paddle out without getting wet. */
  private readonly channel: Spot
  private readonly landing: Spot
  /** Where they come from and go to, out of sight if the beach allows. */
  private readonly gate: Spot
  private readonly way: ReturnType<typeof bearings>
  /** World time from which somebody may take the next wave. */
  private free: number
  private hooted = -Infinity
  private wetSince: number | undefined
  private readonly wave = createComing()
  private readonly aim: Aim = { x: 0, z: 0, takes: false, home: false }

  constructor(private readonly crowd: Crowd, private readonly env: Environment, private readonly spot: Break, seed: number, gates: readonly Spot[]) {
    const way = (this.way = bearings(spot))
    this.chance = new Chance(seed ^ 0x3b1d)
    const out = 12 + 2 * spot.height
    const beyond = (d: number): Spot => ({ x: spot.to[0] + way.lx * 16 - way.nx * d, z: spot.to[1] + way.lz * 16 - way.nz * d })
    let d = out
    while (d < 90 && env.terrain.heightAt(beyond(d).x, beyond(d).z) > env.sea.level - 1.7) d += 4
    this.channel = beyond(d)
    this.landing = this.land()
    this.free = this.chance.between(6, 24)
    const near = (s: Spot) => hypot(s.x - this.landing.x, s.z - this.landing.z)
    this.gate = [...gates].filter((g) => near(g) < 150).sort((a, b) => near(a) - near(b))[0] ?? this.landing
  }

  /** The nearest sand to the end of the wave that can be reached in a straight line. */
  private land(): Spot {
    const { channel, env: { terrain, bounds, sea: { level } }, crowd } = this
    const far = (s: Spot) => hypot(s.x - channel.x, s.z - channel.z)
    const clear = (s: Spot) => {
      const d = far(s)
      let wet = true
      for (let t = 0; t < d; t += 4) {
        const h = terrain.heightAt(channel.x + ((s.x - channel.x) * t) / d, channel.z + ((s.z - channel.z) * t) / d) - level
        // Once out of the water, they stay out.
        if (wet && h > -0.4) wet = false
        else if (!wet && h < -0.7) return false
      }
      return true
    }
    const { entry } = crowd
    const beside = crowd.beach.find(entry, (h, d, s) => h > 0.7 && d > 2 && d < 8 && hypot(s.x - entry.x, s.z - entry.z) > 14 && hypot(s.x - entry.x, s.z - entry.z) < 70)
    const here = beside.filter((s) => far(s) < 420 && clear(s)).sort((a, b) => far(a) - far(b))[0]
    if (here) return here
    for (let r = 20; r < 600; r += 8) {
      for (let k = 0; k < 48; k++) {
        const s = { x: channel.x + r * sin((k * PI) / 24), z: channel.z + r * cos((k * PI) / 24) }
        const h = terrain.heightAt(s.x, s.z) - level
        if (h > 0.5 && h < min(1.6, bounds.maxLandHeight - level) && clear(s)) return s
      }
    }
    return channel
  }

  /** Adds someone, who starts at their place in the water. */
  join(p: Person): void {
    const n = this.people.push(p) - 1
    const { way, spot, chance } = this
    const along = ROOM + floor(n / 2) * (PAIR + APART) + (n % 2) * PAIR + chance.between(-0.5, 0.5)
    const at = lineup(spot, undefined, this.env.sea.level)
    const back = chance.between(1.5, 4)
    const big = spot.height > 4
    const list = big ? ['gun'] : spot.height > 1.6 ? ['shortboard', 'longboard', 'shortboard', 'longboard', 'softtop'] : ['longboard', 'softtop', 'longboard', 'shortboard']
    p.surf = {
      board: list[n % list.length]!, skill: chance.between(0.6, 0.95),
      seat: { x: at.x + way.lx * along - way.nx * back, z: at.z + way.lz * along - way.nz * back },
      stage: 'out', goes: false, round: false, rode: -n, afraid: false,
    }
    p.doing = 'surf'
    this.place(p, p.surf)
  }

  private place(p: Person, surf: Surf): void {
    const { body } = p
    const yaw = atan2(this.way.nx, this.way.nz) + this.chance.between(-0.6, 0.6)
    const floor = this.env.terrain.heightAt(surf.seat.x, surf.seat.z)
    const afloat = this.env.sea.level - floor > AFLOAT * body.height
    Object.assign(body.position, { x: surf.seat.x, y: afloat ? this.env.sea.level : floor, z: surf.seat.z })
    Object.assign(body, { yaw, prone: Number(afloat), mode: afloat ? 'surface' : 'wade', grounded: !afloat })
    Object.assign(surf, { stage: 'out', goes: false, round: false })
    p.intent.yaw = yaw
    p.away = false
    takeBoard(body, surf.board, { demand: 1, skill: surf.skill, stance: p.seed < 0.3 ? 'goofy' : 'regular', time: this.crowd.now })
  }

  /** Whether the sea is no place to be for someone. */
  private closed(p: Person, hour: number): boolean {
    const { crowd } = this
    const soaked = this.wetSince !== undefined && crowd.now - this.wetSince > SOAKED * (1 + p.seed)
    return soaked || hour >= 18 + 0.6 * p.seed || hour < 6 + 0.5 * p.seed || p.surf!.afraid
  }

  private watched(at: Spot, guests: readonly Swimmer[], within = OUT_OF_SIGHT): boolean {
    return guests.some(({ position }) => hypot(position.x - at.x, position.z - at.z) < within)
  }

  /** Before anyone decides anything. `jumped` is set when the clock was turned. */
  begin(world: World, guests: readonly Swimmer[], jumped: boolean): void {
    const { crowd, people } = this
    if (crowd.rain > DOWNPOUR) this.wetSince ??= world.time
    else this.wetSince = undefined
    if (jumped) {
      for (const p of people) {
        const surf = p.surf!
        const closed = this.closed(p, world.day.hour)
        if (closed && !p.away && !this.watched(p.body.position, guests)) p.away = true
        else if (!closed && p.away && !this.watched(surf.seat, guests)) this.place(p, surf)
      }
    }
    if (world.tick % 30 === 0) this.cheer(world, guests)
  }

  /** Decides what one of them does, and writes it into their intent. */
  think(p: Person, world: World, guests: readonly Swimmer[], turn: number): void {
    const { crowd, env, aim } = this
    const surf = p.surf!
    const { body, intent } = p
    const { time } = world
    if (p.alert !== undefined && time > p.alert) {
      p.alert = undefined
      surf.afraid = crowd.alarm.phase === 'alarm'
    }
    if (surf.afraid && crowd.alarm.phase === 'calm') surf.afraid = false
    const closed = this.closed(p, world.day.hour)
    if (p.away) {
      if (!closed && world.tick % 60 === turn && !this.watched(this.gate, guests, 30)) this.arrive(p, surf)
      return
    }
    const r = body.ride
    if (!r) return
    const riding = r.phase === 'stand' || r.phase === 'popup' || r.caught
    if (!riding && !surf.goes && (world.tick + turn) % THINK !== 0) return

    intent.forward = intent.strafe = intent.vertical = 0
    intent.fast = false
    if (surf.goes && !riding && r.done && r.done.ended > surf.rode) this.finish(surf, time)
    if (closed && surf.stage === 'out' && !riding) Object.assign(surf, { stage: 'in', goes: false })
    if (!closed && surf.stage !== 'out') Object.assign(surf, { stage: 'out', round: true })
    this.look(p, surf, world, guests)
    if (r.phase === 'carry') return this.walk(p, surf, guests)

    if (surf.stage === 'out') this.choose(p, surf, world, guests, riding)
    const to = surf.stage === 'in' ? this.landing : surf.round ? this.channel : surf.seat
    // The way along the line-up keeps clear of where the waves break.
    const wide = surf.stage === 'out' ? min(10, 0.35 * max(0, hypot(to.x - body.position.x, to.z - body.position.z) - 6)) : 0
    Object.assign(aim, { x: to.x - wide * this.way.nx, z: to.z - wide * this.way.nz, takes: surf.goes, home: surf.stage === 'in' })
    if (surf.stage === 'out' && !riding) this.route(p, surf)
    Object.assign(intent, surferIntent(body, world, env, 1, p.seed, aim))
    if (surf.stage === 'in') intent.fast = surf.afraid
    // Nobody shares a wave with a player who was there first.
    if (r.phase === 'stand' && this.yields(p, guests)) intent.vertical = world.tick % 8 < 4 ? 1 : 0
  }

  private finish(surf: Surf, time: number): void {
    surf.goes = false
    surf.round = true
    surf.rode = time
  }

  private arrive(p: Person, surf: Surf): void {
    const { body } = p
    const { gate, landing } = this
    Object.assign(body.position, { x: gate.x, z: gate.z, y: this.env.terrain.heightAt(gate.x, gate.z) })
    Object.assign(body, { mode: 'walk', prone: 0, grounded: true, yaw: atan2(gate.x - landing.x, gate.z - landing.z) })
    Object.assign(surf, { stage: 'out', goes: false, round: true })
    p.away = false
    takeBoard(body, surf.board, { demand: 1, skill: surf.skill, stance: p.seed < 0.3 ? 'goofy' : 'regular', time: this.crowd.now })
  }

  /** Once round the end of the wave, or outside it, the way to the seat is open. */
  private route(p: Person, surf: Surf): void {
    const { way, spot, channel } = this
    const { x, z } = p.body.position
    const px = x - spot.from[0], pz = z - spot.from[1]
    const turn = way.nx * way.lz - way.nz * way.lx
    const past = (px * way.lz - pz * way.lx) / turn - this.env.sea.level * RETREAT
    if (past > 9 + 2 * spot.height) surf.round = true
    else if (past < -3 || hypot(x - channel.x, z - channel.z) < 10) surf.round = false
  }

  /** On foot with the board under an arm. */
  private walk(p: Person, surf: Surf, guests: readonly Swimmer[]): void {
    const { crowd, landing, gate, channel } = this
    const { x, z } = p.body.position
    const to = (s: Spot) => hypot(s.x - x, s.z - z)
    if (surf.stage === 'out') {
      const dry = this.env.terrain.heightAt(x, z) > this.env.sea.level + 0.3
      return crowd.steer(p, dry && to(landing) > 6 && to(channel) > hypot(channel.x - landing.x, channel.z - landing.z) ? landing : channel)
    }
    if (surf.stage === 'in') {
      if (to(landing) > 2.5) return crowd.steer(p, landing)
      surf.stage = 'ashore'
    }
    // After an alarm they stand and watch the water. Otherwise it is time to go home.
    if (surf.afraid && crowd.alarm.phase !== 'calm') {
      const { x: u, z: v } = crowd.alarm.threat ?? channel
      p.intent.yaw = atan2(x - u, z - v)
      return
    }
    if (to(gate) > 3) return crowd.steer(p, gate)
    if (!this.watched(p.body.position, guests, gate === landing ? OUT_OF_SIGHT : 30)) p.away = true
  }

  /** Whether to go for the next wave. */
  private choose(p: Person, surf: Surf, world: World, guests: readonly Swimmer[], riding: boolean): void {
    if (riding) return
    const { env, wave, people } = this
    const { body } = p
    const { x, z } = body.position
    const { time } = world
    if (!coming(env, x, z, time, wave)) return
    if (surf.goes) {
      // Missed it, or someone else has it.
      if (wave.seconds > 4.5 || this.yields(p, guests)) Object.assign(surf, { goes: false, rode: wave.seconds > 4.5 ? time : surf.rode })
      return
    }
    if (time < this.free || surf.round || wave.seconds > 3.3 || wave.seconds < 2.4 || wave.share < RIDEABLE) return
    const ready = (o: Person) => !o.away && o.surf!.stage === 'out' && !o.surf!.round && !o.surf!.goes && hypot(o.body.position.x - o.surf!.seat.x, o.body.position.z - o.surf!.seat.z) < 7
    if (!ready(p) || people.some((o) => o !== p && ready(o) && o.surf!.rode < surf.rode) || this.yields(p, guests)) return
    surf.goes = true
    // A player in the line-up gets the larger part of the waves.
    this.free = time + (guests.some((g) => g.ride && hypot(g.position.x - x, g.position.z - z) < 90) ? this.chance.between(32, 60) : this.chance.between(14, 34))
  }

  /** Whether a player near by has the wave, or paddles for it. */
  private yields(p: Person, guests: readonly Swimmer[]): boolean {
    const { way } = this
    const { x, z } = p.body.position
    return guests.some((g) => {
      const { ride, position, yaw } = g
      if (!ride || hypot(position.x - x, position.z - z) > 65) return false
      if (ride.phase === 'stand' || ride.phase === 'popup') return true
      return ride.phase === 'paddle' && g.effort > 0.25 && -sin(yaw) * way.nx - cos(yaw) * way.nz > 0.5
    })
  }

  /** Good rides are noticed. */
  private cheer(world: World, guests: readonly Swimmer[]): void {
    const { crowd, people, chance } = this
    const { time } = world
    if (time < this.hooted + 12) return
    const up = (s: Swimmer) => s.ride?.phase === 'stand' && time - s.ride.since > 1 && time - s.ride.since < 6
    const star = guests.find(up) ?? people.find((p) => !p.away && up(p.body))?.body
    if (!star) return
    this.hooted = time
    const near = people.filter((p) => !p.away && p.body !== star && p.body.ride?.phase === 'paddle' && hypot(p.body.position.x - star.position.x, p.body.position.z - star.position.z) < 75)
    if (near.length && chance.next() < (guests.includes(star) ? 0.75 : 0.3)) crowd.cry('hoot', chance.pick(near))
  }

  /** At whoever rides, at the waves to come, and at whoever sits next to them. */
  private look(p: Person, surf: Surf, world: World, guests: readonly Swimmer[]): void {
    const { body } = p
    const { x, z } = body.position
    p.gaze = undefined
    if (body.ride!.phase !== 'paddle' || body.ride!.sit < 0.5) return
    const near = (s: Swimmer) => s !== body && s.ride?.phase === 'stand' && hypot(s.position.x - x, s.position.z - z) < 80
    const star = guests.find(near) ?? this.people.find((o) => !o.away && near(o.body))?.body
    if (star) {
      p.gaze = { x: star.position.x, y: star.position.y + 1.2, z: star.position.z }
      return
    }
    const beat = floor(world.time / 3.1 + p.seed * 9) % 5
    const mate = beat < 2 && this.people.find((o) => o !== p && !o.away && o.surf!.stage === surf.stage && hypot(o.body.position.x - x, o.body.position.z - z) < 7)
    if (mate) {
      p.gaze = { x: mate.body.position.x, y: mate.body.position.y + 0.75, z: mate.body.position.z }
      if (this.chance.next() < 0.0007) this.crowd.cry('laugh', p)
    } else if (beat > 2) p.gaze = { x: x - 60 * this.way.nx, y: this.env.sea.level + 0.5, z: z - 60 * this.way.nz }
  }
}
