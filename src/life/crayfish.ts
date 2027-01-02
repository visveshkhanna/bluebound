import { Chance } from '../people/chance'
import { TICK } from '../sim/types'
import type { Lie } from '../site/stones'
import type { Visitor } from './fish/shoals'

const { hypot, atan2, sin, cos, PI, exp, min, max } = Math

/** Metres from the watcher within which they live. */
const NEAR = 26
/** Metres at which one turns to face somebody, and at which it flees. */
const FACE = 1.5
const FLEE = 0.75

export interface Crayfish {
  x: number
  z: number
  yaw: number
  length: number
  /** Phase of its steps, 0 to 1 for how high its claws are, and for how far its tail is curled. */
  step: number
  guard: number
  curl: number
  /** 0 hidden under its stone to 1 out in the open. */
  out: number
  homeX: number
  homeZ: number
  /** Under the middle of its stone. */
  underX: number
  underZ: number
  goalX: number
  goalZ: number
  wait: number
  flight: number
  /** Likes the day less the nearer this is to 1. */
  shy: number
  chance: Chance
}

const turn = (from: number, to: number) => atan2(sin(to - from), cos(to - from))

/** Crayfish among the boulders. They walk about by night, a few by day, and dart off backwards when crowded. */
export class Colony {
  readonly all: Crayfish[] = []
  /** Those near the watcher. */
  readonly near: Crayfish[] = []
  private ticks = 0

  constructor(seed: number, lies: readonly Lie[], private readonly heightAt: (x: number, z: number) => number, private readonly clear: (x: number, z: number) => boolean) {
    for (let n = 0; n < lies.length; n++) {
      const l = lies[n]!
      const chance = new Chance(seed + n * 7919)
      if (l.r < 0.5 || l.r > 3.4) continue
      const a = chance.between(0, 2 * PI)
      let d = l.r
      while (d < l.r * 1.6 && !clear(l.x + cos(a) * d, l.z + sin(a) * d)) d += 0.1
      const x = l.x + cos(a) * d, z = l.z + sin(a) * d
      const deep = -heightAt(x, z)
      if (!clear(x, z) || deep < 1.6 || deep > 26 || chance.next() > 0.45) continue
      this.all.push({
        x, z, yaw: a + PI, length: chance.between(0.09, 0.15), step: 0, guard: 0, curl: 0, out: 0,
        homeX: x, homeZ: z, underX: l.x + cos(a) * (d - 0.35), underZ: l.z + sin(a) * (d - 0.35),
        goalX: x, goalZ: z, wait: chance.between(0, 8), flight: 0, shy: chance.next(), chance,
      })
    }
  }

  tick(watcher: { x: number; z: number }, night: number, people: readonly Visitor[]): void {
    if (this.ticks++ % 30 === 0) {
      this.near.length = 0
      for (const c of this.all) if (hypot(c.x - watcher.x, c.z - watcher.z) < NEAR) this.near.push(c)
    }
    for (const c of this.near) this.move(c, night, people)
  }

  private move(c: Crayfish, night: number, people: readonly Visitor[]): void {
    let close = Infinity, px = 0, pz = 0
    for (const p of people) {
      const d = hypot(p.x - c.x, p.z - c.z, p.y - this.heightAt(c.x, c.z))
      if (d < close) { close = d; px = p.x; pz = p.z }
    }
    close -= 0.3
    const abroad = c.shy < 0.3 + 0.7 * night
    c.out += min(TICK / 2.5, max(-TICK / 2.5, (abroad ? 1 : 0) - c.out))
    if (c.flight > 0) {
      c.flight -= TICK
      // Each flick of the tail sends it back a little less far.
      const speed = 1.3 * max(0, sin(c.flight * 9)) ** 0.5
      this.go(c, sin(c.yaw) * speed * TICK, cos(c.yaw) * speed * TICK)
      c.curl += (max(0, sin(c.flight * 9)) - c.curl) * 0.3
      if (c.flight <= 0) c.wait = c.chance.between(4, 11)
      return
    }
    c.curl *= 0.9
    const facing = close < FACE
    c.guard += ((facing ? 1 : 0) - c.guard) * (1 - exp(-4 * TICK))
    if (facing) {
      c.yaw += turn(c.yaw, atan2(c.x - px, c.z - pz)) * (1 - exp(-3.5 * TICK))
      if (close < FLEE) c.flight = c.chance.between(0.7, 1.4)
      return
    }
    const dx = c.goalX - c.x, dz = c.goalZ - c.z
    if (c.wait > 0) {
      c.wait -= TICK
      return
    }
    if (hypot(dx, dz) < 0.04) {
      const a = c.chance.between(0, 2 * PI), d = c.chance.between(0.1, 1.3)
      c.goalX = c.homeX + cos(a) * d
      c.goalZ = c.homeZ + sin(a) * d
      c.wait = c.chance.between(1, 7)
      return
    }
    const off = turn(c.yaw, atan2(-dx, -dz))
    c.yaw += off * (1 - exp(-2 * TICK))
    const speed = 0.05 * max(0, cos(off))
    c.step += speed * TICK * 42
    if (!this.go(c, -sin(c.yaw) * speed * TICK, -cos(c.yaw) * speed * TICK)) c.goalX = c.x, c.goalZ = c.z
  }

  private go(c: Crayfish, dx: number, dz: number): boolean {
    const x = c.x + dx, z = c.z + dz
    if (!this.clear(x, z)) return false
    c.x = x
    c.z = z
    return true
  }
}
