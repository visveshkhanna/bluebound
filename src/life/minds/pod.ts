import { TICK } from '../../sim/types'
import { traitsOf } from '../traits'
import { among, atan2, clamp, cos, feel, hypot, max, min, mix, plan, sin, smooth, turnTo, type Animal, type Scene } from './animal'
import { bottom, clearWay, ease, keep, level, open, row } from './move'

/** Rises for breath in one series, seconds between them, and seconds of the long dive after it. */
const ROUNDS: Readonly<Partial<Record<Animal['species'], readonly [rolls: number, gap: number, dive: number]>>> = {
  'Harbour porpoise': [4, 11, 62], 'Killer whale': [4, 15, 95], Beluga: [3, 13, 66],
}

/** The nearest swimmer or boat to the pod, which hears them from afar. */
function company(s: Scene, x: number, z: number, far: number) {
  let best: { x: number; z: number; gap: number; loud: number } | undefined
  const meet = (p: { x: number; z: number }, loud: number) => {
    const gap = hypot(p.x - x, p.z - z)
    if (gap < (best?.gap ?? far)) best = { x: p.x, z: p.z, gap, loud }
  }
  for (const p of s.people) if (p.wet) meet(p, p.noise)
  for (const b of s.boats) meet(b, min(1, Math.abs(b.speed) / 4))
  for (const c of s.crafts) if (c.rider) meet(c, 0.2)
  return best
}

/** Leads the pod up and down its stretch of sea, and decides how near anyone may come. */
function lead(a: Animal, s: Scene): void {
  const pod = a.pod!, { home } = a
  const self = traitsOf(a.species)!
  const who = company(s, pod.x, pod.z, self.space * 2.2)
  const room = self.space * (1 + 0.8 * (who?.loud ?? 0))
  if (who && who.gap < room) {
    if (a.plan !== 'away') plan(a, 'away', s, among(a, 12, 22))
  } else if (who && self.temperament === 'curious' && a.plan === 'lane' && s.time > a.calm) {
    plan(a, 'look', s, among(a, 18, 30))
    a.calm = a.until + among(a, 60, 120)
  } else if (a.plan !== 'lane' && s.time > a.until) plan(a, 'lane', s)
  const off = hypot(a.goal.x - pod.x, a.goal.z - pod.z)
  if (off < max(18, home.radius)) {
    a.side = -a.side
    const run = (home.run ?? 200) / 2
    a.goal.x = home.x + sin(home.heading) * run * a.side + cos(home.heading) * among(a, -1, 1) * home.radius * 0.6
    a.goal.z = home.z + cos(home.heading) * run * a.side - sin(home.heading) * among(a, -1, 1) * home.radius * 0.6
  }
  let want = atan2(a.goal.x - pod.x, a.goal.z - pod.z)
  let pace = a.build.cruise
  if (a.plan === 'away' && who) {
    want = atan2(pod.x - who.x, pod.z - who.z)
    pace *= 1.7
  } else if (a.plan === 'look' && who) {
    // Round whoever it is, and no nearer than it likes.
    want = atan2(who.x - pod.x, who.z - pod.z) + a.side * mix(1.7, 0.25, smooth(room, room * 1.9, who.gap))
    pace *= 0.8
  }
  const most = a.build.turn * 0.1 * 0.8
  pod.yaw += clamp(turnTo(pod.yaw, want), -most, most)
  pod.speed += (pace - pod.speed) * 0.06
  const probe = { ...a, position: { x: pod.x, y: 0, z: pod.z } } as Animal
  const way = clearWay(probe, s, pod.yaw, 14 + a.length * 2)
  a.side = a.side || 1
  pod.yaw += clamp(turnTo(pod.yaw, way), -most * 2.5, most * 2.5)
  const x = pod.x + sin(pod.yaw) * pod.speed * 0.1, z = pod.z + cos(pod.yaw) * pod.speed * 0.1
  if (open(a, s, x, z)) {
    pod.x = x
    pod.z = z
  } else pod.yaw = atan2(home.x - pod.x, home.z - pod.z)
}

export function thinkPod(a: Animal, s: Scene): void {
  const chief = a.leader ? s.find(a.leader) : a
  if (!chief?.pod) {
    a.leader = undefined
    a.pod = { x: a.position.x, z: a.position.z, yaw: a.yaw, speed: a.build.cruise }
    plan(a, 'lane', s)
    return
  }
  if (a.pod) lead(a, s)
  const { pod } = chief
  // Side by side and a little behind, each in its own place.
  const phase = a.rank * 2.4
  const side = (a.rank % 2 ? 1 : -1) * Math.ceil(a.rank / 2) * a.length * 1.25 + 0.5 * sin(s.time * 0.17 + phase)
  const back = a.rank * a.length * 0.55 + 0.6 * sin(s.time * 0.11 + phase)
  keep(a, pod.x + cos(pod.yaw) * side - sin(pod.yaw) * back, pod.z - sin(pod.yaw) * side - cos(pod.yaw) * back, pod.yaw, pod.speed)
  feel(a, chief.plan === 'away' ? 'flee' : chief.plan === 'look' ? 'curious' : 'cruise', s.time)
  a.aim.speed = min(a.aim.speed, a.build.burst)
  a.aim.yaw = clearWay(a, s, a.aim.yaw, a.length + 4 + a.speed)
}

export function livePod(a: Animal, s: Scene): void {
  const { position: p, pose } = a
  const [rolls, gap, dive] = ROUNDS[a.species]!
  a.clock += TICK
  row(a, s, a.mood === 'flee' ? 1.5 : 1)
  const round = rolls * gap + dive
  const t = (((a.clock - a.rank * 1.9) % round) + round) % round
  const nth = min(rolls - 1, Math.round(max(0, t - gap / 2) / gap))
  const age = t - gap / 2 - nth * gap
  const half = 1.6 + a.length * 0.32
  const rise = smooth(-half, 0, age) * smooth(half, 0, age)
  const below = t > rolls * gap
  const low = bottom(a, s) + a.length * a.build.deep + 0.5
  const wish = below ? a.home.depth * min(1, smooth(0, 14, t - rolls * gap) * smooth(round, round - 14, t) + 0.3) : a.length * 0.5 + 0.6
  pose.dive += (wish - pose.dive) * ease(0.5)
  const surface = level(s, p.x, p.z)
  // Only the back comes out, and the fin on it.
  const top = surface - a.length * a.build.deep * 0.42
  const before = p.y
  const to = max(low, mix(min(s.sea.level - pose.dive, top - 0.3), top, rise))
  p.y += (to - p.y) * ease(rise > 0 ? 9 : 1.6)
  a.rise = (p.y - before) / TICK
  // Nose up on the way to the air, and down again as the back rolls over.
  const lean = -0.34 * clamp(age / half, -1, 1) * Math.sqrt(rise)
  a.pitch += (lean + clamp(a.rise * 0.1, -0.3, 0.3) * (1 - rise) - a.pitch) * ease(5)
  a.roll += (-clamp(a.turning * 1.2, -0.4, 0.4) - a.roll) * ease(1.5)
  pose.arch += (rise * smooth(-half * 0.3, half * 0.5, age) - pose.arch) * ease(4)
  pose.breath = rise
  a.air = round - t
  if (age >= 0 && age < TICK * 1.5 && !below) {
    a.breathed = s.time
    a.spout = { x: p.x + sin(a.yaw) * a.length * 0.36, y: surface, z: p.z + cos(a.yaw) * a.length * 0.36, yaw: a.yaw, time: s.time }
  }
}
