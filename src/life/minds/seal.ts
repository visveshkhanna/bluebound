import { TICK } from '../../sim/types'
import { traitsOf } from '../traits'
import { abs, among, atan2, clamp, cos, feel, hypot, luck, max, min, PI, plan, sin, smooth, TURN, turnTo, type Animal, type Person, type Scene } from './animal'
import { clearWay, cruiseAt, ease, head, level, swim } from './move'
import { gapTo, notice, watched } from './senses'

/** Metres that a seal is owed on ice or snow, and at which it gives up its rest. */
export const ROOM = 15
const LEAVES = 5
/** Seconds of sliding into the sea, and of leaping out of it. */
const HAUL = 1.3
/** Somebody this near the hole has it to themselves. */
const TAKEN = 3.2

function near(a: Animal, s: Scene, far: number, wet?: boolean): { who: Person | undefined; gap: number } {
  let who: Person | undefined
  let gap = far
  for (const p of s.people) {
    if (wet !== undefined && p.wet !== wet) continue
    const d = gapTo(a, p)
    if (d >= gap) continue
    gap = d
    who = p
  }
  return { who, gap }
}

export function thinkSeal(a: Animal, s: Scene): void {
  if (a.plan === 'crawl') return
  if (a.stance) return rest(a, s)
  if (a.plan === 'haul' || a.plan === 'slip') return
  if (a.species === 'Leopard seal') return prowl(a, s)
  if (a.build.ice) return below(a, s)
  if (a.door || (!a.home.run && a.species !== 'Crabeater seal')) return coast(a, s)
  // A crabeater off its floe keeps near until everybody has gone.
  feel(a, 'flee', s.time)
  const { gap } = near(a, s, 45)
  const p = a.position
  if (s.time > a.until && gap > 40) {
    if (head(a, a.home.x, a.home.z) < a.home.radius + 2.2) {
      a.goal.x = a.home.x
      a.goal.z = a.home.z
      a.goal.y = a.home.depth + s.sea.level
      plan(a, 'haul', s, HAUL)
      return
    }
    a.aim.speed = 2.6
  } else {
    const round = atan2(p.x - a.home.x, p.z - a.home.z) + a.side * 0.5
    head(a, a.home.x + sin(round) * 20, a.home.z + cos(round) * 20)
    a.aim.speed = 1.4
  }
  const up = a.air < 4
  if (a.air < -4) a.air = among(a, 30, 60)
  a.aim.y = up ? s.sea.level + 0.2 : cruiseAt(a, s, 3 + sin(s.time * 0.1 + a.rank), 1)
  a.aim.yaw = clearWay(a, s, a.aim.yaw, 2.5 + a.speed * 0.6)
}

function rest(a: Animal, s: Scene): void {
  const p = a.position
  const { who, gap } = near(a, s, 32)
  const upset = !!who && gap < ROOM
  feel(a, upset ? 'warn' : 'rest', s.time, upset ? who.id : undefined)
  a.pose.look += ((who && gap < 24 ? clamp(turnTo(a.yaw, atan2(who.x - p.x, who.z - p.z)), -1.1, 1.1) : 0) - a.pose.look) * 0.12
  // Too close for too long, and one that lies by the water takes to it.
  a.nerve = clamp(a.nerve + (who && gap < LEAVES + 1.5 * who.noise ? 0.1 / 4 : -0.1 / 20))
  if (a.nerve >= 1 && a.door) {
    a.nerve = 0
    a.goal.x = a.door.x
    a.goal.z = a.door.z
    plan(a, 'crawl', s, 90)
    return
  }
  if (a.nerve >= 1 && a.home.run) {
    a.stance = undefined
    a.nerve = 0
    a.goal.x = a.home.x + sin(a.yaw) * (a.home.radius + 1.6)
    a.goal.z = a.home.z + cos(a.yaw) * (a.home.radius + 1.6)
    a.goal.y = s.sea.level - 1.1
    plan(a, 'slip', s, HAUL)
    return
  }
  if (s.time < a.until) return
  const next = luck(a)
  if (a.plan !== 'doze') plan(a, 'doze', s, among(a, 12, 45))
  else if (next < 0.4) plan(a, 'scratch', s, among(a, 3, 6))
  else if (next < 0.65) plan(a, 'yawn', s, 2.6)
  else plan(a, 'peer', s, among(a, 3, 7))
}

/** A small seal of open coasts. It looks for food on the bottom, and watches people from a distance that suits it. */
function coast(a: Animal, s: Scene): void {
  const p = a.position
  const self = traitsOf(a.species)!
  const bold = self.temperament === 'curious'
  const { person, gap, press } = notice(a, self, s)
  if (press > 1.5 && a.plan !== 'flee') {
    plan(a, 'flee', s, among(a, 5, 9))
    a.calm = a.until + among(a, 30, 60)
  }
  if (a.plan === 'flee' && s.time < a.until) {
    feel(a, 'flee', s.time, person?.id)
    if (person) a.aim.yaw = atan2(p.x - person.x, p.z - person.z) + a.side * 0.4
    a.aim.speed = 3.6
    a.aim.y = cruiseAt(a, s, 3, 0.8)
    a.aim.yaw = clearWay(a, s, a.aim.yaw, 3 + a.speed * 0.6)
    return
  }
  if (a.air < 9 && a.plan !== 'spy') {
    plan(a, 'spy', s, among(a, 7, 15))
    a.began = s.time
  }
  if (a.plan === 'spy') {
    // Hangs upright at the surface like a bottle, and has a look round.
    const { who, gap: off } = near(a, s, 45)
    feel(a, who && bold ? 'curious' : 'cruise', s.time, who?.id)
    a.aim.y = 0.3
    a.aim.speed = p.y > level(s, p.x, p.z) - a.length * 0.5 ? 0.02 : 0.9
    a.aim.yaw = who ? atan2(who.x - p.x, who.z - p.z) : a.yaw + 0.25
    if (s.time > a.until && a.air > 20) {
      if (who && bold && who.wet && off < 26 && s.time > a.calm) {
        plan(a, 'shadow', s, among(a, 20, 40))
        a.calm = a.until + among(a, 40, 90)
        s.news.push({ kind: 'noticed', animal: a, mood: 'curious', swimmer: who.id })
      } else plan(a, 'roam', s, 0)
    }
    return
  }
  if (a.plan === 'shadow' && person && s.time < a.until) {
    feel(a, 'curious', s.time, person.id)
    // Keeps behind the fins, and slides off as soon as somebody turns round.
    const behind = atan2(-person.lookX, -person.lookZ) + 0.35 * sin(s.time * 0.3 + a.rank)
    const seen = watched(a, s, person)
    const far = seen ? 6.5 : 3.1
    const gone = head(a, person.x + sin(behind) * far, person.z + cos(behind) * far)
    a.aim.speed = gone > 5 ? 2 : gone > 1 ? 1.1 : 0.2
    if (gone < 1.2) a.aim.yaw = atan2(person.x - p.x, person.z - p.z)
    if (seen && gap < 3) a.aim.yaw += a.side * 1.9
    a.aim.y = cruiseAt(a, s, max(0.8, 0.5 - person.y), 0.5)
    a.aim.yaw = clearWay(a, s, a.aim.yaw, 2.4 + a.speed * 0.6)
    return
  }
  feel(a, 'cruise', s.time)
  const alone = !s.people.some((q) => hypot(q.x - a.home.x, q.z - a.home.z) < ROOM * 2)
  if (a.door && a.plan !== 'home' && alone && s.time > a.calm && luck(a) < 0.002) plan(a, 'home', s, 120)
  if (a.plan === 'home' && a.door && alone && s.time < a.until) {
    a.aim.speed = 1.3
    a.aim.y = cruiseAt(a, s, 0.8, 0.3)
    if (head(a, a.door.x, a.door.z) < 2) {
      a.stance = 'lie'
      a.goal.x = a.home.x
      a.goal.z = a.home.z
      plan(a, 'crawl', s, 90)
      return
    }
    a.aim.yaw = clearWay(a, s, a.aim.yaw, 2)
    return
  }
  if (a.plan !== 'roam' && a.plan !== 'feed' || s.time > a.until || head(a, a.goal.x, a.goal.z) < 1.6) {
    const turn = among(a, 0, TURN), far = max(8, a.home.radius) * Math.sqrt(luck(a))
    const from = a.door ?? a.home
    a.goal.x = from.x + sin(turn) * far
    a.goal.z = from.z + cos(turn) * far
    plan(a, a.plan === 'roam' && luck(a) < 0.5 ? 'feed' : 'roam', s, 24)
  }
  head(a, a.goal.x, a.goal.z)
  // Nose along the bottom, with pauses to root about.
  const feeding = a.plan === 'feed'
  a.aim.speed = a.build.cruise * (feeding ? 0.45 + 0.3 * sin(s.time * 0.6) : 0.9 + 0.25 * sin(s.time * 0.3))
  a.aim.y = feeding ? s.topAt(p.x, p.z) + 0.35 : cruiseAt(a, s, a.home.depth, 0.9)
  a.aim.yaw = clearWay(a, s, a.aim.yaw, 2.4 + a.speed * 0.6)
}

/** Humps along on its belly between its bed and the water. */
function crawl(a: Animal, s: Scene): void {
  const p = a.position
  const dx = a.goal.x - p.x, dz = a.goal.z - p.z, gap = hypot(dx, dz)
  const t = a.clock
  a.turning = 0
  const turn = turnTo(a.yaw, atan2(dx, dz))
  a.yaw = turnTo(0, a.yaw + clamp(turn, -1.3 * TICK, 1.3 * TICK))
  const heave = max(0, sin(t * 6.5))
  const pace = a.door && hypot(a.goal.x - a.door.x, a.goal.z - a.door.z) < 0.1 ? 1.5 : 0.7
  a.speed = pace * 1.6 * heave * max(0, cos(turn))
  const ground = s.topAt(p.x, p.z), water = level(s, p.x, p.z)
  const afloat = water - ground > a.length * 0.2
  if (afloat) a.speed = 1.1
  p.x += sin(a.yaw) * a.speed * TICK
  p.z += cos(a.yaw) * a.speed * TICK
  a.pose.arch += ((afloat ? 0 : heave) - a.pose.arch) * ease(12)
  a.pose.neck += ((afloat ? 0.3 : 0.6) - a.pose.neck) * ease(3)
  const r = a.length * 0.35
  const front = s.topAt(p.x + sin(a.yaw) * r, p.z + cos(a.yaw) * r), back = s.topAt(p.x - sin(a.yaw) * r, p.z - cos(a.yaw) * r)
  p.y += (max(ground + a.length * 0.068, water - a.length * 0.07) - p.y) * ease(8)
  a.pitch += ((afloat ? 0 : clamp(atan2(front - back, 2 * r), -0.5, 0.5)) - a.pitch) * ease(5)
  a.roll *= 1 - ease(3)
  if (gap > 0.6 && s.time < a.until) return
  a.pose.arch = 0
  a.speed = 0
  if (a.door && gap < 1 && a.goal.x === a.door.x && a.goal.z === a.door.z) {
    a.stance = undefined
    a.air = among(a, 30, 50)
    a.calm = s.time + among(a, 90, 160)
    plan(a, 'roam', s, 0)
  } else plan(a, 'peer', s, 6)
}

/** A Weddell seal under the sea ice, which has to come back to a hole for every breath. */
function below(a: Animal, s: Scene): void {
  const p = a.position
  const { hole, halfway, line } = s.polar!.sheet
  const sea = s.sea.level
  const { person, gap } = notice(a, traitsOf(a.species)!, s)
  const held = (h: { x: number; z: number }) => s.people.some((q) => q.y > sea - 4 && hypot(q.x - h.x, q.z - h.z) < TAKEN)
  if (a.air < 25 && a.plan !== 'breathe') {
    plan(a, 'breathe', s)
    // The other hole will do when one is taken, and the edge when both are.
    const [x, z] = !held(hole) ? [hole.x, hole.z] : !held(halfway) ? [halfway.x, halfway.z] : [line[0]![0] - 4, line[0]![1] - 3]
    a.goal.x = x
    a.goal.z = z
  }
  if (a.plan === 'breathe') {
    feel(a, 'cruise', s.time)
    const off = head(a, a.goal.x, a.goal.z)
    a.aim.speed = off > 3 ? 1.6 : off > 0.35 ? 0.5 : 0.02
    a.aim.y = sea + (off < 0.9 ? 0.3 : off < 4 ? -2.6 : -3.4)
    return
  }
  if (person && gap < 9 && s.time > a.calm) {
    plan(a, 'look', s, among(a, 10, 18))
    a.calm = a.until + among(a, 40, 80)
    a.called = s.time
  }
  if (a.plan === 'look' && person && s.time < a.until) {
    feel(a, 'curious', s.time, person.id)
    const round = atan2(p.x - person.x, p.z - person.z) + a.side * 0.35
    head(a, person.x + sin(round) * 3.6, person.z + cos(round) * 3.6)
    a.aim.speed = gap > 4.4 ? 0.9 : 0.15
    if (gap < 4.6) a.aim.yaw = atan2(person.x - p.x, person.z - p.z)
    a.aim.y = min(sea - 1.6, person.y)
    return
  }
  feel(a, 'cruise', s.time)
  if (a.plan !== 'roam' || s.time > a.until || head(a, a.goal.x, a.goal.z) < 2) {
    const turn = among(a, 0, TURN)
    const far = a.home.radius * Math.sqrt(luck(a))
    a.goal.x = a.home.x + sin(turn) * far
    a.goal.z = a.home.z + cos(turn) * far
    a.goal.y = -among(a, 0.3, 1) * a.home.depth
    plan(a, 'roam', s, 30)
  }
  head(a, a.goal.x, a.goal.z)
  a.aim.speed = a.build.cruise * (0.8 + 0.3 * sin(s.time * 0.3))
  a.aim.y = cruiseAt(a, s, -a.goal.y, 1.2)
  a.aim.yaw = clearWay(a, s, a.aim.yaw, 2.4 + a.speed * 0.6)
  if (s.time - (a.called ?? -99) > 34 && luck(a) < 0.03) a.called = s.time
}

/** A leopard seal. Curious, large and sure of itself, and never more than that with people. */
function prowl(a: Animal, s: Scene): void {
  const p = a.position
  const self = traitsOf(a.species)!
  const { person, gap, press } = notice(a, self, s)
  if (a.air < 5 && a.plan !== 'breathe' && a.plan !== 'feint') plan(a, 'breathe', s, 16)
  if (a.plan === 'breathe') {
    feel(a, 'cruise', s.time)
    a.aim.speed = 0.7
    a.aim.y = s.sea.level + 0.3
    return
  }
  if (person && s.time > a.calm && (a.plan === 'roam' || a.plan === 'idle') && gap < 22) {
    plan(a, 'study', s, among(a, 26, 44))
    a.nerve = 0
    s.news.push({ kind: 'noticed', animal: a, mood: 'curious', swimmer: person.id })
  }
  if (a.plan === 'study' && person && s.time < a.until) {
    feel(a, gap < 5 && press > 1.4 ? 'warn' : 'curious', s.time, person.id)
    // Comes up in front of the face and hangs there, then slides round to look again.
    const swing = sin(s.time * 0.23 + a.rank) * 1.1
    const before = atan2(person.lookX, person.lookZ) + swing
    head(a, person.x + sin(before) * 3.4, person.z + cos(before) * 3.4)
    a.aim.speed = gap > 7 ? 1.9 : hypot(p.x - person.x - sin(before) * 3.4, p.z - person.z - cos(before) * 3.4) > 1 ? 1.1 : 0.25
    if (gap < 4.6) a.aim.yaw = atan2(person.x - p.x, person.z - p.z)
    a.aim.y = min(s.sea.level - 0.7, cruiseAt(a, s, max(0.8, 0.3 + s.sea.level - person.y), 1))
    // Crowded, it says so with one rush that stops short.
    if (press > 1.6) a.nerve += 0.1
    if (s.demand > 1 && a.nerve > 2.5) {
      plan(a, 'feint', s, 3)
      a.nerve = 0
      a.called = s.time
      s.news.push({ kind: 'noticed', animal: a, mood: 'warn', swimmer: person.id })
    }
    a.aim.yaw = clearWay(a, s, a.aim.yaw, 2)
    return
  }
  if (a.plan === 'feint' && person && s.time < a.until && gap > 2.7) {
    feel(a, 'warn', s.time, person.id)
    head(a, person.x, person.z)
    a.aim.y = person.y
    a.aim.speed = 4.2
    return
  }
  if (a.plan === 'study' || a.plan === 'feint') {
    a.calm = s.time + among(a, 70, 130)
    a.goal.x = p.x + sin(a.yaw + a.side * 1.9) * 40
    a.goal.z = p.z + cos(a.yaw + a.side * 1.9) * 40
    plan(a, 'roam', s, 20)
    if (person) s.news.push({ kind: 'noticed', animal: a, mood: 'gone', swimmer: person.id })
  }
  if (a.plan === 'hunt') {
    const prey = s.find(a.target ?? '')
    if (prey && !prey.stance && s.time < a.until) {
      head(a, prey.position.x, prey.position.z)
      // Quick, but a penguin that has seen it is quicker.
      a.aim.speed = min(4.6, 2.4 + 0.25 * gapTo(a, prey.position))
      a.aim.y = min(s.sea.level - 1, prey.position.y - 1)
      a.aim.yaw = clearWay(a, s, a.aim.yaw, 3)
      return
    }
    a.hunger = 0
    plan(a, 'roam', s, 0)
  }
  feel(a, 'cruise', s.time)
  a.hunger = min(1, a.hunger + 0.1 / 110)
  if (a.hunger >= 1 && !(person && gap < 30)) {
    const prey = s.animals.find((b) => b.kind === 'penguin' && !b.stance && gapTo(a, b.position) < 48)
    if (prey) {
      plan(a, 'hunt', s, 13)
      feel(a, 'charge', s.time, prey.id)
      return
    }
  }
  if (a.plan !== 'roam' || s.time > a.until || head(a, a.goal.x, a.goal.z) < 4) {
    const turn = among(a, 0, TURN)
    const far = a.home.radius * among(a, 0.3, 1)
    a.goal.x = a.home.x + sin(turn) * far
    a.goal.z = a.home.z + cos(turn) * far
    plan(a, 'roam', s, 50)
  }
  head(a, a.goal.x, a.goal.z)
  a.aim.speed = a.build.cruise * (0.85 + 0.2 * sin(s.time * 0.2))
  a.aim.y = cruiseAt(a, s, a.home.depth + 1.5 * sin(s.time * 0.13), 1.4)
  a.aim.yaw = clearWay(a, s, a.aim.yaw, 4 + a.speed * 0.6)
}

const tip = { y: 0, x: 0, z: 0 }
/** One that lies on floating ice goes up, down and over with it. */
function lean(a: Animal, s: Scene): void {
  if (!a.on || !s.ice) return
  const p = a.position
  if (a.on === 'sheet') {
    p.y = a.home.depth + s.ice.lift(p.x, p.z)
    return
  }
  s.ice.sway(a.on, s.time, tip)
  p.y = a.home.depth + tip.y + tip.x * (p.x - a.on.x) + tip.z * (p.z - a.on.z)
  a.pitch += (tip.x * sin(a.yaw) + tip.z * cos(a.yaw) - a.pitch) * ease(3)
}

/** Out of the water and back, in one heave. */
function heave(a: Animal, s: Scene, high: number): boolean {
  const left = a.until - s.time
  if (left <= TICK) return true
  const p = a.position
  const t = 1 - left / HAUL
  p.x += ((a.goal.x - p.x) * TICK) / left
  p.z += ((a.goal.z - p.z) * TICK) / left
  const climb = (a.goal.y - p.y) / left + (4 * high * (1 - t)) / HAUL
  p.y += climb * TICK
  a.pitch += (clamp(climb * 0.35, -0.8, 0.8) - a.pitch) * ease(8)
  a.beat += 5 * TICK
  return false
}

export function liveSeal(a: Animal, s: Scene): void {
  a.clock += TICK
  const { pose, position: p } = a
  const t = a.clock
  if (a.plan === 'crawl') {
    pose.moving = pose.breath = pose.look = 0
    return crawl(a, s)
  }
  if (a.stance) {
    pose.moving = pose.breath = 0
    lean(a, s)
    const awake = a.mood === 'warn' || a.plan === 'peer'
    pose.neck += (Number(awake) - pose.neck) * ease(2.2)
    pose.shift += (Number(a.plan === 'scratch') * (0.6 + 0.4 * sin(t * 7)) - pose.shift) * ease(6)
    const yawn = a.plan === 'yawn' ? sin(PI * clamp((s.time - a.began) / 2.6)) : 0
    a.jaw += (max(yawn, a.mood === 'warn' && a.nerve > 0.25 ? 0.45 + 0.2 * sin(t * 2) : 0) - a.jaw) * ease(7)
    // The flank rises and falls with slow breaths.
    pose.stretch = sin(t * 0.9) * 0.5 + 0.5
    // Some lie on their side.
    a.roll += ((a.rank % 2 && !awake ? a.side * 0.55 : 0) - a.roll) * ease(1)
    if (!a.on || a.on === 'sheet') a.pitch *= 1 - ease(3)
    return
  }
  pose.neck = pose.shift = pose.stretch = 0
  pose.moving = 1
  if (a.plan === 'haul' || a.plan === 'slip') {
    if (!heave(a, s, a.plan === 'haul' ? 1.1 : 0.25)) return
    if (a.plan === 'haul') {
      a.stance = 'lie'
      a.speed = 0
      a.yaw = a.home.heading
      plan(a, 'peer', s, 6)
    } else {
      a.breathed = s.time
      a.speed = 2
      a.air = among(a, 25, 45)
      plan(a, 'away', s, among(a, 90, 150))
    }
    return
  }
  a.air -= TICK
  const surface = level(s, p.x, p.z)
  const spying = a.plan === 'spy' && p.y > surface - a.length * 0.6
  const up = (a.plan === 'breathe' || a.air < 4 || spying) && p.y > surface - a.length * (spying ? 0.6 : 0.36)
  // In a hole it stands on end.
  const upright = spying || (a.build.ice && a.plan === 'breathe' && hypot(a.goal.x - p.x, a.goal.z - p.z) < 1.1)
  swim(a, s, a.plan === 'feint' || a.plan === 'hunt' ? 1.9 : 1, (upright ? 1.15 : 0.5) * pose.breath, upright ? 0.1 : 0)
  if (upright) a.pitch += (1.3 - a.pitch) * ease(2)
  if (up && pose.breath < 0.1) a.breathed = s.time
  if (spying) a.air = min(70, a.air + 9 * TICK)
  pose.breath += (Number(up) - pose.breath) * ease(2)
  if (a.plan === 'breathe' && up) {
    a.until = min(a.until, s.time + (a.build.ice ? 11 : 6))
    if (s.time > a.until - 0.1) {
      a.air = a.build.ice ? among(a, 120, 190) : among(a, 70, 120)
      plan(a, 'roam', s, 0)
    }
  }
  const gape = a.plan === 'feint' ? 0.9 : a.plan === 'study' && a.mood === 'warn' ? 0.65 : a.plan === 'study' ? 0.5 * smooth(0.6, 0.95, sin(t * 0.55)) : 0
  a.jaw += (gape - a.jaw) * ease(5)
  if (abs(a.roll) < 0.02 && a.plan === 'study' && luck(a) < 0.002) a.roll += a.side
}
