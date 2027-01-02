import type { Sea } from '../../sim/waves'
import type { Spray } from './spray'

interface Rock {
  x: number
  z: number
  /** Which way the spray is thrown: back out to sea. */
  outX: number
  outZ: number
  level: number
  force: number
  ground: number
  /** Height of what stands behind it. */
  behind: number
}

const REACH = 170
const { max } = Math

/** Throws spray where swell meets the rocky sides of the bay. */
export class Surf {
  private readonly rocks: Rock[] = []
  private next = 0
  private state = 3

  constructor(
    private readonly sea: Sea,
    ground: (x: number, z: number) => number,
    private readonly spray: Spray,
  ) {
    const { width, height, cell, x, z, breaking, slopes, waves, tides } = sea.field
    const [low, high] = tides ? [tides[0].level, tides[1].level] : [0, 0]
    for (let j = 1; j < height - 1; j++) {
      for (let i = 1; i < width - 1; i++) {
        const a = j * width + i
        if (max(breaking[a]!, tides?.[0].breaking[a] ?? 0, tides?.[1].breaking[a] ?? 0) < 0.45) continue
        const wx = x + i * cell
        const wz = z + j * cell
        const here = ground(wx, wz)
        const sx = slopes[a * 4]!
        const sz = slopes[a * 4 + 1]!
        const length = Math.hypot(sx, sz)
        if (here > high + 0.2 || here < low - 2.5 || length < 1e-4) continue
        // Only steep, high ground just behind the water throws it up. Sand and reef do not.
        const behind = ground(wx + (sx / length) * 4, wz + (sz / length) * 4)
        if (behind < low + 0.9) continue
        this.rocks.push({ x: wx, z: wz, outX: -sx / length, outZ: -sz / length, level: 0, force: waves[a * 4 + 2]!, ground: here, behind })
      }
    }
  }

  private random(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0
    return this.state / 2 ** 32
  }

  update(time: number, dt: number, eye: { x: number; z: number }): void {
    if (dt <= 0 || !this.rocks.length) return
    // A share of the rocks each frame is enough to catch every wave.
    const share = Math.ceil(this.rocks.length / 12)
    for (let n = 0; n < share; n++) {
      const rock = this.rocks[this.next]!
      this.next = (this.next + 1) % this.rocks.length
      if (Math.hypot(rock.x - eye.x, rock.z - eye.z) > REACH) continue
      const still = this.sea.level
      if (rock.ground > still + 0.2 || rock.ground < still - 2.5 || rock.behind < still + 0.9) continue
      const level = this.sea.height(rock.x, rock.z, time, rock.ground)
      const rise = (level - rock.level) / (dt * 12)
      rock.level = level
      if (rise < 0.2 || this.random() > 0.35 * rock.force) continue
      const power = Math.min(4.2, 1.2 + rise * 1.6) * (0.6 + 0.6 * this.random())
      const x = rock.x - rock.outX
      const z = rock.z - rock.outZ
      this.spray.burst(x, level, z, 12, power, rock.outX * 0.7, rock.outZ * 0.7, 0.014)
      this.spray.burst(x, level, z, 6, power * 0.9, rock.outX * 0.4, rock.outZ * 0.4, 0.17)
    }
  }
}
