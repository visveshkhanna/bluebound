import type { Swimmer } from '../sim/types'

/** Seconds for skin to lose its film of water. Hair takes longer. */
const DRY = 75

/** How far above its level water wets a body it laps at, in metres. */
const LAPPED = 0.1

/** Remembers how high the water has reached on someone, and dries slowly. */
export class Damp {
  /** 0 to 1. */
  skin = 0
  hair = 0
  /** Height the water reached, in metres on the body as modelled. */
  line = 0

  reset(): void {
    this.skin = this.hair = this.line = 0
  }

  update(s: Readonly<Swimmer>, around: { dt: number; waterAt(x: number, z: number): number }, size: number, eye: number): void {
    const swims = s.prone > 0.5
    const level = s.immersion > 0.02 ? around.waterAt(s.position.x, s.position.z) : -Infinity
    const deep = s.immersion > 0.02 ? (swims ? 2 : (level - s.position.y) / size + LAPPED) : 0
    this.line = Math.max(this.line, deep)
    this.skin = deep > 0 ? 1 : Math.max(0, this.skin - around.dt / DRY)
    if (this.skin === 0) this.line = 0
    const under = level > eye - 0.02 || s.prone > 0.7
    this.hair = under ? Math.min(1, this.hair + around.dt * 2) : Math.max(0, this.hair - around.dt / (DRY * 1.8))
  }

  /** How wet hair is as a share of how wet skin is, which is how the shaders read it. */
  get hairShare(): number {
    return this.skin > 0 ? Math.min(1, this.hair / this.skin) : 0
  }
}
