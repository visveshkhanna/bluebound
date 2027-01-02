import { TICK } from '../../sim/types'
import { TRAITS } from '../traits'
import { abs, atan2, clamp, cos, feel, hypot, max, min, sin, smooth, TURN, turnTo, type Animal, type Scene } from './animal'
import { bottom, clearWay, ease, keep, level, row } from './move'

const ramp = (t: number) => smooth(0, 1, t)
const mod = (t: number, period: number) => t - Math.floor(t / period) * period

/** Seconds into the round of each whale at which it first comes up to blow. */
export const FIRST = { mother: 190, calf: 190, traveller: 15, singer: 327 } as const
const PHASE = { mother: 3, calf: 2, traveller: 0, singer: 1 } as const

const MINKE = 'Antarctic minke whale'

interface Trouble {
  x: number
  z: number
  press: number
  /** The swimmer it is, if it is not a boat. */
  who?: string | undefined
}

/** What a boat or a swimmer close by means to a whale: where it is, and how pressing, 0 to 1. */
function trouble(a: Animal, s: Scene): Trouble | undefined {
  let best: Trouble | undefined
  const weigh = (x: number, z: number, room: number, loud: number, who?: string) => {
    const press = (1 - hypot(x - a.position.x, z - a.position.z) / room) * loud
    if (press > 0.03 && press > (best?.press ?? 0)) best = { x, z, press, who }
  }
  for (const b of s.boats) if (abs(b.speed) > 0.5) weigh(b.x, b.z, 30 + abs(b.speed) * 8, 1)
  for (const c of s.crafts) {
    const speed = hypot(c.vx, c.vz)
    if (c.rider && speed > 0.3) weigh(c.x, c.z, 22 + speed * 6, 0.8)
  }
  for (const p of s.people) if (p.wet) weigh(p.x, p.z, a.role === 'calf' ? 14 : a.species === MINKE ? 14 : TRAITS['Humpback whale'].space, 0.6 + 0.4 * p.noise, p.id)
  return best
}

export function thinkWhale(a: Animal, s: Scene): void {
  const { home, position: p, goal } = a
  const calf = a.role === 'calf'
  const other = calf ? (a.leader ? s.find(a.leader) : undefined) : a.role === 'mother' ? s.animals.find((b) => b.leader === a.id) : undefined
  let threat = trouble(a, s)
  // What troubles one of a pair troubles both.
  if (!threat && other) threat = trouble(other, s)
  const press = threat?.press ?? 0
  a.nerve += (press - a.nerve) * 0.06
  feel(a, press > 0.45 ? 'flee' : press > 0.08 ? 'wary' : a.role === 'singer' ? 'rest' : 'cruise', s.time, press > 0.08 ? threat?.who : undefined)
  const pace = { mother: 1.05, calf: 1.05, singer: 0.75, traveller: 1.77 }[a.role ?? 'traveller'] * (1 + 2.3 * a.nerve)

  if (calf && other) {
    // On whichever side of its mother is away from the trouble.
    if (threat) {
      const across = (threat.x - other.position.x) * cos(other.yaw) - (threat.z - other.position.z) * sin(other.yaw)
      if (abs(across) > 3) a.side = across > 0 ? -1 : 1
    }
    const trip = TURN * ramp((rounds(a) - 270) / 100) * Number(press < 0.05)
    goal.y += (a.side - goal.y) * 0.02
    const side = (4.2 + 7 * (1 - cos(trip))) * goal.y
    const along = 2.6 + 7 * sin(trip)
    const { x, z } = other.position
    const yaw = other.yaw
    keep(a, x + cos(yaw) * side + sin(yaw) * along, z - sin(yaw) * side + cos(yaw) * along, yaw, other.speed)
    a.aim.speed = clamp(a.aim.speed, 0.6, 5)
  } else if (a.role === 'traveller' || !a.role) {
    const run = (home.run ?? 200) / 2
    if (hypot(goal.x - p.x, goal.z - p.z) < home.radius || (!goal.x && !goal.z)) {
      a.side = -a.side
      goal.x = home.x + sin(home.heading) * (run + home.radius) * a.side
      goal.z = home.z + cos(home.heading) * (run + home.radius) * a.side
    }
    a.aim.yaw = atan2(goal.x - p.x, goal.z - p.z)
    a.aim.speed = pace + 0.2 * sin(s.time * 0.19)
  } else {
    // A wide and slow circle round the place it stays at.
    const at = atan2(p.x - home.x, p.z - home.z) + 0.45
    a.aim.yaw = atan2(home.x + sin(at) * home.radius - p.x, home.z + cos(at) * home.radius - p.z)
    a.aim.speed = pace + 0.15 * sin(s.time * 0.17)
  }
  if (a.species === MINKE && !threat) {
    // Minkes come to see who is there, and go round at a distance.
    let who: { x: number; z: number } | undefined, gap = 110
    for (const o of [...s.people.filter((p) => p.wet), ...s.boats, ...s.crafts]) {
      const d = hypot(o.x - p.x, o.z - p.z)
      if (d < gap) { gap = d; who = o }
    }
    if (who) a.aim.yaw = atan2(who.x - p.x, who.z - p.z) + a.side * 1.5 * smooth(60, 24, gap)
  }
  if (threat && !calf) {
    let off = atan2(p.x - threat.x, p.z - threat.z)
    // The mother puts herself between the trouble and her calf, side on, until it is too close for that.
    const turned = other ? 1.2 * (1 - smooth(0.35, 0.7, press)) : 0
    off += clamp(turnTo(off, a.yaw), -turned, turned)
    a.aim.yaw += turnTo(a.aim.yaw, off) * smooth(0.05, 0.4, press)
  }
  a.aim.yaw = clearWay(a, s, a.aim.yaw, a.length * 1.6)
}

/** Seconds since the first breath of the latest round, from 80 before it. */
function rounds(a: Animal): number {
  const role = a.role ?? 'traveller'
  const cycle = mod(a.clock - FIRST[role] + 80, 600) - 80
  return role === 'calf' ? mod(cycle - 4 + 80, 300) - 80 : cycle
}

export function liveWhale(a: Animal, s: Scene): void {
  const { position: p, pose, home } = a
  const role = a.role ?? 'traveller'
  const scale = a.length / 14.2
  const phase = PHASE[role]
  const travelling = role === 'traveller'
  // Minkes seldom leap, and keep their flukes under when they dive.
  const minke = a.species === MINKE
  // Trouble cuts short its time at the surface.
  const before = rounds(a)
  a.clock += TICK * (1 + (before > -28 && before < 70 ? 0.8 * a.nerve : 0))
  // It climbs and dives on a slant, never straight up or down.
  a.aim.speed = max(a.aim.speed, min(2.2, 1.7 * abs(a.rise)))
  row(a, s, 1 + a.nerve)

  const t = rounds(a)
  const age = t - 20 * max(0, min(2, Math.round(t / 20)))
  // With a boat right on top of it, breath or no breath, it goes down.
  const calm = 1 - ramp((a.nerve - 0.62) / 0.3)
  const shallow = ramp((t + 27) / 21) * ramp((68 - t) / 22) * calm
  const breathe = ramp((age + 3.6) / 3.6) * ramp((6.2 - age) / 3.4) * calm
  const bend = ramp((age - 0.4) / 2.5)
  const u = sin(a.yaw)
  const v = cos(a.yaw)
  const noseX = p.x + u * 5.06 * scale
  const noseZ = p.z + v * 5.06 * scale
  const mid = shallow ? level(s, p.x, p.z) : s.sea.level
  const surface = mid + ((shallow ? level(s, noseX, noseZ) : s.sea.level) - mid) * (1 - bend) * breathe
  const active = travelling ? 1 : 0.55 + 0.45 * ramp((t + 38) / 13) * ramp((78 - t) / 13)
  const bed = bottom(a, s) + a.length * 0.13
  const wanted = home.depth * (1 + 0.7 * a.nerve) + (travelling ? 1.6 : 0.22) * sin(s.time * 0.087 + phase)
  // Kept apart from the surfacing, so that uneven ground is smoothed out of it.
  if (!pose.lift) pose.lift = wanted
  pose.lift += (min(wanted, s.sea.level - bed) - pose.lift) * ease(0.35)
  const depth = pose.lift
  const cruise = s.sea.level - depth + shallow * (depth - s.sea.level - 3.1 * scale + surface)
  a.beat += TURN * TICK * (role === 'calf' ? 0.36 : 0.229) * (1 + 1.2 * a.nerve) + 0.28 * 0.59 * cos(s.time * 0.59) * TICK
  const push = 0.34 + 0.66 * ramp(1.1 + 1.5 * sin(s.time * 0.213 + phase) + 2 * a.nerve)
  const effort = active * push * (1 - 0.92 * breathe)
  const rising = ramp((t + 29) / 9) * ramp((-t - 3) / 11)
  const sinking = ramp((t - 43) / 8) * ramp((70 - t) / 12)
  pose.arch = 0.145 * ramp((age - 0.32) / 1.5) * ramp((4.8 - age) / 2.1)
  pose.dive = minke ? 0 : ramp((t - 40) / 5) * ramp((55 - t) / 8)
  const pitch = (role === 'singer' ? -0.42 : 0) * (1 - active) + (rising - sinking) * 0.47 + breathe * (0.245 - 0.39 * bend) - 0.66 * pose.dive + 0.026 * effort * sin(a.beat) + (1 - calm) * clamp(a.rise * 0.2, -0.45, 0.2)
  // Rolls on its side, away from whatever comes too close.
  const shy = a.nerve * 0.75 * clamp(-a.turning * 30, -1, 1)
  const bank = (0.06 + 0.09 * active) * sin(s.time * 0.18 + phase) * (1 - shallow) + breathe * (0.08 - 0.19 * bend) - clamp(a.turning * 1.5, -0.25, 0.25) + shy * (1 - shallow)

  const leap = mod(a.clock - 160, 1200) - 20
  const jumping = travelling && !minke && a.nerve < 0.1 ? ramp((leap + 5) / 4) * ramp((7 - leap) / 6) : 0
  const away = abs(leap)
  const fall = away < 1 ? 4.9 * away ** 2 : 4.9 + 5.88 * (1 - Math.exp((1 - away) / 0.6))
  const air = jumping ? level(s, p.x, p.z) + 2.55 - fall : 0
  const back = ramp((age - 0.31) / 1.32)
  const y = cruise + (1.18 + 0.94 * back) * scale * breathe
  const was = p.y
  p.y = y + jumping * (air - y)
  a.rise = (p.y - was) / TICK
  a.pitch = pitch + jumping * (1.07 - 1.66 * ramp((leap + 0.45) / 1.9) - pitch)
  a.roll = bank + jumping * 2.45 * ramp((leap + 0.9) / 1.75)
  pose.effort = effort * (1 - jumping) + jumping * ramp(-leap - 0.5)
  pose.breath = breathe
  pose.stretch = surface
  pose.neck = age
  pose.shift = travelling && !minke ? leap - 0.55 : 1e6
  a.stamina = clamp(1 - 0.4 * a.nerve)
  a.jaw = role === 'singer' ? 0.05 : 0.03 * (1 + sin(a.beat * 0.28))

  if (age >= 0 && age < 0.1 && s.time - (a.breathed ?? -9) > 5) {
    a.breathed = s.time
    a.spout = { x: noseX, y: p.y + scale * (0.88 * cos(a.pitch - pose.arch) + 5.45 * sin(a.pitch - pose.arch)), z: noseZ, yaw: a.yaw, time: s.time }
  }
  if (jumping && pose.shift >= 0 && pose.shift < 0.1 && s.time - (a.landed ?? -9) > 5) {
    a.landed = s.time
    a.fall = { x: p.x, y: p.y, z: p.z, yaw: a.yaw, time: s.time }
  }
}

