import { TRAITS } from '../traits'
import { among, atan2, clamp, cos, feel, luck, plan, sin, smooth, turnTo, type Animal, type Scene } from './animal'
import { bottom, clearWay, swim } from './move'
import { gapTo, menace, notice } from './senses'

/** Its own place on the slow round that the whole gathering makes. */
function station(a: Animal, s: Scene): void {
  const { home, rank } = a
  const seed = rank * 2.4 + home.heading
  const long = home.radius + 1.65 * sin(seed)
  const wide = home.radius * 0.62 + 1.15 * cos(seed)
  const turn = (s.time * a.build.cruise) / (home.radius * 0.85) + a.clock
  const u = wide * cos(turn)
  const v = long * sin(turn)
  a.goal.x = home.x + u * cos(home.heading) + v * sin(home.heading)
  a.goal.z = home.z + v * cos(home.heading) - u * sin(home.heading)
  a.goal.y = home.heading + atan2(-wide * sin(turn), long * cos(turn))
}

export function thinkLeopard(a: Animal, s: Scene): void {
  const p = a.position
  const hunter = menace(a, s, 16)
  const { person, press } = notice(a, TRAITS['Leopard shark'], s)
  const from = hunter?.position ?? person
  if (from && (hunter || press > 1) && (a.plan !== 'away' || s.time > a.until - 0.6)) {
    const off = atan2(p.x - from.x, p.z - from.z)
    // Each breaks its own way, so that the gathering bursts apart.
    a.goal.y = off + clamp(turnTo(off, a.yaw), -0.6, 0.6) + among(a, -0.55, 0.55)
    plan(a, 'away', s, among(a, 2.4, 4.6))
    feel(a, 'flee', s.time, hunter?.id ?? person?.id)
  }
  if (a.plan === 'away') {
    a.aim.yaw = a.goal.y
    a.aim.speed = 0.9 + 1.9 * smooth(0, 1.5, a.until - s.time)
    if (s.time > a.until) plan(a, 'wary', s, among(a, 5, 12))
  } else {
    if (a.plan === 'wary' && s.time > a.until) plan(a, 'round', s)
    feel(a, a.plan === 'wary' ? 'wary' : luck(a) < 0.002 ? 'feed' : a.mood === 'feed' && s.time - a.since < 6 ? 'feed' : 'cruise', s.time)
    station(a, s)
    const dx = a.goal.x - p.x
    const dz = a.goal.z - p.z
    const gap = Math.hypot(dx, dz)
    const near = 1 - smooth(1.5, 7, gap)
    a.aim.yaw = atan2(dx + sin(a.goal.y) * 3 * near, dz + cos(a.goal.y) * 3 * near)
    const along = dx * sin(a.yaw) + dz * cos(a.yaw)
    a.aim.speed = clamp(a.build.cruise + along * 0.12, 0.34, 1.05)
    if (person && press > 0.4) {
      const off = atan2(p.x - person.x, p.z - person.z)
      a.aim.yaw += turnTo(a.aim.yaw, off) * smooth(0.4, 1, press)
    }
    let u = 0
    let v = 0
    for (const b of s.animals) {
      if (b === a || b.kind !== 'leopard') continue
      const room = gapTo(a, b.position)
      if (room > 2.4) continue
      u += ((p.x - b.position.x) / (room + 0.05)) * (2.4 - room)
      v += ((p.z - b.position.z) / (room + 0.05)) * (2.4 - room)
    }
    if (u || v) a.aim.yaw += turnTo(a.aim.yaw, atan2(u, v)) * clamp(Math.hypot(u, v) * 0.3, 0, 0.6)
  }
  a.aim.yaw = clearWay(a, s, a.aim.yaw, 2.2 + a.speed)
}

export function liveLeopard(a: Animal, s: Scene): void {
  const seed = a.rank * 2.4 + a.home.heading
  // Noses at the sand now and then.
  const sniff = a.mood === 'feed' ? 0.5 + 0.5 * sin(s.time * 2.2) : 0
  a.aim.y = bottom(a, s) + 0.42 + 0.08 * sin(seed + s.time * 0.36) + 0.15 * (1 + cos(seed)) - 0.1 * sniff
  swim(a, s, a.plan === 'away' ? 2.3 : 1)
  // A slow pumping of water over the gills, wider after a sprint.
  const pant = 0.1 + 0.2 * (1 - a.stamina)
  a.jaw = clamp(pant * (0.5 + 0.5 * sin(s.time * 2.6 + seed)) + 0.55 * sniff * Number(a.mood === 'feed'))
  a.stamina = clamp(a.stamina + (a.plan === 'away' ? -0.12 : 0.03) / 60)
}
