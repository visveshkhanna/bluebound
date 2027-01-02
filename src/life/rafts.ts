import { Chance } from '../people/chance'
import { TICK, type Vec3 } from '../sim/types'
import type { SmallLife } from '../site/sealife'

const { sin, cos, hypot, atan2, max, min, PI, exp } = Math

/** Metres at which a raft begins to edge away, and at which a bird dives. */
const EDGE = 16
const DIVE = 6

export interface Seabird extends Vec3 {
  kind: 'puffin' | 'eider'
  yaw: number
  pitch: number
  /** What it does, and seconds until it does something else. */
  doing: 'float' | 'preen' | 'dive' | 'rise' | 'flap'
  wait: number
  speed: number
  /** Phase of its wings or feet. */
  beat: number
  /** 0 folded, 1 spread. */
  wings: number
  /** Its own place in the raft. */
  u: number
  v: number
  deepest: number
  chance: Chance
}

interface Raft {
  x: number
  z: number
  home: { x: number; z: number; radius: number }
  turn: number
  birds: Seabird[]
}

const turned = (from: number, to: number) => atan2(sin(to - from), cos(to - from))

/** Sea birds afloat in loose groups. They keep together, dive for food, and dive away from whoever comes too near. */
export class Rafts {
  readonly all: Seabird[] = []
  private readonly rafts: Raft[]

  constructor(seed: number, rafts: NonNullable<SmallLife['rafts']>, private readonly heightAt: (x: number, z: number) => number, private readonly level: () => number) {
    this.rafts = rafts.map((r, k) => {
      const birds = Array.from({ length: r.count }, (_, n): Seabird => {
        const chance = new Chance(seed + k * 1013 + n * 7919)
        const a = n * 2.39996, d = 0.9 * Math.sqrt(n + 0.5) * (r.kind === 'eider' ? 1.3 : 1)
        return { kind: r.kind, x: r.x + sin(a) * d, y: 0, z: r.z + cos(a) * d, yaw: chance.between(-PI, PI), pitch: 0, doing: 'float', wait: chance.between(2, 30), speed: 0, beat: 0, wings: 0, u: sin(a) * d, v: cos(a) * d, deepest: 0, chance }
      })
      this.all.push(...birds)
      return { x: r.x, z: r.z, home: r, turn: k * 2, birds }
    })
  }

  tick(people: readonly Vec3[]): void {
    const level = this.level()
    for (const raft of this.rafts) {
      raft.turn += TICK * 0.006
      let wantX = raft.home.x + sin(raft.turn) * raft.home.radius, wantZ = raft.home.z + cos(raft.turn) * raft.home.radius
      for (const p of people) {
        const gap = hypot(p.x - raft.x, p.z - raft.z)
        if (gap > EDGE + 6) continue
        wantX = raft.x + ((raft.x - p.x) / max(0.5, gap)) * 30
        wantZ = raft.z + ((raft.z - p.z) / max(0.5, gap)) * 30
      }
      const d = hypot(wantX - raft.x, wantZ - raft.z)
      const pace = (d > 25 ? 0.5 : 0.12) * TICK
      const x = raft.x + ((wantX - raft.x) / max(1, d)) * pace, z = raft.z + ((wantZ - raft.z) / max(1, d)) * pace
      if (this.heightAt(x, z) < level - 2.5) {
        raft.x = x
        raft.z = z
      }
      for (const b of raft.birds) this.move(b, raft, people, level)
    }
  }

  private move(b: Seabird, raft: Raft, people: readonly Vec3[], level: number): void {
    const ease = (rate: number) => 1 - exp(-rate * TICK)
    let close = Infinity, px = 0, pz = 0
    for (const p of people) {
      const gap = hypot(p.x - b.x, p.z - b.z, p.y - b.y)
      if (gap < close) [close, px, pz] = [gap, p.x, p.z]
    }
    b.wait -= TICK
    const below = b.doing === 'dive' || b.doing === 'rise'
    let want = atan2(raft.x + b.u - b.x, raft.z + b.v - b.z)
    let pace = 0
    const off = hypot(raft.x + b.u - b.x, raft.z + b.v - b.z)
    if (close < DIVE && !below) {
      this.dive(b, level)
      b.yaw = atan2(b.x - px, b.z - pz) + b.chance.between(-0.6, 0.6)
    }
    if (below) {
      if (close < DIVE * 1.4) want = atan2(b.x - px, b.z - pz)
      else if (off < 6) want = b.yaw + 0.3 * sin(b.beat * 0.2)
      pace = b.kind === 'puffin' ? 1.5 : 1
      const floor = this.heightAt(b.x, b.z) + 0.3
      const goal = b.doing === 'dive' ? max(floor, level - b.deepest) : level + 0.4
      b.pitch += ((b.doing === 'dive' ? (b.y > goal + 0.5 ? -0.75 : 0) : 0.8) - b.pitch) * ease(3)
      b.y += Math.sign(goal - b.y) * min(Math.abs(goal - b.y), (b.doing === 'dive' ? 0.9 : 1.1) * TICK)
      b.beat += TICK * (b.kind === 'puffin' ? 13 : 9)
      // Both fly under water, on wings held half open.
      b.wings += (0.5 - b.wings) * ease(4)
      if (b.doing === 'dive' && b.wait < 0) b.doing = 'rise'
      if (b.doing === 'rise' && b.y >= level - 0.02) {
        b.doing = b.chance.next() < 0.4 ? 'flap' : 'float'
        b.wait = b.doing === 'flap' ? 1.6 : b.chance.between(12, 40)
      }
    } else {
      b.y = level
      b.pitch += ((b.doing === 'flap' ? 0.7 : 0) - b.pitch) * ease(5)
      b.wings += ((b.doing === 'flap' ? 1 : 0) - b.wings) * ease(7)
      b.beat += TICK * (b.doing === 'flap' ? 32 : 2 + b.speed * 9)
      if (off > 0.7) pace = min(0.8, off * 0.3)
      else want = b.yaw
      if (b.wait < 0) {
        const next = b.chance.next()
        if (b.doing !== 'float') b.doing = 'float'
        else if (next < 0.4) b.doing = 'preen'
        else if (next < 0.85) return this.dive(b, level)
        else b.doing = 'flap'
        b.wait = b.doing === 'float' ? b.chance.between(8, 30) : b.doing === 'preen' ? b.chance.between(3, 8) : 1.6
      }
    }
    b.speed += (pace - b.speed) * ease(below ? 3 : 1.5)
    b.yaw += turned(b.yaw, want) * ease(below ? 1.6 : 1.1)
    const x = b.x + sin(b.yaw) * b.speed * TICK * cos(b.pitch), z = b.z + cos(b.yaw) * b.speed * TICK * cos(b.pitch)
    if (this.heightAt(x, z) < level - 0.8) {
      b.x = x
      b.z = z
    } else b.yaw += 2 * TICK
  }

  private dive(b: Seabird, level: number): void {
    b.doing = 'dive'
    b.deepest = min(level - this.heightAt(b.x, b.z) - 0.4, b.chance.between(2.5, 7))
    b.wait = b.chance.between(7, 16)
  }
}
