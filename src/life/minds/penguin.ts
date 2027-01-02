import type { ColonyPlan } from '../../site/polar'
import { TICK } from '../../sim/types'
import { TRAITS } from '../traits'
import { abs, among, atan2, clamp, cos, feel, hypot, luck, max, min, PI, plan, sin, smooth, TURN, turnTo, type Animal, type Person, type Scene } from './animal'
import { clearWay, cruiseAt, ease, head, level, row, swim } from './move'
import { notice } from './senses'

const SELF = TRAITS['Gentoo penguin']
/** Height of the middle of a body above its feet, as a share of its length. */
const STANDS = 0.315
/** Metres that they are owed on land. */
export const ROOM = 5
/** Seconds from one leap to the next on the way, the share of them in the air, and how high and how deep it goes. */
const LEAP = { every: 1.25, air: 0.27, high: 0.34, deep: 0.85 }
/** Seconds that a jump to or from the shore takes. */
const HOP = 0.62

type Way = ColonyPlan['way']

/** Length of the trodden way. */
export function wayLength(way: Way): number {
  let sum = 0
  for (let i = 1; i < way.length; i++) sum += hypot(way[i]![0] - way[i - 1]![0], way[i]![1] - way[i - 1]![1])
  return sum
}

/** The place `along` metres down the way from the nests, `aside` metres from its middle. */
export function onWay(way: Way, along: number, aside: number, out: { x: number; z: number }): void {
  let left = max(0, along)
  for (let i = 1; i < way.length; i++) {
    const [a, b] = way[i - 1]!, [c, d] = way[i]!
    const long = hypot(c - a, d - b)
    if (left > long && i < way.length - 1) {
      left -= long
      continue
    }
    const t = min(1.02, left / long)
    out.x = a + (c - a) * t + ((d - b) / long) * aside
    out.z = b + (d - b) * t - ((c - a) / long) * aside
    return
  }
}

/** How far down the way one can go before the sea covers it, by the tide. */
export function dryEnd(way: Way, s: Pick<Scene, 'topAt' | 'sea'>): number {
  const at = { x: 0, z: 0 }
  let end = wayLength(way)
  for (onWay(way, end, 0, at); end > 20 && s.topAt(at.x, at.z) < s.sea.level + 0.3; onWay(way, end, 0, at)) end -= 0.5
  return end
}

/** Where each pair has its nest: as a sunflower lays its seeds, so that each is a bill's reach from the next. */
export function nestSpots({ nests }: ColonyPlan, heightAt: (x: number, z: number) => number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = []
  for (const nest of nests) {
    for (let n = 0, made = 0; made < nest.count && n < nest.count * 8; n++) {
      const r = nest.r * 0.82 * Math.sqrt((n + 0.5) / (nest.count * 1.6)), turn = n * 2.39996
      const x = nest.x + r * sin(turn) + 0.3 * sin(n * 7.1), z = nest.z + r * cos(turn) + 0.3 * cos(n * 5.3)
      if (heightAt(x, z) < 1.5) continue
      out.push({ x, z })
      made++
    }
  }
  return out
}

/** The nearest person who is not in the water. */
function visitor(a: Animal, s: Scene, far: number): { who: Person | undefined; gap: number } {
  let who: Person | undefined
  let gap = far
  for (const p of s.people) {
    const d = hypot(p.x - a.position.x, p.z - a.position.z)
    if (d >= gap || p.y - p.height * 0.6 > a.position.y + 3) continue
    gap = d
    who = p
  }
  return { who, gap }
}

/** Steps along on foot, or on the belly where the snow runs down. */
function waddle(a: Animal, yaw: number, pace: number): void {
  const p = a.position
  a.speed += clamp(pace - a.speed, -2.5 * TICK, 1.2 * TICK)
  a.yaw = turnTo(0, a.yaw + clamp(turnTo(a.yaw, yaw), -2.6 * TICK, 2.6 * TICK) * (0.4 + a.speed))
  const turned = cos(turnTo(a.yaw, yaw))
  const step = a.speed * TICK * max(0, turned)
  p.x += sin(a.yaw) * step
  p.z += cos(a.yaw) * step
  a.beat += (a.pose.shift > 0.5 ? 2 : 11.5) * min(1, a.speed * 2.2) * TICK
}

function stand(a: Animal, s: Scene, rate = 9): void {
  const { x, z } = a.position
  const r = 0.3
  const along = s.topAt(x + sin(a.yaw) * r, z + cos(a.yaw) * r) - s.topAt(x - sin(a.yaw) * r, z - cos(a.yaw) * r)
  const flat = a.pose.shift
  const high = a.length * (STANDS * (1 - flat) + 0.12 * flat)
  a.position.y += (s.topAt(x, z) + high - a.position.y) * ease(rate)
  a.pitch += (flat * atan2(along, 2 * r) - a.pitch) * ease(6)
  a.roll *= 1 - ease(6)
  a.pose.moving *= 1 - ease(7)
  a.pose.breath = 0
}

/** Jumps in an arc to `goal`, and tells when it is there. */
function hop(a: Animal, high: number, s: Scene, seconds = HOP): boolean {
  const left = a.until - s.time
  if (left <= TICK) return true
  const p = a.position
  const share = TICK / left
  p.x += (a.goal.x - p.x) * share
  p.z += (a.goal.z - p.z) * share
  const t = 1 - left / seconds
  const climb = (a.goal.y - p.y) / left + 4 * high * (1 - t) / seconds
  p.y += climb * TICK
  a.pitch += (clamp(climb * 0.45, -1, 1) - a.pitch) * ease(12)
  a.beat += 9 * TICK
  return false
}

const raft = (a: Animal, s: Scene) => plan(a, 'raft', s, among(a, 9, 34))

function wander(a: Animal, s: Scene, what: string, seconds: number): void {
  const { sea } = s.polar!.colony
  const turn = among(a, 0, TURN)
  const far = sea.r * Math.sqrt(luck(a))
  a.goal.x = sea.x + sin(turn) * far
  a.goal.z = sea.z + cos(turn) * far
  a.goal.y = -among(a, 3, 13)
  plan(a, what, s, seconds)
}

/** A leopard seal on the hunt, or swimming near. */
function chased(a: Animal, s: Scene): Animal | undefined {
  for (const b of s.animals) {
    if (b.species !== 'Leopard seal' || b.stance) continue
    if (hypot(b.position.x - a.position.x, b.position.z - a.position.z) < (b.plan === 'hunt' ? 20 : 7)) return b
  }
  return undefined
}

export function thinkPenguin(a: Animal, s: Scene): void {
  if (a.stance) return a.nest === 'parent' || a.nest === 'chick' ? keepNest(a, s) : walk(a, s)
  if (a.plan === 'ashore' || a.plan === 'plunge') return
  const p = a.position
  const foe = chased(a, s)
  if (foe) {
    feel(a, 'flee', s.time, foe.id)
    const away = atan2(p.x - foe.position.x, p.z - foe.position.z)
    if (a.plan !== 'travel') plan(a, 'travel', s, 7)
    a.until = max(a.until, s.time + 3)
    a.goal.x = p.x + sin(away) * 60
    a.goal.z = p.z + cos(away) * 60
  }
  const { person, gap, press } = notice(a, SELF, s)
  const { sea } = s.polar!.colony
  if (!foe && press > 1.3 && a.plan !== 'travel') {
    feel(a, 'flee', s.time, person!.id)
    const away = atan2(p.x - person!.x, p.z - person!.z)
    a.goal.x = p.x + sin(away) * 30
    a.goal.z = p.z + cos(away) * 30
    plan(a, 'travel', s, among(a, 4, 7))
  }
  // Somebody who floats quietly is worth a look.
  if (person && a.plan === 'raft' && s.time > a.calm && gap < 16 && person.noise < 0.4 && luck(a) < 0.1) {
    plan(a, 'inspect', s, among(a, 12, 24))
    a.calm = a.until + among(a, 30, 80)
  }
  if (a.plan === 'inspect' && person && s.time < a.until) {
    feel(a, 'curious', s.time, person.id)
    const round = atan2(p.x - person.x, p.z - person.z) + a.side * 0.9
    const wide = 3.1 + 0.8 * sin(s.time * 0.5 + a.rank)
    head(a, person.x + sin(round) * wide, person.z + cos(round) * wide)
    a.aim.speed = gap > 6 ? 3.2 : 2
    a.aim.y = min(s.sea.level - 0.5, cruiseAt(a, s, max(0.6, 1 + s.sea.level - person.y + 1.1 * sin(s.time * 0.6 + a.rank)), 0.6))
    a.aim.yaw = clearWay(a, s, a.aim.yaw, 1.2 + a.speed * 0.5)
    return
  }
  const far = head(a, a.goal.x, a.goal.z)
  if (s.time > a.until || (far < 3 && a.plan !== 'raft')) {
    if (!foe) feel(a, 'cruise', s.time)
    const next = luck(a)
    if (a.plan === 'raft') {
      if (next < 0.2 && a.rank % 3) {
        beyond(a, s.polar!.colony, 7, among(a, -3, 3))
        plan(a, 'home', s, 60)
      } else wander(a, s, next < 0.72 ? 'dive' : 'travel', among(a, 24, 50))
    } else if (a.plan === 'home' && far < 6) {
      plan(a, 'land', s, 9)
      beyond(a, s.polar!.colony, -12, 0)
    } else raft(a, s)
    head(a, a.goal.x, a.goal.z)
  }
  if (a.plan === 'raft') {
    a.aim.speed = 0.16
    a.aim.y = s.sea.level
    a.aim.yaw = a.yaw + 0.5 * sin(s.time * 0.3 + a.rank * 2)
    if (hypot(p.x - sea.x, p.z - sea.z) > sea.r) a.aim.yaw = atan2(sea.x - p.x, sea.z - p.z)
  } else if (a.plan === 'dive') {
    a.aim.speed = a.build.cruise * (1.1 + 0.35 * sin(s.time * 0.9 + a.rank))
    // Up for a breath at the end.
    a.aim.y = a.until - s.time < 5 ? s.sea.level - 0.4 : cruiseAt(a, s, -a.goal.y, 1)
    if (luck(a) < 0.03) a.aim.yaw += among(a, -1, 1)
  } else {
    a.aim.speed = a.plan === 'land' ? 3.6 : a.mood === 'flee' ? 5.4 : 3.3
    a.aim.y = s.sea.level - 0.45
  }
  if (a.plan !== 'land') a.aim.yaw = clearWay(a, s, a.aim.yaw, 1.4 + a.speed * 0.7)
}

/** Heads for so many metres out to sea from where the colony lands, and so many aside. Less than none is ashore. */
function beyond(a: Animal, { way, landing }: ColonyPlan, out: number, aside: number): void {
  const [x, z] = way.at(-1)!
  const u = landing.x - x, v = landing.z - z, long = hypot(u, v) || 1
  a.goal.x = landing.x + (u * out - v * aside) / long
  a.goal.z = landing.z + (v * out + u * aside) / long
}

function walk(a: Animal, s: Scene): void {
  const { way } = s.polar!.colony
  const p = a.position
  const { who, gap } = visitor(a, s, 14)
  a.pose.look += ((who && gap < 9 ? clamp(turnTo(a.yaw, atan2(who.x - p.x, who.z - p.z)), -1.2, 1.2) : 0.5 * sin(s.time * 0.4 + a.rank * 3) * Number(a.speed < 0.1)) - a.pose.look) * 0.3
  if (who && gap < 2.2 && a.plan !== 'inquire') {
    feel(a, 'flee', s.time, who.id)
    a.aim.yaw = atan2(p.x - who.x, p.z - who.z)
    a.aim.speed = 0.75
    return
  }
  const end = dryEnd(way, s)
  const on = { x: 0, z: 0 }
  const aside = ((a.rank % 5) - 2) * 0.24
  const follow = (way_: 1 | -1) => {
    const at = a.home.run ?? 0
    onWay(way, at + way_ * 1.6, aside, on)
    // They wait for whoever stands in their way, and go on once it is free.
    const shut = who && hypot(who.x - on.x, who.z - on.z) < 2.6
    feel(a, shut ? 'warn' : 'cruise', s.time, shut ? who.id : undefined)
    const off = head(a, on.x, on.z)
    a.aim.speed = shut ? 0 : a.pose.shift > 0.4 ? 1.5 : 0.48 + 0.05 * (a.rank % 3)
    if (off < 1.7) a.home.run = at + way_ * 0.35
  }
  const still = who && who.speed < 0.15 && gap < 13 && gap > 2
  if (still && a.rank % 2 === 0 && s.time > a.calm && (a.plan === 'climb' || a.plan === 'descend') && luck(a) < 0.09) {
    a.goal.y = a.plan === 'climb' ? 1 : 0
    plan(a, 'inquire', s, among(a, 30, 44))
    a.calm = a.until + 70
  }
  switch (a.plan) {
    case 'inquire':
      // Nobody may walk up to a penguin. It may walk up to whoever waits.
      if (!who || who.speed > 0.5 || s.time > a.until) {
        plan(a, a.goal.y ? 'climb' : 'descend', s)
        return
      }
      feel(a, 'curious', s.time, who.id)
      head(a, who.x, who.z)
      a.aim.speed = gap > 1.5 ? 0.42 : 0
      return
    case 'preen':
      a.aim.speed = 0
      a.aim.yaw = a.yaw
      if (s.time > a.until) plan(a, 'climb', s)
      return
    case 'climb':
      follow(-1)
      if ((a.home.run ?? 0) < a.goal.z) plan(a, 'visit', s, among(a, 25, 80))
      return
    case 'visit':
      a.aim.speed = 0
      if (s.time > a.until) plan(a, 'descend', s)
      return
    case 'descend': {
      follow(1)
      if ((a.home.run ?? 0) > end - 2.2) plan(a, 'brink', s, among(a, 12, 30))
      return
    }
    case 'enter':
      head(a, a.goal.x, a.goal.z)
      a.aim.speed = 0.7
      return
    default: {
      // At the edge nobody wants to be first, and then nobody wants to be last.
      a.aim.speed = 0
      const went = s.animals.some((b) => b.kind === 'penguin' && b.plan === 'plunge' && hypot(b.position.x - p.x, b.position.z - p.z) < 9)
      const waiting = s.animals.reduce((n, b) => n + Number(b.kind === 'penguin' && b.plan === 'brink' && hypot(b.position.x - p.x, b.position.z - p.z) < 9), 0)
      if (!(went && luck(a) < 0.4) && !(s.time > a.until || (waiting > 3 && luck(a) < 0.03))) return
      plan(a, 'enter', s)
      beyond(a, s.polar!.colony, 22, among(a, -2, 2))
    }
  }
}

function keepNest(a: Animal, s: Scene): void {
  const p = a.position
  const { who, gap } = visitor(a, s, 12)
  const look = who && gap < 10 ? turnTo(a.yaw, atan2(who.x - p.x, who.z - p.z)) : 0.8 * sin(s.time * 0.23 + a.rank * 2.1)
  a.pose.look += (clamp(look, -1.3, 1.3) - a.pose.look) * 0.2
  feel(a, who && gap < ROOM ? 'warn' : 'rest', s.time, who?.id)
  a.aim.speed = 0
  if (a.nest === 'chick') {
    // Small ones shuffle about close to the nest, and hurry back to it.
    if (s.time > a.until) {
      a.goal.x = a.home.x + among(a, -1, 1)
      a.goal.z = a.home.z + among(a, -1, 1)
      plan(a, 'potter', s, among(a, 5, 18))
    }
    if (who && gap < 6) {
      a.goal.x = a.home.x
      a.goal.z = a.home.z
    }
    if (head(a, a.goal.x, a.goal.z) > 0.25) a.aim.speed = who && gap < 6 ? 0.5 : 0.22
    return
  }
  if (s.time > a.until) {
    plan(a, a.plan === 'sit' ? (luck(a) < 0.55 ? 'call' : 'tend') : 'sit', s, a.plan === 'sit' ? among(a, 4, 7) : among(a, 14, 60))
    if (a.plan === 'call') a.called = s.time
    if (a.plan === 'tend') a.aim.yaw = a.yaw + among(a, -1.2, 1.2)
  }
}

export function livePenguin(a: Animal, s: Scene): void {
  a.clock += TICK
  const { pose, position: p } = a
  if (a.stance) {
    const nests = a.nest === 'parent' || a.nest === 'chick'
    const downhill = a.plan === 'descend' && p.y > 3.5 && a.rank % 3 === 0 && a.mood !== 'warn'
    pose.shift += (Number(downhill) - pose.shift) * ease(3)
    if (!nests || a.nest === 'chick') waddle(a, a.aim.yaw, a.aim.speed)
    else a.yaw = turnTo(0, a.yaw + clamp(turnTo(a.yaw, a.aim.yaw), -0.8 * TICK, 0.8 * TICK))
    stand(a, s)
    // 0 upright and 1 flat on the eggs.
    pose.lift += (Number(a.nest === 'parent' && a.plan === 'sit') - pose.lift) * ease(2)
    pose.stretch += (Number(a.plan === 'call') - pose.stretch) * ease(4)
    pose.dive += (Number(a.plan === 'preen' || a.plan === 'tend' || (a.plan === 'visit' && a.rank % 2 === 0)) - pose.dive) * ease(3)
    pose.effort += (Number(a.mood === 'warn' && nests) * 0.5 - pose.effort) * ease(4)
    a.jaw = pose.stretch > 0.5 ? 0.6 + 0.4 * sin(s.time * 9) : a.mood === 'warn' && nests ? 0.5 : 0
    if (a.plan === 'enter' && s.topAt(p.x, p.z) < s.sea.level + 0.12) {
      a.stance = undefined
      a.goal.x = p.x + sin(a.yaw) * 1.5
      a.goal.z = p.z + cos(a.yaw) * 1.5
      a.goal.y = max(s.topAt(a.goal.x, a.goal.z) + 0.16, s.sea.level - 0.4)
      plan(a, 'plunge', s, HOP)
    }
    return
  }
  pose.stretch = pose.dive = pose.lift = pose.shift = 0
  pose.moving += (1 - pose.moving) * ease(10)
  if (a.plan === 'plunge') {
    if (hop(a, 0.3, s)) {
      a.breathed = s.time
      a.speed = 1.6
      wander(a, s, 'dive', among(a, 20, 40))
    }
    return
  }
  if (a.plan === 'ashore') {
    if (hop(a, 0.55, s)) {
      a.stance = 'sit'
      a.speed = 0.3
      a.home.run = dryEnd(s.polar!.colony.way, s) - 1
      // How far up it goes.
      a.goal.z = [1, 48, 30][a.rank % 3]!
      plan(a, 'preen', s, among(a, 8, 26))
    }
    return
  }
  if (a.plan === 'travel' || a.plan === 'home' || a.plan === 'land') {
    row(a, s, 1.5)
    const surface = level(s, p.x, p.z)
    const round = ((a.clock + a.rank * 0.37) % LEAP.every) / LEAP.every
    const deep = min(LEAP.deep, max(0.1, surface - s.topAt(p.x, p.z) - 0.3))
    const fast = smooth(2.2, 3.1, a.speed)
    const u = round / LEAP.air, v = (round - LEAP.air) / (1 - LEAP.air)
    const y = round < LEAP.air ? 4 * LEAP.high * u * (1 - u) * fast : -deep * sin(PI * v) * (0.4 + 0.6 * fast)
    const before = p.y
    p.y = max(p.y + (surface + y - 0.05 - p.y) * ease(26), s.topAt(p.x, p.z) + 0.1)
    const climb = (p.y - before) / TICK
    a.pitch += (clamp(atan2(climb, max(1.5, a.speed)), -0.9, 0.9) - a.pitch) * ease(14)
    a.roll *= 1 - ease(5)
    // Glides through the air, and works its wings under water.
    pose.effort = round < LEAP.air ? 0.1 : 1
    pose.breath = 0
    if (round < 0.05) a.breathed = s.time
    if (a.plan !== 'land') return
    const shore = shoreAhead(a, s)
    if (shore === undefined) return
    a.goal.x = p.x + sin(a.yaw) * shore
    a.goal.z = p.z + cos(a.yaw) * shore
    a.goal.y = s.topAt(a.goal.x, a.goal.z) + a.length * STANDS
    plan(a, 'ashore', s, HOP)
    return
  }
  const floats = a.plan === 'raft'
  swim(a, s, a.plan === 'inspect' ? 1.5 : 1.15, 0, floats ? 0.14 : 0)
  pose.breath += (Number(floats && p.y > level(s, p.x, p.z) - 0.25) - pose.breath) * ease(3)
  if (floats) {
    // Bathes, rolling and beating the water.
    const wash = smooth(0.75, 0.95, sin(s.time * 0.5 + a.rank * 1.7))
    a.roll += wash * 0.5 * sin(s.time * 6) * ease(8)
    pose.effort += (wash * 0.8 - pose.effort) * ease(4)
  }
}

/** Metres to dry ground, once it is near enough to jump to. */
function shoreAhead(a: Animal, s: Scene): number | undefined {
  const { x, z } = a.position
  const sea = s.sea.level
  for (let d = 0.6; d < 2.6; d += 0.3) if (s.topAt(x + sin(a.yaw) * d, z + cos(a.yaw) * d) > sea + 0.14) return d + 0.25
  // Too shallow to swim on, and still some way from dry ground.
  return abs(s.topAt(x, z) - sea) < 0.5 ? 2.2 : undefined
}
