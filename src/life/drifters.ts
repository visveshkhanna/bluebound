import { Chance } from '../people/chance'
import { TICK, type Vec3 } from '../sim/types'
import type { SmallLife } from '../site/sealife'

const { sin, cos, hypot, max, min, PI, exp } = Math

export interface Jelly extends Vec3 {
  kind: 'moon' | 'mane'
  /** Half the width of its bell, in metres. */
  r: number
  /** Where its top points, as a lean from upright, and how far it has turned about itself. */
  leanX: number
  leanZ: number
  turn: number
  /** Turns of its beat, and beats a second. */
  beat: number
  rate: number
  vx: number
  vy: number
  vz: number
  home: { x: number; z: number; radius: number; depth: number }
  deep: number
  chance: Chance
}

/** How tight the bell is drawn in, 0 to 1, over one beat. It closes fast and opens slowly. */
export const squeeze = (beat: number) => {
  const t = beat - Math.floor(beat)
  return t < 0.28 ? sin((t / 0.28) * (PI / 2)) : 1 - sin(((t - 0.28) / 0.72) * (PI / 2)) ** 0.8
}

/** Metres that the tentacles of a lion's mane reach behind it, by the width of its bell. */
export const TRAIL = 6.5

/** Jellyfish. They beat to hold their depth, sink in between, and go where the water goes. */
export class Drifters {
  readonly all: Jelly[] = []

  constructor(seed: number, swarms: NonNullable<SmallLife['jellies']>, private readonly heightAt: (x: number, z: number) => number, private readonly level: () => number) {
    let n = 0
    for (const s of swarms) for (let i = 0; i < s.count; i++) {
      const chance = new Chance(seed + n++ * 7919)
      const a = chance.between(0, 2 * PI), d = s.radius * chance.next() ** 0.6
      const x = s.x + sin(a) * d, z = s.z + cos(a) * d
      const floor = heightAt(x, z)
      if (floor > -2.4) continue
      const deep = min(-floor - 1, s.depth * chance.between(0.4, 1.5))
      this.all.push({
        kind: s.kind, x, y: -deep, z, r: s.kind === 'moon' ? chance.between(0.06, 0.15) : chance.between(0.16, 0.34), leanX: 0, leanZ: 0, turn: a,
        beat: chance.next(), rate: s.kind === 'moon' ? chance.between(0.42, 0.62) : chance.between(0.28, 0.38), vx: 0, vy: 0, vz: 0, home: s, deep, chance,
      })
    }
  }

  tick(time: number, people: readonly Vec3[]): void {
    const level = this.level()
    for (const j of this.all) {
      const { home } = j
      const before = j.beat
      const sink = j.y < level - j.deep
      // Too deep: it beats faster. Too high: it rests and lets itself fall.
      j.beat += j.rate * (sink ? 1.25 : 0.55) * TICK
      const close = max(0, squeeze(j.beat) - squeeze(before)) * 2.1 * j.r
      j.vx += j.leanX * close
      j.vz += j.leanZ * close
      j.vy += close * (sink ? 1 : 0.35)
      const drag = 1 - exp(-0.9 * TICK)
      // A slow eddy carries the whole swarm round.
      const dx = j.x - home.x, dz = j.z - home.z, off = hypot(dx, dz) || 1
      const flow = 0.045 * min(1, off / home.radius + 0.25)
      const back = max(0, off / home.radius - 1) * 0.06
      let wx = (-dz / off) * flow - (dx / off) * back + 0.014 * sin(time * 0.07 + j.turn)
      let wz = (dx / off) * flow - (dz / off) * back + 0.014 * cos(time * 0.06 + j.turn)
      // Swimmers push water ahead of them, and a jelly goes along with it.
      for (const p of people) {
        const gap = hypot(j.x - p.x, j.y - p.y, j.z - p.z)
        if (gap > 1.5) continue
        wx += ((j.x - p.x) / max(0.2, gap)) * 0.34 * (1 - gap / 1.5)
        wz += ((j.z - p.z) / max(0.2, gap)) * 0.34 * (1 - gap / 1.5)
      }
      j.vx += (wx - j.vx) * drag
      j.vy += (-0.018 - j.vy) * drag
      j.vz += (wz - j.vz) * drag
      const x = j.x + j.vx * TICK, z = j.z + j.vz * TICK
      const floor = this.heightAt(x, z), room = j.r * (j.kind === 'mane' ? 4 : 2)
      if (floor < level - 1.5) {
        j.x = x
        j.z = z
      } else {
        j.vx = -j.vx
        j.vz = -j.vz
      }
      j.y = min(level - 0.25 - j.r, max(min(floor + room, level - 0.5), j.y + j.vy * TICK))
      j.turn += 0.05 * TICK
      const ease = 0.35 * TICK
      j.leanX += (0.55 * sin(time * 0.05 + j.deep * 7) - j.leanX) * ease
      j.leanZ += (0.55 * cos(time * 0.043 + j.deep * 11) - j.leanZ) * ease
    }
  }

  /** The lion's mane whose tentacles reach a point, if any does. */
  stinging({ x, y, z }: Vec3): Jelly | undefined {
    return this.all.find((j) => j.kind === 'mane' && y < j.y + j.r && y > j.y - j.r * TRAIL && hypot(x - j.x, z - j.z) < j.r * 1.1 + 0.3)
  }
}
