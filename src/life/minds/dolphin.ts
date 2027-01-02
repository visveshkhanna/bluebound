import { HULLS } from '../../sim/craft'
import { TICK } from '../../sim/types'
import { TRAITS } from '../traits'
import { abs, among, atan2, clamp, cos, feel, hypot, max, min, mix, PI, plan, sin, smooth, sqrt, TURN, turnTo, type Animal, type Scene } from './animal'
import { bottom, clearWay, ease, keep, level, open, row } from './move'
import { gapTo, menace, notice } from './senses'

const SELF = TRAITS['Spinner dolphin']
/** Seconds from one rise for breath to the next. */
const ROUND = 22
const ramp = (t: number) => smooth(0, 1, t)

/** Something under way that is worth riding with. */
interface Ship {
  x: number
  z: number
  /** The way it goes. */
  yaw: number
  speed: number
  /** Metres from its middle to where the pod leads it. */
  lead: number
}

/** The first boat or small craft within `reach` metres, if it goes fast enough. Under sail or paddle less will do. */
function ride(s: Scene, { x, z }: { x: number; z: number }, reach: number, pace: number): Ship | undefined {
  const b = s.boats.find((o) => abs(o.speed) > pace && hypot(o.x - x, o.z - z) < reach)
  // Far enough ahead to be seen over the bow from the helm.
  if (b) return { x: b.x, z: b.z, yaw: b.yaw + (b.speed > 0 ? PI : 0), speed: abs(b.speed), lead: 7.1 }
  const c = s.crafts.find((o) => o.rider && hypot(o.vx, o.vz) > pace / 2 && hypot(o.x - x, o.z - z) < reach * 0.7)
  return c && { x: c.x, z: c.z, yaw: atan2(c.vx, c.vz), speed: hypot(c.vx, c.vz), lead: HULLS[c.kind].length / 2 + 2.6 }
}

/** Decides for the whole pod, at the head of it. */
function lead(a: Animal, s: Scene): void {
  const pod = a.pod!
  const { home } = a
  const boat = ride(s, pod, 110, a.plan === 'ride' ? 1.5 : 2.5)
  const hunter = menace(a, s, 45)
  const { person } = notice(a, SELF, s)
  if (hunter) {
    plan(a, 'away', s, 8)
    a.target = hunter.id
  } else if (a.plan !== 'ride' && boat && s.time > a.calm) plan(a, 'ride', s, among(a, 70, 130))
  else if (a.plan === 'lane' && person && s.time > a.calm) {
    plan(a, 'visit', s, 30)
    a.target = person.id
  }

  if (a.plan === 'away') {
    const from = s.find(a.target ?? '')
    if (from) pod.yaw = atan2(pod.x - from.position.x, pod.z - from.position.z)
    pod.speed += (6.5 - pod.speed) * 0.1
    if (s.time > a.until) plan(a, 'lane', s)
  } else if (a.plan === 'ride') {
    const b = boat
    if (!b || s.time > a.until) {
      plan(a, 'lane', s)
      a.calm = s.time + among(a, 60, 120)
      return
    }
    const gap = hypot(b.x - pod.x, b.z - pod.z)
    pod.yaw = atan2(b.x - pod.x, b.z - pod.z)
    pod.speed = clamp(b.speed + gap * 0.25 - 1, 2, a.build.burst)
  } else {
    const p = a.plan === 'visit' ? s.people.find((q) => q.id === a.target) : undefined
    // A pass off to one side, and then on with the day.
    let x = p ? p.x + 6 * cos(pod.yaw) : a.goal.x
    let z = p ? p.z - 6 * sin(pod.yaw) : a.goal.z
    const gap = hypot(x - pod.x, z - pod.z)
    if (a.plan === 'visit' && (!p || gap < 5 || s.time > a.until)) {
      plan(a, 'lane', s)
      a.calm = s.time + among(a, 70, 130)
    }
    if (a.plan === 'lane' && gap < max(14, home.radius)) {
      a.side = -a.side
      const run = (home.run ?? home.radius * 3) / 2 + home.radius
      a.goal.x = x = home.x + sin(home.heading) * run * a.side + cos(home.heading) * home.radius * 0.4 * a.side
      a.goal.z = z = home.z + cos(home.heading) * run * a.side - sin(home.heading) * home.radius * 0.4 * a.side
    }
    const want = atan2(x - pod.x, z - pod.z)
    pod.yaw += clamp(turnTo(pod.yaw, want), -0.011, 0.011) * (p ? 3 : 1)
    pod.speed += ((p && gap < 20 ? 2 : a.build.cruise) - pod.speed) * 0.08
  }
  const probe = { ...a, position: { x: pod.x, y: 0, z: pod.z } } as Animal
  pod.yaw = clearWay(probe, s, pod.yaw, 9 + pod.speed * 2)
  a.side = a.side || 1
  const step = pod.speed * 0.1
  const x = pod.x + sin(pod.yaw) * step
  const z = pod.z + cos(pod.yaw) * step
  if (open(a, s, x, z)) {
    pod.x = x
    pod.z = z
  } else pod.yaw = atan2(home.x - pod.x, home.z - pod.z)
}

export function thinkDolphin(a: Animal, s: Scene): void {
  const chief = a.leader ? s.find(a.leader) : a
  if (a.pod) lead(a, s)
  if (!chief?.pod) {
    a.leader = undefined
    a.pod = { x: a.position.x, z: a.position.z, yaw: a.yaw, speed: a.build.cruise }
    return
  }
  const { pod } = chief
  const phase = a.rank * 2.4
  const line = Math.floor(a.rank / 3)
  const side = ((a.rank % 3) - 1) * 3.2 + 0.85 * sin(s.time * 0.41 + phase)
  const along = 6.5 - line * 4.35 + 1.18 * sin(phase)
  const boat = chief.plan === 'ride' ? ride(s, pod, 40, 1.5) : undefined
  const hurried = chief.plan === 'away'
  a.goal.y = hurried ? 3 : boat ? (a.rank < 5 ? 0.9 : 1.3) : a.home.depth
  if (boat) {
    // Five take the pressure wave at the bow. The rest run alongside.
    const { yaw } = boat
    const bow = a.rank < 5
    const u = bow ? (a.rank - 2) * 1.05 : (a.rank % 2 ? 1 : -1) * (3.4 + 0.5 * sin(phase))
    const v = bow ? boat.lead - abs(a.rank - 2) * 0.7 + 0.5 * sin(s.time * 0.5 + phase) : boat.lead - 2.5 - (a.rank - 5) * 1.9
    keep(a, boat.x + cos(yaw) * u + sin(yaw) * v, boat.z - sin(yaw) * u + cos(yaw) * v, yaw, boat.speed)
    feel(a, 'play', s.time)
  } else {
    keep(a, pod.x + cos(pod.yaw) * side + sin(pod.yaw) * along, pod.z - sin(pod.yaw) * side + cos(pod.yaw) * along, pod.yaw, pod.speed)
    feel(a, hurried ? 'flee' : chief.plan === 'visit' ? 'curious' : 'cruise', s.time, chief.plan === 'lane' ? undefined : chief.target)
  }
  // Room for anyone in the way.
  for (const p of s.people) {
    if (!p.wet || gapTo(a, p) > 3.4) continue
    a.aim.yaw += turnTo(a.aim.yaw, atan2(a.position.x - p.x, a.position.z - p.z)) * 0.5
  }
  for (const c of s.crafts) {
    if (c.ashore || hypot(c.x - a.position.x, c.z - a.position.z) > HULLS[c.kind].length / 2 + 1.3) continue
    a.aim.yaw += turnTo(a.aim.yaw, atan2(a.position.x - c.x, a.position.z - c.z)) * 0.5
  }
  a.aim.speed = min(a.aim.speed, a.build.burst)
  a.aim.yaw = clearWay(a, s, a.aim.yaw, 5 + a.speed)
}

export function liveDolphin(a: Animal, s: Scene): void {
  const { position: p, pose } = a
  const chief = a.leader ? s.find(a.leader) : a
  const playing = a.mood === 'play' || a.mood === 'flee'
  const line = Math.floor(a.rank / 3)
  const phase = a.rank * 2.4
  a.clock += TICK * (playing ? 1.9 : 1)
  row(a, s, playing ? 1.8 : 1)
  const clock = a.clock - 9 - line * 0.28 - 0.48 * sin(phase)
  const age = clock + 10 - Math.floor((clock + 10) / ROUND) * ROUND - 10
  const turn = Math.round(clock / ROUND) * 5 + a.rank
  const leaps = ((turn % 17) + 17) % 17 === 1 || (playing && turn % 3 === 0)
  const spins = leaps && !!chief && (a.mood !== 'flee')
  const breathe = ramp((age + 5) / 5) * ramp((5 - age) / 5)
  const surface = level(s, p.x, p.z)
  const air = leaps ? max(0, 1 - (age / 0.58) ** 2) : 0
  pose.dive += (a.goal.y - pose.dive) * ease(0.5)
  const floor = bottom(a, s) + 0.55
  const deep = max(s.sea.level - pose.dive - 0.73 * sin(s.time * 0.51 + phase), floor)
  const before = p.y
  const lid = surface - 0.05
  p.y = max(floor, mix(min(deep, lid - 0.25), lid, breathe)) + 1.65 * air
  a.rise = (p.y - before) / TICK
  const tip = -0.4 * sin((PI * age) / 5) * sqrt(breathe) - (leaps ? 0.96 * sin((PI * age) / 1.25) * ramp((1.25 - abs(age)) / 0.7) : 0)
  a.pitch += (tip - a.pitch) * ease(30)
  const bank = 0.14 * sin(s.time * 0.87 + phase) - clamp(a.turning * 0.6, -0.7, 0.7)
  a.roll = turnTo(0, bank + (spins ? TURN * 2 * ramp((age + 0.52) / 1.04) : 0))
  pose.effort *= 1 - 0.9 * air
  pose.breath = breathe
  if (age >= 0 && age < TICK * 2) a.breathed = s.time
  if (leaps && age >= 0.55 && age - 0.55 < TICK * (playing ? 1.9 : 1)) a.landed = s.time
  // A glance of the jaw as it whistles to the others.
  a.jaw = 0.3 * smooth(0.985, 1, sin(s.time * 0.9 + phase)) + 0.25 * air
}
