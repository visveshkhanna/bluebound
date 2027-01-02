import type { Boat } from '../sim/boat'
import type { Swimmer, Vec3, World } from '../sim/types'
import { TICK } from '../sim/types'
import { betweenRides, copyRide } from '../sim/surf'
import { betweenCrafts, betweenCrews, copyCrew, type Craft } from '../sim/craft'

/** Longest stretch of real time one frame may simulate, so a stall never turns into a fast-forward. */
const MAX_FRAME = 0.1

/** Turns uneven frames into whole ticks. */
export class FixedClock {
  private owed = 0

  /** Runs the ticks that are due and returns how far the present lies past the last one, 0 to 1. */
  advance(seconds: number, tick: () => void, rate = 1): number {
    this.owed += rate * Math.min(MAX_FRAME, Math.max(0, seconds))
    // The small allowance stops a display that matches the tick rate from alternating 0 and 2 ticks.
    while (this.owed >= TICK - 1e-4) {
      tick()
      this.owed = Math.max(0, this.owed - TICK)
    }
    return this.owed / TICK
  }

  reset(): void {
    this.owed = 0
  }
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t

export function mixAngle(a: number, b: number, t: number): number {
  const d = b - a
  return a + Math.atan2(Math.sin(d), Math.cos(d)) * t
}

/** Phases only run forwards, so a drop means a new cycle began. */
function mixPhase(a: number, b: number, t: number): number {
  const p = mix(a, b < a - 0.5 ? b + 1 : b, t)
  return p % 1
}

/** A swimmer between two ticks, for drawing only. */
export class Interpolated {
  private readonly before: Swimmer
  readonly now: Swimmer
  private beforeTime: number
  time: number

  constructor(
    private readonly world: Pick<World, 'time' | 'swimmers'>,
    private readonly id: string,
  ) {
    this.before = structuredClone(this.source)
    this.now = structuredClone(this.source)
    this.time = this.beforeTime = world.time
  }

  private get source(): Swimmer {
    return this.world.swimmers[this.id]!
  }

  /** Call just before each tick. */
  remember(): void {
    copy(this.source, this.before)
    this.beforeTime = this.world.time
  }

  /** Moves the swimmer and every copy of them. */
  carry(by: (p: Vec3) => void): void {
    for (const s of [this.source, this.before, this.now]) {
      by(s.position)
      if (s.crew) by(s.crew.at)
    }
  }

  blend(t: number): void {
    const { before, now, source } = this
    copy(source, now)
    for (const k of ['x', 'y', 'z'] as const) {
      now.position[k] = mix(before.position[k], source.position[k], t)
      now.velocity[k] = mix(before.velocity[k], source.velocity[k], t)
    }
    for (const k of ['pitch', 'effort', 'prone', 'immersion'] as const) now[k] = mix(before[k], source[k], t)
    if (before.ride && source.ride) betweenRides(before.ride, source.ride, t, now.ride!)
    if (before.crew && source.crew) betweenCrews(before.crew, source.crew, t, now.crew!)
    now.yaw = mixAngle(before.yaw, source.yaw, t)
    now.phase = mixPhase(before.phase, source.phase, t)
    if (before.legs !== undefined && source.legs !== undefined) now.legs = mixPhase(before.legs, source.legs, t)
    this.time = mix(this.beforeTime, this.world.time, t)
  }
}

function copy(from: Swimmer, to: Swimmer): void {
  const { position, velocity, ride, crew } = to
  Object.assign(to, from)
  to.position = Object.assign(position, from.position)
  to.velocity = Object.assign(velocity, from.velocity)
  if (from.ride) to.ride = copyRide(from.ride, ride === from.ride ? undefined : ride)
  if (from.crew) to.crew = copyCrew(from.crew, crew === from.crew ? undefined : crew)
}

/** Keep the cockpit and pilot on the same fraction of the simulation tick. */
export class Fleet {
  readonly now: Boat[]
  private readonly before: Boat[]

  constructor(private readonly boats: Boat[]) {
    this.before = structuredClone(boats)
    this.now = structuredClone(boats)
  }

  remember() {
    this.boats.forEach((b, i) => Object.assign(this.before[i]!, b))
  }

  carry(by: (p: Vec3) => void) {
    for (const boats of [this.boats, this.before, this.now]) boats.forEach(by)
  }

  blend(t: number) {
    this.boats.forEach((b, i) => {
      const previous = this.before[i]!
      const drawn = Object.assign(this.now[i]!, b)
      for (const key of ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'steer'] as const) {
        drawn[key] = mix(previous[key], b[key], t)
      }
    })
  }
}

/** Kayaks, boards and dinghies between two ticks. */
export class Flotilla {
  readonly now: Craft[] = []
  private readonly before: Craft[] = []
  private readonly sources: Craft[] = []

  constructor(private readonly crafts: () => readonly Craft[]) {}

  remember() {
    const { before, now } = this
    const crafts = this.crafts()
    this.sources.length = before.length = now.length = crafts.length
    crafts.forEach((c, i) => {
      if (this.sources[i] === c) Object.assign(before[i]!, c)
      else {
        this.sources[i] = c
        before[i] = { ...c }
        now[i] = { ...c }
      }
    })
  }

  carry(by: (p: Vec3) => void) {
    for (const crafts of [this.crafts(), this.before, this.now]) crafts.forEach(by)
  }

  blend(t: number) {
    this.crafts().forEach((c, i) => {
      if (this.before[i]) betweenCrafts(this.before[i]!, c, t, (this.now[i] ??= { ...c }))
    })
  }
}
