import { TICK, type Mood } from '../../sim/types'
import { traitsOf } from '../traits'
import { abs, among, atan2, clamp, cos, feel, hypot, luck, max, min, mix, plan, sin, smooth, TURN, turnTo, type Animal, type Person, type Scene } from './animal'
import { clearWay, cruiseAt, ease, head, inside, swim } from './move'
import { gapTo, know, perceive, plain, visibility, watched } from './senses'

/** By demand, 1 to 5. */
export const BOLD = [0, 0.6, 0.8, 1.3, 1.9] as const
/** How sure of itself a hunter may get. Below `BLUFF` it only looks. */
const MOST = [0.35, 0.86, 1, 1, 1] as const
const BLUFF = 0.62
const CHARGE = 0.82
/** Chance that a charge is meant, and that being stared down turns it. */
const MEANT = [0, 0, 0.55, 0.75, 0.9] as const
const COWED = [1, 1, 0.55, 0.35, 0.18] as const
/** Metres a second over the last stretch. Slower than the real animals, or nobody could ever react. */
const RUSH = [0, 4, 4.6, 5.6, 6.8] as const
/** Share of full health that a shove with the flank takes. */
const BUMP = 0.03
/** Seconds before it thinks of biting again. */
const SATED = [0, 0, 240, 150, 90] as const
/** Seconds that must pass between first noticing somebody and the first charge, and the shortest warning a charge gives. */
export const WARNING = 14
export const WINDOW = 1.7
/** Seconds it gathers itself when it comes from out of sight. */
const BEHIND = 2

/** Metres ahead of the middle of a swimmer, just before the eyes, where it closes its jaws when it comes from out of sight. */
const FACE = 1.1

/** Good looks at it that somebody gets before it may charge them. */
const LOOKS = [Infinity, 2, 2, 2, 1] as const
/** Seconds in plain view that make a good look, and after which a longer one counts again. */
const LOOK = 0.8
const AGAIN = 6

const at = (by: readonly number[], demand: number) => by[clamp(Math.round(demand), 1, 5) - 1]!

/** How a swimmer makes a hunter feel, as a change of nerve a second. */
export function tempt(a: Animal, s: Scene, p: Person): number {
  const visible = visibility(s, p.x, p.z)
  const murk = 1 - smooth(6, 18, visible)
  const fleeing = p.speed > 1.5 && (p.vx * (p.x - a.position.x) + p.vz * (p.z - a.position.z)) > 0
  const up = 0.05 * p.noise + 0.075 * p.blood + 0.011 * Number(p.company === 0) + 0.017 * s.dusk + 0.012 * (1 - s.light) + 0.01 * murk +
    0.022 * Number(fleeing) + 0.014 * a.hunger
  const down = 0.034 * Number(watched(a, s, p)) + 0.016 * (1 - smooth(0.1, 0.4, p.noise)) + 0.008 * min(3, p.company) + 0.03 * smooth(-2, -1, s.terrain.heightAt(p.x, p.z) - s.sea.level)
  return up * at(BOLD, s.demand) * (a.species === 'Caribbean reef shark' ? 0.75 : 1) - down / max(0.6, at(BOLD, s.demand))
}

function tell(a: Animal, s: Scene, mood: 'curious' | 'warn' | 'stalk' | 'charge' | 'gone', swimmer: string): void {
  s.news.push({ kind: 'noticed', animal: a, mood, swimmer })
}

function become(a: Animal, s: Scene, what: string, mood: Mood, seconds = Infinity): void {
  const before = a.mood
  plan(a, what, s, seconds)
  feel(a, mood, s.time, a.target)
  if (a.target && mood !== before && (mood === 'curious' || mood === 'warn' || mood === 'stalk' || mood === 'charge')) tell(a, s, mood, a.target)
}

function drop(a: Animal, s: Scene): void {
  if (a.target) tell(a, s, 'gone', a.target)
  a.target = undefined
}

/** Turns tail. It may come back later, unless it has had enough. */
export function breakOff(a: Animal, s: Scene, seconds: number): void {
  drop(a, s)
  plan(a, 'retreat', s, seconds)
  feel(a, 'flee', s.time)
  a.calm = s.time + seconds + among(a, 12, 30)
}

function patrol(a: Animal, s: Scene): void {
  const { home } = a
  if (hypot(a.goal.x - a.position.x, a.goal.z - a.position.z) < a.length * 1.6 || s.time > a.until) {
    for (let n = 0; n < 8; n++) {
      const turn = a.yaw + among(a, -1.5, 1.5)
      const far = among(a, 0.5, 1) * home.radius
      a.goal.x = home.x + sin(turn) * far
      a.goal.z = home.z + cos(turn) * far
      if (s.terrain.heightAt(a.goal.x, a.goal.z) < -a.build.draft - 0.5 && inside(s.water, a.goal.x, a.goal.z)) break
    }
    // A hull with somebody on it is worth a look from below, now and then, and no more than that.
    const hull = s.crafts.find((c) => c.rider && hypot(c.x - a.position.x, c.z - a.position.z) < 45)
    if (hull && luck(a) < 0.4 && s.terrain.heightAt(hull.x, hull.z) < s.sea.level - a.build.draft - 1.5) {
      a.goal.x = hull.x
      a.goal.z = hull.z
    }
    plan(a, 'patrol', s, 60)
  }
  head(a, a.goal.x, a.goal.z)
  a.aim.speed = a.build.cruise
  a.aim.y = cruiseAt(a, s, home.depth, a.length * 0.28)
}

/** The swimmer worth its while, if any. Once it has settled on one it keeps to them. */
function choose(a: Animal, s: Scene): Person | undefined {
  const traits = traitsOf(a.species)!
  let best: Person | undefined
  let most = 0.05
  for (const p of s.people) {
    if (!p.wet) continue
    const clear = perceive(a, traits, s, p)
    if (clear <= 0) continue
    know(a, s, p)
    const worth = clear * (1 + p.noise + 2 * p.blood + 0.6 * Number(p.hunted)) * (p.id === a.target ? 2 : 1)
    if (worth <= most) continue
    most = worth
    best = p
  }
  return best
}

/** Counts the good looks that somebody has had at it. */
function show(a: Animal, s: Scene, it: Person): void {
  if (plain(a, s, it)) {
    const looks = Math.floor((a.sight - LOOK) / AGAIN)
    a.sight += 0.1
    if (Math.floor((a.sight - LOOK) / AGAIN) > looks) a.shown++
    a.looked = s.time
  } else if (s.time - a.looked > 1.5) a.sight = 0
}

/** Swims round somebody `wide` metres off and keeps up with them, so that it comes across in front of their eyes. */
function parade(a: Animal, s: Scene, it: Person, wide: number): void {
  const p = a.position
  const out = atan2(p.x - it.x, p.z - it.z)
  const front = turnTo(out, atan2(it.lookX, it.lookZ))
  const left = (front * a.side + TURN) % TURN
  // The other way round is much shorter.
  if (left > 4.4 && s.time - a.looked > 5 && luck(a) < 0.05) a.side = -a.side
  const lean = clamp((hypot(p.x - it.x, p.z - it.z) - wide) * 0.35, -1.1, 1.1)
  const pace = mix(a.build.cruise * 1.25, 2.9, smooth(0.6, 1.3, abs(front)))
  const x = it.vx + pace * (a.side * cos(out) * cos(lean) - sin(out) * sin(lean))
  const z = it.vz - pace * (a.side * sin(out) * cos(lean) + cos(out) * sin(lean))
  a.aim.yaw = atan2(x, z)
  a.aim.speed = clamp(hypot(x, z), a.build.cruise * 0.8, 4.2)
}

export function thinkHunter(a: Animal, s: Scene): void {
  a.hunger = clamp(a.hunger + 0.0002)
  const gone = a.visitor && a.home.run !== undefined && s.time > a.home.run
  const p = a.position

  if (a.plan === 'retreat' || a.plan === 'leave') {
    const last = Object.values(a.memory).reduce((best: { at: number; x: number; z: number } | undefined, m) => (!best || m.at > best.at ? m : best), undefined)
    a.aim.yaw = last ? atan2(p.x - last.x, p.z - last.z) : a.yaw
    a.aim.speed = a.plan === 'leave' ? a.build.cruise * 1.3 : 3.4 * smooth(-4, 3, a.until - s.time) + a.build.cruise * 0.5
    a.aim.y = cruiseAt(a, s, a.home.depth + 2, a.length * 0.25)
    a.aim.yaw = clearWay(a, s, a.aim.yaw, a.length + a.speed * 2)
    if (a.plan === 'retreat' && s.time > a.until) {
      a.plan = gone || a.pushed > 1 ? 'leave' : 'patrol'
      a.until = a.plan === 'leave' ? Infinity : 0
      a.home.x = mix(a.home.x, p.x, 0.5)
      a.home.z = mix(a.home.z, p.z, 0.5)
      feel(a, 'cruise', s.time)
    }
    return
  }

  const prey = s.time > a.calm ? choose(a, s) : undefined
  const known = a.target ? s.people.find((q) => q.id === a.target) : undefined
  if (!prey && (!known || !known.wet || s.time - (a.memory[known.id]?.at ?? 0) > 6)) {
    if (a.target) {
      drop(a, s)
      plan(a, 'patrol', s, 0)
      a.calm = s.time + 15
    }
    a.nerve = max(0, a.nerve - 0.006)
    if (gone) {
      a.plan = 'leave'
      a.until = Infinity
      return
    }
    feel(a, 'cruise', s.time)
    patrol(a, s)
    a.aim.yaw = clearWay(a, s, a.aim.yaw, a.length + a.speed * 2)
    return
  }
  const it = (a.plan === 'charge' && known?.wet ? known : undefined) ?? prey ?? known!
  const gap = gapTo(a, it)
  if (a.target !== it.id) {
    a.target = it.id
    a.nerve = min(a.nerve, 0.2)
    a.goal.y = s.time
    a.shown = a.sight = 0
    a.looked = -Infinity
    become(a, s, 'circle', 'curious', among(a, 26, 48))
    // Starts round the side that it is already turned to, or the shorter way to the front of a player.
    a.side = turnTo(a.yaw, atan2(it.x - p.x, it.z - p.z)) > 0 ? -1 : 1
    if (it.hunted) a.side = turnTo(atan2(p.x - it.x, p.z - it.z), atan2(it.lookX, it.lookZ)) < 0 ? -1 : 1
  }
  a.nerve = clamp(a.nerve + tempt(a, s, it) * 0.1, 0, it.hunted ? at(MOST, s.demand) : 0.5)
  show(a, s, it)
  const unseen = it.hunted && a.shown < at(LOOKS, s.demand) && s.demand > 1
  // Passes only somebody who has seen it, and from where they can watch it come.
  const shows = !it.hunted || s.demand < 2 || (a.shown > 0 && ((p.x - it.x) * it.lookX + (p.z - it.z) * it.lookZ > -0.35 * gap || s.time - a.began > 16))
  const edge = clamp(visibility(s, it.x, it.z) * 0.62, 4.5, 14)
  const out = atan2(p.x - it.x, p.z - it.z)
  // Shows its fin to somebody at the surface, who would not see it coming otherwise.
  const shallow = it.y > s.sea.level - 0.8 && s.sea.level + (0.03 - a.build.deep) * a.length - 0.06

  if (a.plan === 'circle' || a.plan === 'close') {
    if (unseen) parade(a, s, it, clamp(visibility(s, it.x, it.z) * 0.5, 3.4, min(it.over ? 5 : 6.5, a.length * 2)))
    else {
      const wide = a.plan === 'close' ? mix(edge * 0.6, 3.6, smooth(0.5, 0.85, a.nerve)) : edge
      const round = out + a.side * clamp(3.4 / max(2, gap), 0.3, 0.9)
      head(a, it.x + sin(round) * wide, it.z + cos(round) * wide)
      a.aim.speed = a.build.cruise * (a.plan === 'close' ? 1.5 : 1.15) + smooth(wide, wide * 2.2, gap) * 1.2
    }
    a.aim.y = ((unseen || a.plan === 'close' || sin(s.time * 0.3 + a.rank) > 0.1) && shallow) || cruiseAt(a, s, max(0.9, s.sea.level - it.y + (a.plan === 'close' ? 0.4 : 1.6)), a.length * 0.24)
    // Somebody it cannot get at, such as in the shallows, is not followed or warned, however tempting.
    if (a.plan === 'circle' && a.nerve > 0.45 && gap < edge * 2) become(a, s, 'close', 'stalk', 40)
    else if (a.plan === 'close' && (a.nerve < 0.33 || gap > edge * 2.6)) become(a, s, 'circle', 'curious', among(a, 14, 24))
    else if (a.plan === 'close' && a.nerve > BLUFF && shows && s.time - a.began > 5 && gap < edge * 1.5) {
      a.goal.x = 0
      become(a, s, 'pass', 'warn', 9)
    } else if (a.plan === 'circle' && s.time > a.until) {
      // Nothing came of it.
      drop(a, s)
      plan(a, 'patrol', s, 0)
      a.calm = s.time + among(a, 40, 80)
      if (gone) a.home.run = s.time
    }
  } else if (a.plan === 'pass') {
    // Straight past the face at arm's length, stiff and slow, for the swimmer to see.
    const room = s.demand > 2 && a.nerve > 0.72 ? 0.55 : 1.5
    const far = room + a.length * a.build.wide
    const beside = it.hunted ? atan2(it.lookX, it.lookZ) : out + a.side * 1.45
    const soon = min(2.5, gap / max(1, a.speed))
    if (a.goal.x >= 0) head(a, it.x + it.vx * soon + sin(beside) * far, it.z + it.vz * soon + cos(beside) * far)
    a.aim.speed = a.build.cruise * 1.9
    a.aim.y = shallow || cruiseAt(a, s, max(0.6, s.sea.level - it.y), a.length * 0.2)
    if (gap < a.length * 0.5 + 0.9 && a.goal.x >= 0) {
      a.goal.x = -1
      a.until = min(a.until, s.time + 1.8)
    }
    if (room < 1 && it.hunted && a.shown && a.goal.x > -2 && gap < a.length * a.build.wide + 1) {
      a.goal.x = -2
      s.news.push({ kind: 'struck', animal: a, swimmer: it.id, harm: BUMP })
    }
    if (s.time > a.until) {
      a.goal.x = 0
      become(a, s, 'turn', 'stalk', 14)
    }
  } else if (a.plan === 'turn') {
    // Draws off far enough to come in again.
    const far = clamp(edge * 1.05, 8, 13)
    a.aim.yaw = gap < far ? out + clamp(turnTo(out, a.yaw), -0.7, 0.7) : atan2(it.x - p.x, it.z - p.z)
    a.aim.speed = a.build.cruise * (gap < far ? 2.1 : 1.2)
    a.aim.y = shallow || cruiseAt(a, s, max(1, s.sea.level - it.y + 1.4), a.length * 0.24)
    const facing = cos(turnTo(a.yaw, atan2(it.x - p.x, it.z - p.z)))
    const warned = s.time - a.goal.y > WARNING
    if (gap > far * 0.92 && facing > 0.8) {
      if (a.nerve > CHARGE && warned && s.demand > 1 && !unseen) {
        a.blind = (p.x - it.x) * it.lookX + (p.z - it.z) * it.lookZ < 0.6 * gap
        a.goal.z = luck(a) < at(MEANT, s.demand) ? 1 : 0
        become(a, s, 'charge', 'charge', a.blind ? 9 : 7)
      } else become(a, s, a.nerve > 0.45 ? 'close' : 'circle', a.nerve > 0.45 ? 'stalk' : 'curious', 30)
    } else if (s.time > a.until) become(a, s, 'close', 'stalk', 30)
  } else if (a.plan === 'charge') {
    if (s.time < (a.deflectedUntil ?? 0)) return
    const since = s.time - a.began
    const ahead = gap / max(2, a.speed)
    const on = a.blind ? FACE : 0
    const side = a.blind ? past(a, it) : 0
    head(a, it.x + it.vx * ahead * 0.6 + it.lookX * on - it.lookZ * side, it.z + it.vz * ahead * 0.6 + it.lookZ * on + it.lookX * side)
    // Gathers itself first, mouth open and side fins down, and then comes. From behind it leaves longer to be noticed by other signs.
    a.aim.speed = since < (a.blind ? BEHIND : 0.7) ? a.build.cruise : at(RUSH, s.demand)
    a.aim.y = clamp(it.y, -99, s.sea.level - a.build.deep * a.length - 0.1)
    const meant = a.goal.z > 0 && it.hunted && s.demand > 2
    // Once, just before the end, it weighs up somebody who stares straight back.
    if (gap < 4.6 + a.length * 0.4 && a.goal.z < 2) {
      if (!meant || (watched(a, s, it) && luck(a) < at(COWED, s.demand))) return veer(a, s)
      a.goal.z = 2
    }
    const facing = cos(turnTo(a.yaw, atan2(it.x - p.x, it.z - p.z)))
    if (s.time > a.until || (gap < a.length && facing < 0.2)) veer(a, s)
    return
  }
  a.aim.yaw = clearWay(a, s, a.aim.yaw, min(a.length * 0.8 + a.speed * 1.6, max(3, gap)))
}

/** Metres to the right of somebody at which it comes past their shoulder from behind. */
const past = (a: Animal, it: Person) => {
  const right = (a.position.z - it.z) * it.lookX - (a.position.x - it.x) * it.lookZ
  return (right < 0 ? -1 : 1) * (0.35 + a.length * a.build.wide * 0.8)
}

/** Gives up a charge, turning off to one side of the swimmer. */
function veer(a: Animal, s: Scene): void {
  a.nerve *= 0.55
  a.aim.yaw = a.yaw + a.side * 1.3
  breakOff(a, s, among(a, 5, 8))
}

/** Someone pushed it away. Returns whether it worked. */
export function fend(a: Animal, s: Scene): boolean {
  const sure = s.demand < 4 ? 1 : a.plan === 'charge' ? (s.demand < 5 ? 0.88 : 0.72) : 0.95
  if (s.time >= (a.deflectedUntil ?? 0) && luck(a) > sure) {
    a.deflectedUntil = s.time + 1.8
    a.until = max(a.until, a.deflectedUntil + 2)
    a.aim.yaw = a.yaw + a.side * 1.15
    a.aim.speed = a.speed = 0.65
    return false
  }
  a.deflectedUntil = 0
  a.pushed++
  a.nerve = max(0, a.nerve - 0.6)
  breakOff(a, s, among(a, 7, 11))
  a.speed = max(a.speed, 2)
  return true
}

export function liveHunter(a: Animal, s: Scene): void {
  const { pose } = a
  const charging = a.plan === 'charge'
  const warning = a.mood === 'warn'
  const it = charging || a.plan === 'bite' ? s.people.find((q) => q.id === a.target) : undefined
  // The head comes up to somebody who swims at the surface.
  const up = it?.over && (a.plan === 'bite' || chargeGap(a, s) < 1.5) ? 0.34 : 0
  swim(a, s, charging ? 2.6 : a.plan === 'retreat' || a.plan === 'bite' ? 2.2 : warning || a.plan === 'turn' || a.aim.speed > 2 ? 1.5 : 1, up, 0.03 * a.length)
  const since = s.time - a.began
  if (charging) {
    if (it && s.time >= (a.deflectedUntil ?? 0)) {
      const nose = a.length * 0.45
      const on = a.blind ? FACE : 0
      const side = a.blind ? past(a, it) : 0
      const reach = hypot(it.x + it.lookX * on - it.lookZ * side - a.position.x - sin(a.yaw) * nose * cos(a.pitch), it.y - a.position.y - sin(a.pitch) * nose,
        it.z + it.lookZ * on + it.lookX * side - a.position.z - cos(a.yaw) * nose * cos(a.pitch))
      if (reach < (a.blind ? 0.7 : 0.95) && a.goal.z === 2 && since > WINDOW && it.hunted && s.demand > 2) bite(a, s, it)
    }
  } else if (a.plan === 'bite') {
    a.aim.speed = 0.4
    if (a.blind && it) {
      // Carries on past the face and turns in across it.
      a.aim.speed = max(0, it.vx * sin(a.yaw) + it.vz * cos(a.yaw)) + 2
      head(a, it.x + it.lookX * 3.4, it.z + it.lookZ * 3.4)
    }
    a.roll += 0.1 * sin(since * 26) * (1 - since)
    if (s.time > a.until) {
      breakOff(a, s, among(a, 9, 13))
      a.calm = s.time + at(SATED, s.demand)
      // One taste is enough for most.
      if (s.demand < 4) a.home.run = s.time
    }
  }
  const hunch = warning || (charging && since < 0.9) ? 1 : 0
  pose.hunch += (hunch - pose.hunch) * ease(3)
  const breath = 0.1 + 0.07 * sin(s.time * 1.3 + a.rank)
  const show = warning ? 0.34 + 0.12 * sin(s.time * 2.3) : 0
  const gaping = charging ? mix(0.3, 1, smooth(6, 1.8, chargeGap(a, s))) : a.plan === 'bite' ? (a.blind ? 0.8 + 0.2 * cos(since * 9) : 0.5 + 0.5 * cos(since * 15)) : 0
  a.jaw += (max(breath, show, gaping) - a.jaw) * ease(charging || a.plan === 'bite' ? 11 : 4)
  a.stamina = clamp(a.stamina + (a.speed > a.build.cruise * 2.2 ? -0.07 : 0.015) * TICK)
}

function chargeGap(a: Animal, s: Scene): number {
  const it = s.people.find((q) => q.id === a.target)
  return it ? max(0, gapTo(a, it) - a.length * 0.45) : 9
}

function bite(a: Animal, s: Scene, it: Person): void {
  s.news.push({ kind: 'struck', animal: a, swimmer: it.id, harm: traitsOf(a.species)!.bite })
  a.nerve = 0
  a.hunger = 0
  plan(a, 'bite', s, a.blind ? 0.9 : 0.55)
  feel(a, 'bite', s.time, it.id)
  a.calm = s.time + at(SATED, s.demand)
}
