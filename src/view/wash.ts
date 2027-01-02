import type { Craft, Crew } from '../sim/craft'
import { HULLS, onHull } from '../sim/craft'
import type { Vec3 } from '../sim/types'
import type { Stage } from './stage'

/** Metres from the eye at which the wash of a small craft can be made out. */
const SEEN = 60
const { abs, hypot, max, min, sin, cos, random } = Math

interface Track {
  owed: number
  /** The last splash shown, by the world time at which it was made. */
  splash: number
  /** The blade as it was: how far through the stroke, and the water it still sheds. */
  beat: number
  wet: number
}

type Water = Pick<Stage, 'wakes' | 'spray' | 'waterAt' | 'plunge'>

/** What small craft do to the water: the wake behind them, spray off the bow, splashes, and drips off the paddle. */
export class Wash {
  private readonly tracks: Track[] = []

  constructor(private readonly water: Water) {}

  reset(): void {
    this.tracks.length = 0
  }

  /** `blade` is the end of the paddle in the water, or last in it. */
  update(i: number, c: Readonly<Craft>, crew: Readonly<Crew> | undefined, blade: Vec3 | undefined, eye: Vec3, dt: number): void {
    const t = (this.tracks[i] ??= { owed: 0, splash: c.splash?.time ?? -1, beat: 0, wet: 0 })
    if (dt <= 0) return
    const { wakes, spray, waterAt } = this.water
    const made = c.splash && c.splash.time > t.splash
    if (c.splash) t.splash = c.splash.time
    if (hypot(c.x - eye.x, c.z - eye.z) > SEEN) return
    if (made) this.water.plunge(c.splash!.x, c.splash!.z, 1.6 + c.splash!.power, 0.8 + 0.25 * c.splash!.power)
    if (c.ashore) return

    const h = HULLS[c.kind]
    const speed = hypot(c.vx, c.vz)
    const along = -c.vx * sin(c.yaw) - c.vz * cos(c.yaw)
    const way = along < 0 ? -1 : 1
    const pace = abs(along)
    if (pace > 0.25) {
      // A clean hull leaves little behind it until it goes fast.
      const quick = min(1, pace / 3)
      const wide = c.kind === 'sail' ? 1 : 0.55
      const stern = onHull(c, 0, way * h.length * 0.47)
      wakes.touch(stern.x, stern.z, 0.18 + 0.2 * wide, dt * pace * 2.4 * wide, dt * pace * 0.95 * quick * wide)
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const p = onHull(c, side * h.beam * (0.14 + 0.13 * k), way * h.length * (-0.42 + k * 0.19))
          wakes.touch(p.x, p.z, 0.17 + 0.09 * wide, dt * pace * (2.5 - 0.5 * k) * wide, dt * pace * quick * (0.62 - 0.13 * k) * wide)
        }
      }
      if (pace > 1.5) {
        t.owed += dt * (pace - 1.4) * (c.kind === 'sail' ? 110 : 40) * (1 + 6 * max(0, c.pitch + 0.02))
        for (; t.owed >= 1; t.owed--) {
          const side = random() < 0.5 ? -1 : 1
          const p = onHull(c, side * h.beam * (0.12 + 0.12 * random()), way * h.length * (-0.46 + 0.12 * random()))
          const out = side * (0.3 + 0.5 * random()) * pace
          spray.drop(p.x, waterAt(p.x, p.z) + 0.02, p.z, c.vx * 0.7 + cos(c.yaw) * out * 0.7, 0.25 + 0.34 * pace * random(), c.vz * 0.7 - sin(c.yaw) * out * 0.7, 0.0018 + 0.0045 * random() ** 2)
        }
      }
    }
    if (c.fill && abs(c.roll) > 0.3 && speed > 1.5) {
      // The rail that is under throws water.
      const side = -Math.sign(c.roll)
      const p = onHull(c, side * h.beam * 0.48, (random() - 0.4) * h.length * 0.5)
      wakes.touch(p.x, p.z, 0.25, dt * speed, dt * speed * 0.5)
    }
    if (!crew || crew.phase !== 'ride' || !blade || c.kind === 'sail') return
    const { beat } = crew
    const enters = crew.blade !== 'rest' && (beat < t.beat || (t.beat < 0.04 && beat >= 0.04))
    t.beat = beat
    const level = waterAt(blade.x, blade.z)
    const deep = crew.blade !== 'rest' && beat < 0.62
    const power = crew.power
    if (enters) {
      for (let n = 3 + 9 * power; n > 0; n--) spray.drop(blade.x, level + 0.02, blade.z, c.vx * 0.6 + (random() - 0.5) * 1.3, 0.3 + 1.1 * power * random(), c.vz * 0.6 + (random() - 0.5) * 1.3, 0.0015 + 0.0035 * random() ** 2)
      wakes.touch(blade.x, blade.z, 0.13, 0.5 * power, 0.1 * power)
    }
    if (deep) {
      t.wet = 1
      wakes.touch(blade.x, blade.z, 0.17, dt * 3.4 * power, dt * 0.7 * power)
    } else if (t.wet > 0.02) {
      t.wet -= dt * 0.8
      // Water runs off the blade in a string of drops while it swings forward.
      for (let n = dt * 90 * t.wet ** 2; random() < n; n--) {
        const x = blade.x + (random() - 0.5) * 0.14, z = blade.z + (random() - 0.5) * 0.14
        spray.drop(x, max(level + 0.03, blade.y - 0.03), z, c.vx * 0.7, 0, c.vz * 0.7, 0.0016 + 0.0022 * random())
      }
    }
  }
}
