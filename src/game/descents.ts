import { TICK, type Swimmer } from '../sim/types'
import type { Site } from '../site/site'
import { within } from '../sim/step'
import type { RaceReading } from './races'

/** Metres that a line can be set to, as far as the place is deep enough. */
export const DEPTHS = [5, 10, 15, 20, 25, 30, 40] as const
/** Seconds to breathe up, to set off in, and to give the sign in after coming up. */
export const BREATHE = 12
export const LEAVE = 20
export const SIGN = 15
/** Metres from the line at which the plate can be touched, and at which the dive is over. */
const TOUCH = 2.5
const STRAY = 14

export interface Spot { x: number; z: number }

/** The nearest open water to the beach that is deep enough for a line. */
export function spotFor(site: Site, depth: number): Spot | undefined {
  const { terrain, info, sea } = site
  const from = info.entries[0]!
  // Room for the tide and for the weight under the plate.
  const floor = sea.level - depth - 2
  for (let r = 10; r < 1500; r += 10) {
    const steps = Math.min(64, Math.ceil(r / 2))
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * 2 * Math.PI
      const x = from.x + r * Math.sin(a), z = from.z + r * Math.cos(a)
      if (terrain.heightAt(x, z) > floor || terrain.roofAt(x, z) < Infinity) continue
      const to = within(info.bounds, x, z)
      if (to.x !== x || to.z !== z) continue
      // Clear of rock beside it, and of ice overhead.
      const open = (k: number) => {
        const u = x + 4 * Math.cos(k * 1.57), w = z + 4 * Math.sin(k * 1.57)
        return terrain.heightAt(u, w) < floor + 1 && terrain.roofAt(u, w) === Infinity
      }
      if ([0, 1, 2, 3].every(open)) return { x, z }
    }
  }
}

export type Fault = 'late' | 'left' | 'dipped' | 'silent' | 'blackout'
export type Turn = 'go' | 'away' | 'tag' | 'up' | 'white' | 'short' | 'red' | 'left' | 'late'

/** One timed dive on a line, or one breath held at the surface when there is no `target`. Keeps the rules, and nothing of the picture. */
export class Descent {
  phase: 'ready' | 'down' | 'up' | 'sign' | 'done' = 'ready'
  /** Seconds to the start while negative, and under way since then. */
  clock = -BREATHE
  seconds = 0
  deepest = 0
  tagged = false
  /** Seconds it took to the plate. */
  down = 0
  fault: Fault | undefined
  private since = 0
  private signed = false

  constructor(readonly at: Spot, readonly target?: number) {}

  /** The player lifts the head after holding a breath. */
  lift(): void {
    if (!this.target && this.phase === 'down') this.rise()
  }

  /** The player gives the sign that all is well. */
  sign(): boolean {
    if (this.phase !== 'sign' || this.signed) return false
    return (this.signed = true)
  }

  private rise(): 'up' {
    this.phase = 'sign'
    this.since = 0
    return 'up'
  }

  private end(turn: Turn, fault?: Fault): Turn {
    this.phase = 'done'
    this.fault = fault
    return turn
  }

  tick(s: Readonly<Swimmer>, depth: number): Turn | undefined {
    const { target, at } = this
    if (this.phase === 'done') return
    if (s.vitals?.out) return this.end('red', 'blackout')
    const off = Math.hypot(s.position.x - at.x, s.position.z - at.z)
    if (s.activity !== 'freedive' || off > STRAY || s.passage || s.ride || s.crew || s.mode === 'walk' || s.mode === 'wade') return this.end('left', 'left')
    const under = s.mode === 'underwater'
    if (this.phase === 'ready') {
      const was = this.clock
      this.clock += TICK
      if (target ? under && depth > 0.9 : this.clock >= 0) {
        this.phase = 'down'
        return 'away'
      }
      if (this.clock > LEAVE) return this.end('late', 'late')
      return was < 0 && this.clock >= 0 ? 'go' : undefined
    }
    if (this.phase === 'sign') {
      this.since += TICK
      if (under && depth > 0.9) return this.end('red', 'dipped')
      // The judge watches for a moment longer.
      if (this.signed && this.since > 3) return this.end(!target || this.tagged ? 'white' : 'short')
      if (!this.signed && this.since > SIGN) return this.end('red', 'silent')
      return
    }
    this.seconds += TICK
    this.deepest = Math.max(this.deepest, depth)
    if (!target) return
    if (!this.tagged && depth >= target - 0.5 && off < TOUCH) {
      this.tagged = true
      this.down = this.seconds
      this.phase = 'up'
      return 'tag'
    }
    if (!under && this.seconds > 1) return this.rise()
  }

  /** Seconds left to give the sign in. */
  get left(): number {
    return this.phase === 'sign' && !this.signed ? Math.ceil(SIGN - this.since) : 0
  }

  reading(depth: number, best?: number): RaceReading {
    const { target, phase, seconds } = this
    const share = Math.min(1, depth / (target ?? 1))
    return {
      countdown: phase === 'ready' ? Math.max(0, Math.ceil(-this.clock)) : 0,
      seconds,
      next: phase === 'sign' ? 'At the surface' : phase === 'ready' ? (this.clock < 0 ? 'Breathe up' : 'Go') : !target ? 'Holding' : phase === 'down' ? 'Plate' : 'Surface',
      away: phase === 'down' && target ? Math.max(0, target - depth) : phase === 'up' ? depth : 0,
      done: !target ? Math.min(1, seconds / (best ?? 60)) : phase === 'down' ? share / 2 : phase === 'up' ? 1 - share / 2 : phase === 'ready' ? 0 : 1,
    }
  }
}
