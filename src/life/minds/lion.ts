import { TICK } from '../../sim/types'
import { TRAITS } from '../traits'
import { abs, among, atan2, clamp, cos, feel, hypot, luck, max, min, PI, plan, sin, smooth, TURN, turnTo, type Animal, type Scene } from './animal'
import { clearWay, cruiseAt, ease, head, level, swim } from './move'
import { gapTo, menace, notice } from './senses'

const SELF = TRAITS['California sea lion']
/** Seconds between the barks of a bout. */
const GAP = 0.73

/** How wide a bark holds the mouth open, by seconds since it began. */
export const gape = (since: number) => smooth(0, 0.08, since) * smooth(0.36, 0.14, since)

function roam(a: Animal, s: Scene): void {
  const turn = among(a, 0, TURN)
  const far = a.home.radius * among(a, 0.4, 1.1)
  a.goal.x = a.home.x + sin(turn) * far
  a.goal.z = a.home.z + cos(turn) * far
  a.goal.y = -among(a, 1, 4)
  plan(a, 'roam', s, 25)
}

export function thinkLion(a: Animal, s: Scene): void {
  if (a.stance) return thinkAshore(a, s)
  const p = a.position
  const hunter = menace(a, s, 34)
  if (hunter && a.plan !== 'breathe') {
    // The shallows under the ledges where the others lie.
    const ledge = s.animals.find((b) => b.stance)
    plan(a, 'refuge', s, 12)
    feel(a, 'flee', s.time, hunter.id)
    const away = atan2(p.x - hunter.position.x, p.z - hunter.position.z)
    if (ledge) head(a, ledge.position.x, ledge.position.z)
    const room = gapTo(a, hunter.position)
    // Goes wide round a shark that lies between it and the rocks.
    const past = turnTo(away + PI, a.aim.yaw)
    const berth = 1.5 * smooth(22, 9, room)
    if (abs(past) < berth) a.aim.yaw = away + PI + (past < 0 ? -berth : berth)
    if (!ledge || room < 7) a.aim.yaw = away
    a.aim.speed = gapTo(a, ledge?.position ?? p) < 14 ? 1.6 : 6.5
    a.aim.y = cruiseAt(a, s, 1.1, 0.7)
    a.aim.yaw = clearWay(a, s, a.aim.yaw, 2 + a.speed * 0.6)
    return
  }
  const { person, gap, press } = notice(a, SELF, s)
  const male = a.sex === 'male' && a.length > 1.95

  if (a.air < 6 && a.plan !== 'breathe') plan(a, 'breathe', s, 14)
  else if (person && a.plan === 'roam' && s.time > a.calm && gap < 15) {
    plan(a, 'play', s, among(a, 22, 45))
    a.calm = a.until + among(a, 30, 70)
  } else if (a.plan === 'play' && person && s.demand > 1 && (male ? press > 0.9 : press > 1.8) && luck(a) < 0.12) {
    plan(a, 'mock', s, 4)
    a.called = s.time
  }

  if (a.plan === 'breathe') {
    a.aim.speed = a.build.cruise * 0.8
    a.aim.y = s.sea.level + 1
    feel(a, 'cruise', s.time)
  } else if (a.plan === 'mock' && person) {
    feel(a, 'warn', s.time, person.id)
    head(a, person.x, person.z)
    a.aim.y = person.y
    a.aim.speed = 4.6
    // Turns aside at the last moment.
    if (gap < 2.1 || s.time > a.until) {
      a.side = luck(a) < 0.5 ? 1 : -1
      a.goal.x = a.yaw + a.side * 1.6
      plan(a, 'veer', s, 1.6)
    }
  } else if (a.plan === 'veer') {
    a.aim.yaw = a.goal.x
    a.aim.speed = 3.5
    if (s.time > a.until) roam(a, s)
  } else if (a.plan === 'play' && person && s.time < a.until) {
    feel(a, gap > 6 ? 'curious' : 'play', s.time, person.id)
    // Loops close round the swimmer, now wide and now tight, above and below.
    const round = atan2(p.x - person.x, p.z - person.z) + a.side * 1.15
    const wide = 2.9 + 0.9 * sin(s.time * 0.7 + a.rank)
    head(a, person.x + sin(round) * wide, person.z + cos(round) * wide)
    a.aim.speed = gap > 6 ? 3.4 : 2.3 + 0.7 * sin(s.time * 0.9)
    a.aim.y = min(cruiseAt(a, s, max(0.5, s.sea.level - person.y + 1.3 * sin(s.time * 0.47 + a.rank)), 0.6), s.sea.level - 0.4)
    if (luck(a) < 0.006) a.side = -a.side
    if (luck(a) < 0.014) a.pose.shift = 1e-4
  } else {
    feel(a, 'cruise', s.time)
    if (a.plan !== 'roam' || s.time > a.until || head(a, a.goal.x, a.goal.z) < 2) roam(a, s)
    head(a, a.goal.x, a.goal.z)
    a.aim.speed = a.build.cruise * (0.8 + 0.3 * sin(s.time * 0.4 + a.rank))
    a.aim.y = cruiseAt(a, s, -a.goal.y, 0.9)
    if (luck(a) < 0.004) a.pose.shift = 1e-4
  }
  if (a.plan !== 'mock') a.aim.yaw = clearWay(a, s, a.aim.yaw, 1.6 + a.speed * 0.7)
}

function thinkAshore(a: Animal, s: Scene): void {
  let nearest = Infinity
  let who
  for (const p of s.people) {
    const gap = hypot(p.x - a.position.x, p.z - a.position.z)
    if (gap > 9 || gap > nearest || abs(p.y - a.position.y) > 5) continue
    nearest = gap
    who = p
  }
  const upset = !!who && nearest < 6.5
  feel(a, upset ? 'warn' : 'rest', s.time, who?.id)
  const look = who ? clamp(turnTo(a.yaw, atan2(who.x - a.position.x, who.z - a.position.z)), -1, 1) : 0
  a.pose.look += (look - a.pose.look) * 0.14
  // `until` is when the next bout of barks begins, and `began` when the last one did.
  if (a.stance === 'sit' && (s.time > a.until || (upset && a.until - s.time > 7))) {
    a.began = s.time
    a.until = s.time + (upset ? among(a, 3, 6) : among(a, 32, 52))
  }
}

export function liveLion(a: Animal, s: Scene): void {
  a.clock += TICK
  const { pose } = a
  const t = a.clock
  if (a.stance) {
    const bout = s.time - a.began
    const n = Math.floor(bout / GAP)
    if (a.stance === 'sit' && n >= 0 && n < 3 && (a.called ?? -1) < a.began + n * GAP - 1e-6) a.called = s.time
    a.jaw = gape(s.time - (a.called ?? -9))
    pose.stretch = a.stance === 'sit' && a.mood === 'rest' ? smooth(1.5, 2.2, 3.7 - abs((t % 27) - 13)) : pose.stretch * 0.95
    pose.shift = sin(t * 0.39) * smooth(0, 1, 0.6 + sin(t * 0.28))
    return
  }
  const up = a.plan === 'breathe'
  a.air -= TICK
  const roll = a.roll
  const haste = a.plan === 'mock' || a.plan === 'veer' || a.mood === 'flee' ? 1.9 : a.plan === 'play' ? 1.5 : 1
  swim(a, s, haste, 0.26 * pose.breath)
  const p = a.position
  const top = up && p.y > level(s, p.x, p.z) - a.length * 0.24
  if (top) {
    if (pose.breath < 0.1) a.breathed = s.time
    a.until = min(a.until, s.time + 3.4)
  }
  pose.breath += (Number(top) - pose.breath) * ease(2.6)
  if (up && top && s.time > a.until - 0.1) {
    a.air = among(a, 28, 62)
    roam(a, s)
  }
  // A full roll about the long axis, for fun.
  if (pose.shift > 0) {
    pose.shift += TICK / 2.6
    const turned = TURN * (smooth(0, 1, pose.shift) - smooth(0, 1, pose.shift - TICK / 2.6))
    a.roll = turnTo(0, roll + turned * a.side)
    if (pose.shift >= 1) pose.shift = 0
  }
  const call = s.time - (a.called ?? -9)
  a.jaw = max(gape(call), a.plan === 'mock' ? 0.55 : 0, a.plan === 'play' && a.mood === 'play' ? 0.24 * smooth(0.9, 1, sin(t * 1.1)) : 0)
}
