import { TICK } from '../../sim/types'
import { traitsOf, type Traits } from '../traits'
import { among, clamp, cos, feel, luck, max, min, PI, plan, sin, smooth, turnTo, type Animal, type Scene } from './animal'
import { clearWay, cruiseAt, ease, head, level, lie, open, swim, travel } from './move'
import { menace, notice } from './senses'

/** Seconds between breaths. Lying still makes them last twice as long. */
const AIR = 130

const bold = (a: Animal) => traitsOf(a.species) as Traits

function wander(a: Animal, s: Scene): void {
  const { home } = a
  let found = false
  for (let n = 0; n < 6 && !found; n++) {
    const turn = among(a, 0, 2 * PI)
    const far = home.radius * among(a, 0.8, 1.9)
    a.goal.x = home.x + sin(turn) * far
    a.goal.z = home.z + cos(turn) * far
    found = open(a, s, a.goal.x, a.goal.z)
  }
  if (!found) {
    a.goal.x = home.x
    a.goal.z = home.z
  }
  a.goal.y = -home.depth * among(a, 0.8, 1.25)
  plan(a, 'travel', s, 60)
}

export function thinkTurtle(a: Animal, s: Scene): void {
  const { pose } = a
  const hunter = menace(a, s, 13)
  const { person, gap, press } = notice(a, bold(a), s)
  const from = hunter?.position ?? person
  const scared = hunter ? 1.8 : press
  const near = person && gap < 9 && press > 0.35

  if (from && scared > 1.25 && (a.plan !== 'away' || s.time > a.until - 1)) {
    // Glides off at an angle, rather than straight ahead of whoever follows.
    const off = Math.atan2(a.position.x - from.x, a.position.z - from.z)
    a.goal.x = off + clamp(turnTo(off, a.yaw), -0.9, 0.9)
    a.aim.speed = min(a.build.burst, 0.9 + 0.6 * scared)
    plan(a, 'away', s, among(a, 5, 9))
    feel(a, 'flee', s.time, hunter?.id ?? person?.id)
  }

  const watch = near ? clamp(turnTo(a.yaw, Math.atan2(person.x - a.position.x, person.z - a.position.z)), -0.75, 0.75) : 0
  pose.look += (watch - pose.look) * 0.3
  a.hunger = clamp(a.hunger + (a.plan === 'graze' ? -0.004 : 0.0007))

  if (a.plan === 'away') {
    a.aim.yaw = clearWay(a, s, a.goal.x, 2.5)
    a.aim.y = cruiseAt(a, s, a.home.depth, 0.5)
    if (s.time > a.until) wander(a, s)
    return
  }
  feel(a, near && press > 0.5 ? 'wary' : a.plan === 'rest' ? 'rest' : a.plan === 'graze' ? 'feed' : 'cruise', s.time, near ? person.id : undefined)

  if (a.air < 24 && a.plan !== 'rise' && a.plan !== 'breathe') plan(a, 'rise', s)
  if (a.plan === 'rest' || a.plan === 'graze') {
    if (s.time > a.until || press > 1) wander(a, s)
    return
  }
  if (a.plan === 'rise') {
    a.aim.yaw = clearWay(a, s, a.yaw, 2.5)
    a.aim.speed = a.build.cruise * 1.25
    a.aim.y = s.sea.level + 1
    return
  }
  if (a.plan === 'breathe') {
    a.aim.speed = a.build.cruise * 0.45
    a.aim.yaw = clearWay(a, s, a.yaw, 1.6)
    if (s.time > a.until) wander(a, s)
    return
  }
  const back = a.plan === 'return'
  const away = head(a, back ? a.home.x : a.goal.x, back ? a.home.z : a.goal.z)
  // Bends its course round someone it would rather not meet.
  if (near && press > 0.55) {
    const off = Math.atan2(a.position.x - person.x, a.position.z - person.z)
    a.aim.yaw += turnTo(a.aim.yaw, off) * smooth(0.5, 1.2, press) * 0.7
  }
  a.aim.yaw = clearWay(a, s, a.aim.yaw, min(2.5, max(1, away)))
  a.aim.speed = back ? min(a.build.cruise, 0.12 + away * 0.3) : a.build.cruise
  a.aim.y = back && away < 3 ? s.topAt(a.position.x, a.position.z) + a.length * a.build.deep + away * 0.25 : cruiseAt(a, s, -a.goal.y, 0.45)
  if (back && away < 0.55) plan(a, a.hunger > 0.35 ? 'graze' : 'rest', s, among(a, 25, 55))
  else if (!back && (away < 1.2 || s.time > a.until)) {
    if (luck(a) < 0.5) wander(a, s)
    else plan(a, 'return', s, 90)
  } else if (back && s.time > a.until) wander(a, s)
}

export function liveTurtle(a: Animal, s: Scene): void {
  const { pose, position: p } = a
  const grounded = a.plan === 'rest' || a.plan === 'graze'
  a.air -= TICK * (grounded ? 0.5 : a.plan === 'away' ? 1.5 : 1)
  const grazing = a.plan === 'graze'
  let bite = 0
  if (grounded) {
    const chew = s.time * 1.95 + a.rank
    bite = grazing ? 0.5 + 0.5 * sin(chew) : 0
    // Hauls itself on to the next mouthful between bites.
    const pull = grazing ? 0.07 * smooth(0.5, 1, sin(s.time * 0.31 + a.rank * 2)) : 0
    a.speed += (pull - a.speed) * ease(1.5)
    a.turning += ((grazing ? 0.1 * sin(s.time * 0.11 + a.rank) : 0) - a.turning) * ease(2)
    a.yaw = turnTo(0, a.yaw + a.turning * TICK)
    travel(a, s, sin(a.yaw) * a.speed * TICK, cos(a.yaw) * a.speed * TICK)
    lie(a, s, a.length * a.build.deep, 1.6)
    a.rise = 0
    pose.effort += (0.05 - pose.effort) * ease(1.5)
    a.beat += a.build.idle * 0.5 * TICK
  } else {
    swim(a, s, a.plan === 'away' ? 1.7 : 1, pose.breath * 0.3)
  }
  if (a.plan === 'rise' && p.y > level(s, p.x, p.z) - max(0.16, a.length * 0.3)) {
    plan(a, 'breathe', s, among(a, 5, 11))
    a.breathed = s.time
  }
  const up = a.plan === 'breathe'
  if (up) {
    a.air = AIR * (0.85 + 0.3 * sin(a.rank * 3) ** 2)
    a.aim.y = s.sea.level + 1
  }
  pose.breath += (Number(up) - pose.breath) * ease(2)
  pose.moving += (Number(!grounded) - pose.moving) * ease(1.1)
  const sip = up ? smooth(0.2, 0.9, sin((s.time - a.began) * 1.5)) : 0
  const neck = 0.14 * (1 - pose.moving) * Number(!grazing) + 0.44 * pose.breath - (grazing ? 0.16 + 0.23 * bite : 0)
  pose.neck += (neck - pose.neck) * ease(6)
  a.jaw += (max(grazing ? 0.75 * bite : 0, 0.6 * sip) - a.jaw) * ease(9)
  a.stamina = clamp(a.stamina + (a.plan === 'away' ? -0.05 : 0.02) * TICK)
  pose.lift = cos(a.pitch)
}
