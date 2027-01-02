import { staysDry } from './cast'
import type { Swimmer } from '../sim/types'
import { TICK } from '../sim/types'
import type { Crowd, Person, Prop } from './crowd'

const { hypot, sin, cos, atan2, max, min } = Math
const wrap = (a: number) => atan2(sin(a), cos(a))

/** Someone whose job, for now, is to keep others safe. */
export interface Duty {
  wildlife?: { x: number; y: number; z: number }
  stage: 'seat' | 'stand' | 'down' | 'out' | 'beside' | 'back' | 'up'
  since: number
  /** Id of the swimmer in trouble. */
  guest: string | undefined
  /** World time at which the trouble began. */
  called: number
  /** Metres along the way from the seat to the sand. */
  along: number
  /** World time of the next signal from the tower. */
  next: number
}

export const createDuty = (stage: Duty['stage'] = 'seat', guest?: string, called = 0): Duty => ({ stage, since: called, guest, called, along: 0, next: 0 })

/** From the chair to the rail, round the chair, and down the ladder: right, back and above the sand, in metres. */
const WAY = [[0, 0.1, 2.1], [0, -0.6, 2.1], [0.6, -0.25, 2.1], [0.6, 0.75, 2.1], [0.05, 1.12, 2.1], [0, 2.1, 0]] as const
const LEGS = WAY.slice(1).map((b, i) => hypot(b[0] - WAY[i]![0], b[1] - WAY[i]![1], b[2] - WAY[i]![2]))
const RAIL = LEGS[0]!
const LADDER = LEGS.slice(0, -1).reduce((a, b) => a + b, 0)
const SAND = LADDER + LEGS.at(-1)!

/** Metres from the tower that a lifeguard goes out to, and that friends nearby do. */
const REACH = { guard: 190, friend: 45 }
/** Seconds after the trouble began in which help still counts. */
const IN_TIME = 75
const BESIDE = 9
/** Health below which an injury brings help. */
const WEAK = 0.87

/** Runs the tower: the watch, the signals, and going in after someone in trouble. */
export class Lifeguard {
  /** Players in trouble, and since when. */
  private readonly trouble = new Map<string, number>()

  constructor(
    private readonly crowd: Crowd,
    private readonly tower: Prop | undefined,
    private readonly ground: (x: number, z: number) => number,
    private readonly sea: { level: number },
  ) {}

  /** Someone is in trouble in the water. */
  call(id: string, time: number): void {
    if (time - (this.trouble.get(id) ?? -Infinity) > IN_TIME) this.trouble.set(id, time)
  }

  /** Puts whoever helped next to someone who wakes up on the sand. */
  attend(guest: Swimmer, time: number): void {
    const { people } = this.crowd
    const p = people.find((o) => o.duty?.guest === guest.id) ?? people.find((o) => o.member.guard && o.duty && !o.away)
    if (!p || hypot(p.body.position.x - guest.position.x, p.body.position.z - guest.position.z) > REACH.guard) return
    this.trouble.delete(guest.id)
    const side = guest.yaw + 0.9
    const x = guest.position.x - 1.3 * sin(side)
    const z = guest.position.z - 1.3 * cos(side)
    Object.assign(p.body.position, { x, y: this.ground(x, z), z })
    Object.assign(p.body.velocity, { x: 0, y: 0, z: 0 })
    Object.assign(p.body, { grounded: true, mode: 'walk', prone: 0, yaw: side + Math.PI })
    Object.assign(p.duty!, { stage: 'beside', guest: guest.id, since: time, along: SAND })
    p.lifted = 0
    p.tasks = []
    p.act = 'stand'
  }

  /** Looks for players who need help, and sends whoever should go. */
  watch(guests: readonly Swimmer[], time: number): void {
    for (const g of guests) {
      const { out, hurt } = g.vitals ?? {}
      if (out && time - out.at < 30) this.call(g.id, out.at)
      // A scrape, a sting or a shiver is not worth leaving everyone else for.
      else if (hurt && g.vitals!.health < WEAK && time - hurt.at < 15 && g.position.y < this.sea.level + 0.2) this.call(g.id, hurt.at)
      const called = this.trouble.get(g.id)
      if (called === undefined || time - called > IN_TIME || g.position.y > this.sea.level + 0.3) {
        this.trouble.delete(g.id)
        continue
      }
      if (this.crowd.people.some((p) => p.duty?.guest === g.id)) continue
      const far = (p: Person) => hypot(p.body.position.x - g.position.x, p.body.position.z - g.position.z)
      const guard = this.crowd.people.find((p) => p.member.guard && p.duty && !p.away)
      if (guard && far(guard) < REACH.guard) {
        guard.duty!.wildlife = undefined
        Object.assign(guard.duty!, { guest: g.id, called, since: time, stage: guard.lifted ? 'down' : 'out' })
        this.crowd.cry('whistle', guard)
        continue
      }
      const brave = this.crowd.people
        .filter((p) => !p.away && !p.duty && !p.surf && !p.outing && !staysDry(p.member) && p.doing !== 'flee' && p.mind.temper.bold > 0.55 && p.mind.temper.sporty > 0.4 && far(p) < REACH.friend)
        .sort((a, b) => far(a) - far(b))[0]
      if (brave) {
        brave.duty = createDuty('out', g.id, called)
        brave.doing = 'help'
        brave.tasks = []
        this.crowd.cry('shout', brave)
      }
    }
  }

  /** Moves someone about on the tower, where the simulation has no ground. Runs every tick. */
  climb(p: Person): void {
    const { duty, body } = p
    if (!duty || !p.lifted || !this.tower) return
    const goal = duty.stage === 'down' ? SAND : duty.stage === 'stand' ? RAIL : 0
    const rush = duty.stage === 'down' ? 1.9 : 0.8
    const pace = duty.along >= LADDER ? min(1.5, rush) : rush
    const step = max(-pace * TICK, min(pace * TICK, goal - duty.along))
    duty.along += step
    let i = 0
    let d = duty.along
    while (i < LEGS.length - 1 && d > LEGS[i]!) d -= LEGS[i++]!
    const t = min(1, d / LEGS[i]!)
    const [right, back, high] = [0, 1, 2].map((k) => WAY[i]![k]! + (WAY[i + 1]![k]! - WAY[i]![k]!) * t) as [number, number, number]
    const { x, z, yaw } = this.tower
    const px = x + right * cos(yaw) + back * sin(yaw)
    const pz = z - right * sin(yaw) + back * cos(yaw)
    const low = high < 2.1 ? this.ground(px, pz) : this.ground(x, z)
    const py = low + high
    const { position: at, velocity: v } = body
    Object.assign(v, { x: (px - at.x) / TICK, y: (py - at.y) / TICK, z: (pz - at.z) / TICK })
    Object.assign(at, { x: px, y: py, z: pz })
    p.lifted = high
    const onLadder = duty.along > LADDER - 0.1
    const moving = Math.abs(step) > 1e-5
    const threat = this.crowd.alarm.threat
    const face = onLadder || !moving ? (threat && !onLadder && duty.stage === 'stand' ? clampTo(yaw, atan2(at.x - threat.x, at.z - threat.z), 1.1) : yaw) : atan2(-v.x, -v.z)
    body.yaw += wrap(face - body.yaw) * 6 * TICK
    p.act = duty.along < 0.02 && duty.stage === 'seat' ? 'chair' : 'stand'
    if (duty.stage === 'down' && duty.along >= SAND - 1e-6) {
      p.lifted = 0
      Object.assign(v, { x: 0, y: 0, z: 0 })
      Object.assign(body, { grounded: true, mode: 'walk', prone: 0 })
      duty.stage = 'out'
      duty.since = this.crowd.now
    }
  }

  /** Decides what someone on duty does next. */
  think(p: Person): void {
    const duty = p.duty!
    const { crowd } = this
    const { now, alarm } = crowd
    const guest = crowd.guest(duty.guest)
    switch (duty.stage) {
      case 'seat':
      case 'stand': {
        const risen = alarm.phase !== 'calm'
        if (risen !== (duty.stage === 'stand')) {
          duty.stage = risen ? 'stand' : 'seat'
          duty.since = now
          duty.next = now + (risen ? 0.9 : 0)
        }
        this.signal(p, duty)
        return
      }
      case 'down':
        crowd.show(p, duty.along > LADDER - 0.05 ? 'climb' : undefined)
        return
      case 'out': {
        crowd.show(p, undefined)
        if (duty.wildlife) {
          const target = duty.wildlife
          const near = crowd.race(p, target, 1.2)
          const at = p.body.position
          if (target.y < this.sea.level - 0.4 && hypot(target.x - at.x, target.z - at.z) < 5) {
            p.intent.vertical = max(-1, min(1, (target.y - at.y) * 1.5))
          }
          if (near) {
            p.intent.yaw = atan2(at.x - target.x, at.z - target.z)
            p.gaze = target
            crowd.show(p, 'point')
          }
          return
        }
        const lost = !guest || now - duty.called > IN_TIME + 20 || (guest.position.y > this.sea.level + 0.3 && !guest.vitals?.out)
        if (lost) return this.turnBack(duty)
        if (!crowd.race(p, guest.position, 2.4)) return
        if (now - duty.called < IN_TIME) crowd.cues.push({ kind: 'rescued', by: p.member.guard ? 'lifeguard' : 'friend' })
        this.trouble.delete(guest.id)
        duty.stage = 'beside'
        duty.since = now
        return
      }
      case 'beside':
        // Keeps them company on the way in.
        if (!guest || now - duty.since > BESIDE * (guest.position.y < this.sea.level + 0.3 ? 3 : 1) || hypot(guest.position.x - p.body.position.x, guest.position.z - p.body.position.z) > 25) return this.turnBack(duty)
        if (!crowd.race(p, guest.position, 2.2)) return
        p.intent.yaw = atan2(p.body.position.x - guest.position.x, p.body.position.z - guest.position.z)
        p.act = p.body.prone > 0 ? p.act : 'talk'
        return
      case 'back': {
        if (!p.member.guard || !this.tower) {
          p.duty = undefined
          p.tasks = []
          return
        }
        const { x, z, yaw } = this.tower
        const foot = { x: x + 2.1 * sin(yaw), z: z + 2.1 * cos(yaw) }
        if (!crowd.amble(p, foot, 0.35)) return
        p.tasks = []
        p.lifted = 0.01
        duty.along = SAND
        duty.stage = 'up'
        return
      }
      case 'up':
        crowd.show(p, duty.along > LADDER - 0.05 ? 'climb' : undefined)
        if (duty.along <= RAIL + 0.02) duty.stage = 'seat'
    }
  }

  private turnBack(duty: Duty): void {
    duty.stage = 'back'
    duty.guest = undefined
    duty.since = this.crowd.now
  }

  /** Whistles and waves people in, and later tells them that it is safe. */
  private signal(p: Person, duty: Duty): void {
    const { crowd } = this
    const { now, alarm } = crowd
    if (duty.stage === 'seat' || duty.along < RAIL - 0.05) return crowd.show(p, undefined)
    if (now < duty.next) return
    const calls = p.gesture === 'whistle'
    if (alarm.phase === 'clear' && now - alarm.since > 4) return crowd.show(p, 'hail')
    crowd.show(p, calls ? 'beckon' : 'whistle')
    duty.next = now + (calls ? crowd.chance.between(3.2, 5) : 1.5)
    if (!calls) crowd.cry('whistle', p)
  }
}

/** An angle held within `most` of another. */
const clampTo = (middle: number, a: number, most: number) => middle + max(-most, min(most, wrap(a - middle)))
