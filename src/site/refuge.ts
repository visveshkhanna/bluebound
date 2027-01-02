import type { Vec3 } from '../sim/types'
import type { Line } from './town'

const { sin, cos, max, min } = Math

/** The refuge in metres from its middle, x along its length and z towards its back: half its sides, where its door is, and its floor and ceiling. */
export const REFUGE = {
  x: 2.7, z: 1.75, wall: 0.07,
  door: { x: -1.3, half: 0.5 },
  /** Over the ground in its middle. */
  floor: 0.95, ceiling: 3.05,
  /** How far the landing comes out from the front, then how many steps go down from it, how deep and how high. The last ones lie under the snow. */
  landing: 1.2, steps: 11, tread: 0.3, rise: 0.18,
  /** What stands in it: west, north, east, south and height over the floor. */
  things: [
    [1.72, -1.68, 2.63, 1.68, 1.9],
    [-0.75, 1.02, 1.1, 1.68, 0.78],
    [-2.63, 0.85, -1.85, 1.68, 1.2],
  ],
} as const

/** A hut that people can go into: a floor over the snow, walls with a doorway, and a few things to walk round. */
export class Refuge {
  private readonly c: number
  private readonly s: number

  /** `base`: height of the ground in its middle. */
  constructor(private readonly at: { x: number; z: number; yaw: number }, readonly base: number) {
    this.c = cos(at.yaw)
    this.s = sin(at.yaw)
  }

  get floor(): number {
    return this.base + REFUGE.floor
  }

  private local(x: number, z: number): [number, number] {
    const dx = x - this.at.x, dz = z - this.at.z
    return [dx * this.c - dz * this.s, dx * this.s + dz * this.c]
  }

  world(a: number, b: number): [number, number] {
    return [this.at.x + a * this.c + b * this.s, this.at.z - a * this.s + b * this.c]
  }

  /** Within its walls, or under its doorway. */
  inside(x: number, z: number): boolean {
    const [a, b] = this.local(x, z)
    return Math.abs(a) < REFUGE.x && Math.abs(b) < REFUGE.z
  }

  ceilingAt(x: number, z: number): number {
    return this.inside(x, z) ? this.base + REFUGE.ceiling : Infinity
  }

  /** Height of its floor, landing or steps at a place, if they reach there. */
  deckAt(x: number, z: number): number {
    const [a, b] = this.local(x, z)
    if (Math.abs(a) <= REFUGE.x && Math.abs(b) <= REFUGE.z + 0.1) return this.floor
    if (Math.abs(a - REFUGE.door.x) > 0.8 || b > 0) return -Infinity
    const out = -b - REFUGE.z
    if (out > REFUGE.landing + REFUGE.steps * REFUGE.tread) return -Infinity
    return this.floor - max(0, (out - REFUGE.landing) / REFUGE.tread) * REFUGE.rise
  }

  /** Which way is up on its floor and on its steps. */
  normalAt(x: number, z: number, out: Vec3): Vec3 {
    const [, b] = this.local(x, z)
    const climb = -b > REFUGE.z + REFUGE.landing ? REFUGE.rise / REFUGE.tread : 0
    const long = Math.hypot(1, climb)
    out.x = (-climb * this.s) / long
    out.y = 1 / long
    out.z = (-climb * this.c) / long
    return out
  }

  /** Its walls and what stands in it, as outlines and heights that `Walls` takes. */
  *solids(): Generator<[Line, number]> {
    const { x, z, wall: w, door, things, floor } = REFUGE
    const box = (west: number, north: number, east: number, south: number): Line => [[west, north], [east, north], [east, south], [west, south]].map(([a, b]) => this.world(a!, b!))
    const high = this.base + REFUGE.ceiling + 1
    yield [box(-x - w, -z - w, door.x - door.half, -z + w), high]
    yield [box(door.x + door.half, -z - w, x + w, -z + w), high]
    yield [box(-x - w, z - w, x + w, z + w), high]
    for (const s of [-1, 1]) yield [box(min(s * x - w, s * x + w), -z, max(s * x - w, s * x + w), z), high]
    for (const [west, north, east, south, tall] of things) yield [box(west, north, east, south), this.base + floor + tall]
  }
}
