import { TICK } from '../../sim/types'
import { TRAITS } from '../traits'
import { abs, among, clamp, feel, luck, max, min, plan, sin, cos, smooth, turnTo, type Animal, type Scene } from './animal'
import { clearWay, cruiseAt, ease, head, lie, row, settle, swim } from './move'
import { menace, notice } from './senses'

/** A point a little further round the circle that the animal is used to. */
function round(a: Animal, ahead: number): void {
  const { home, position: p } = a
  const at = Math.atan2(p.x - home.x, p.z - home.z) + ahead * a.side / home.radius
  head(a, home.x + sin(at) * home.radius, home.z + cos(at) * home.radius)
}

export function thinkEagle(a: Animal, s: Scene): void {
  const hunter = menace(a, s, 18)
  const { person, press } = notice(a, TRAITS['Eagle ray'], s)
  const from = hunter?.position ?? person
  if (from && (hunter || press > 1) && a.plan !== 'away') {
    plan(a, 'away', s, among(a, 4, 7))
    feel(a, 'flee', s.time, hunter?.id ?? person?.id)
  }
  if (a.plan === 'away' && from) {
    a.aim.yaw = Math.atan2(a.position.x - from.x, a.position.z - from.z)
    a.aim.yaw += clamp(turnTo(a.aim.yaw, a.yaw), -0.7, 0.7)
    a.aim.speed = 3.1
  } else {
    if (a.plan === 'travel' && s.time < a.until) head(a, a.goal.x, a.goal.z)
    else round(a, 7)
    a.aim.speed = a.build.cruise
    feel(a, press > 0.5 ? 'wary' : 'cruise', s.time, press > 0.5 ? person?.id : undefined)
    // Gives way early, and comes round again behind whoever it was.
    if (person && press > 0.45) a.aim.yaw += turnTo(a.aim.yaw, Math.atan2(a.position.x - person.x, a.position.z - person.z)) * 0.5
  }
  if (a.plan === 'away' && s.time > a.until) plan(a, 'round', s)
  a.aim.yaw = clearWay(a, s, a.aim.yaw, 4 + a.speed)
  a.aim.y = cruiseAt(a, s, a.home.depth, 1.5) + 0.19 * sin(s.time * 0.15)
}

export function liveEagle(a: Animal, s: Scene): void {
  swim(a, s, a.plan === 'away' ? 1.8 : 1)
}

export function thinkStingray(a: Animal, s: Scene): void {
  const hunter = menace(a, s, 7)
  const { person, press } = notice(a, TRAITS['Southern stingray'], s)
  const from = hunter?.position ?? person
  const still = a.plan === 'rest'
  a.hunger = clamp(a.hunger + (a.plan === 'dig' ? -0.01 : 0.0006))
  if (from && (hunter || press > 1) && a.plan !== 'away') {
    const off = Math.atan2(a.position.x - from.x, a.position.z - from.z)
    a.goal.x = off + clamp(turnTo(off, a.yaw), -0.6, 0.6)
    a.side = luck(a) < 0.5 ? 1 : -1
    plan(a, 'away', s, among(a, 3.5, 5.5))
    feel(a, 'flee', s.time, hunter?.id ?? person?.id)
    // Kicks straight off the sand.
    if (still) a.speed = 1.1
  }
  if (a.plan === 'away') {
    // The flight bends round, so that it ends up facing what disturbed it.
    a.goal.x += a.side * 0.035
    a.aim.yaw = a.goal.x
    // Wheels round first if that is the way it lay, rather than shoot out under whoever came.
    a.aim.speed = (2.6 * smooth(-1, 2.5, a.until - s.time) + 0.4) * (0.35 + 0.65 * smooth(1.5, 0.4, abs(turnTo(a.yaw, a.aim.yaw))))
    if (s.time > a.until) plan(a, 'forage', s, among(a, 20, 40))
  } else if (still || a.plan === 'dig') {
    feel(a, press > 0.55 ? 'wary' : still ? 'rest' : 'feed', s.time, press > 0.55 ? person?.id : undefined)
    if (s.time > a.until) plan(a, 'forage', s, among(a, 25, 60))
    a.aim.speed = 0
    return
  } else {
    feel(a, 'cruise', s.time)
    round(a, 3)
    a.aim.speed = a.build.cruise
    if (s.time > a.until && a.speed < a.build.cruise * 1.3) {
      const eats = a.hunger > 0.3 && luck(a) < 0.6
      plan(a, eats ? 'dig' : 'rest', s, eats ? among(a, 6, 14) : among(a, 25, 60))
    }
  }
  a.aim.yaw = clearWay(a, s, a.aim.yaw, 1.5 + a.speed)
}

export function liveStingray(a: Animal, s: Scene): void {
  const { pose } = a
  const down = a.plan === 'rest' || a.plan === 'dig'
  pose.lift += (Number(!down) - pose.lift) * ease(down ? 1.3 : a.plan === 'away' ? 7 : 2)
  if (down && a.speed < 0.06) {
    a.speed = 0
    a.turning *= 0.95
    lie(a, s, a.length * (0.017 + 0.3 * pose.lift), 3)
    a.beat += (a.plan === 'dig' ? 5 : 0.6) * TICK
    if (a.plan === 'dig') pose.lift = max(pose.lift, 0.09)
    return
  }
  row(a, s, a.plan === 'away' ? 2.8 : 1)
  const { position: p } = a
  const before = p.y
  a.rise = 0
  lie(a, s, a.length * (0.017 + pose.lift * (0.37 + 0.13 * sin(0.37 * s.time))) + min(0.3, a.speed * 0.1) * pose.lift, 5)
  settle(a, s)
  p.y = clamp(p.y, before - 1.2 * TICK, before + 1.8 * TICK)
  a.roll += (-a.turning * 0.22 * pose.lift) * ease(5)
  a.pitch *= 1 - 0.02 * Number(cos(a.pitch) < 0.8)
}
