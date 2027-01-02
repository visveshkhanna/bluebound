import { Chance } from '../people/chance'
import { TICK, type Vec3 } from '../sim/types'

const { sin, cos, hypot, floor, max, min, PI, exp, atan2, abs } = Math

/** Metres from the watcher within which they live, and between the squares that may hold one each. */
const NEAR = 20
const CELL = 4.5
/** Metres at which one raises its claws, and at which it runs. */
const FACE = 1.7
const FLEE = 0.9

export interface Crab {
  x: number
  z: number
  yaw: number
  /** Width of its shell in metres. */
  size: number
  step: number
  /** 0 to 1: claws raised, and sunk into the sand. */
  guard: number
  dug: number
  goalX: number
  goalZ: number
  wait: number
  flight: number
  homeX: number
  homeZ: number
  chance: Chance
}

const turn = (from: number, to: number) => atan2(sin(to - from), cos(to - from))

/** Crabs on the bottom around whoever is there. They walk sideways, threaten with their claws, and bolt or dig in. */
export class Crabs {
  readonly near: Crab[] = []
  private readonly all = new Map<number, Crab | undefined>()
  private ticks = 0

  constructor(private readonly seed: number, private readonly size: readonly [number, number], private readonly depth: readonly [number, number], private readonly heightAt: (x: number, z: number) => number) {}

  private at(i: number, j: number): Crab | undefined {
    const key = (i + 4096) * 8192 + j + 4096
    if (this.all.has(key)) return this.all.get(key)
    const chance = new Chance((this.seed + Math.imul(i, 73856093)) ^ Math.imul(j, 19349663))
    let crab: Crab | undefined
    const x = (i + chance.next()) * CELL, z = (j + chance.next()) * CELL
    if (chance.next() < 0.3 && this.fits(x, z)) {
      crab = { x, z, yaw: chance.between(-PI, PI), size: chance.between(...this.size), step: 0, guard: 0, dug: chance.next() < 0.3 ? 1 : 0, goalX: x, goalZ: z, wait: chance.between(0, 9), flight: 0, homeX: x, homeZ: z, chance }
    }
    this.all.set(key, crab)
    return crab
  }

  private fits(x: number, z: number): boolean {
    const deep = -this.heightAt(x, z)
    return deep > this.depth[0] && deep < this.depth[1] && abs(this.heightAt(x + 0.3, z) + deep) < 0.25 && abs(this.heightAt(x, z + 0.3) + deep) < 0.25
  }

  tick(watcher: { x: number; z: number }, people: readonly Vec3[]): void {
    if (this.ticks++ % 30 === 0) {
      this.near.length = 0
      // Far more than fit round one watcher, and few enough to forget nobody in between.
      if (this.all.size > 4000) this.all.clear()
      const r = floor(NEAR / CELL)
      const i = floor(watcher.x / CELL), j = floor(watcher.z / CELL)
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        const c = this.at(i + a, j + b)
        if (c) this.near.push(c)
      }
    }
    for (const c of this.near) this.move(c, people)
  }

  private move(c: Crab, people: readonly Vec3[]): void {
    let close = Infinity, px = 0, pz = 0
    const y = this.heightAt(c.x, c.z)
    for (const p of people) {
      const d = hypot(p.x - c.x, p.z - c.z, p.y - y)
      if (d < close) [close, px, pz] = [d, p.x, p.z]
    }
    close -= 0.3
    const ease = (rate: number) => 1 - exp(-rate * TICK)
    if (c.flight > 0) {
      c.flight -= TICK
      c.guard *= 1 - ease(5)
      c.dug *= 1 - ease(4)
      if (!this.sidle(c, c.goalX, c.goalZ, 0.75)) c.goalX += c.chance.between(-2, 2)
      if (c.flight <= 0) {
        c.wait = c.chance.between(6, 16)
        c.homeX = c.x
        c.homeZ = c.z
        c.goalX = c.x
        c.goalZ = c.z
      }
      return
    }
    if (close < FLEE && c.dug < 0.6) {
      const away = atan2(c.x - px, c.z - pz) + c.chance.between(-0.5, 0.5)
      const d = c.chance.between(1.2, 2.6)
      c.goalX = c.x + sin(away) * d
      c.goalZ = c.z + cos(away) * d
      c.flight = d / 0.75
      return
    }
    const facing = close < FACE && c.dug < 0.6
    c.guard += (Number(facing) - c.guard) * ease(4)
    if (facing) {
      c.yaw += turn(c.yaw, atan2(c.x - px, c.z - pz)) * ease(3)
      return
    }
    if (c.wait > 0) {
      c.wait -= TICK
      if (c.dug > 0.02 && c.dug < 0.98) c.dug = min(1, c.dug + 0.3 * TICK)
      return
    }
    if (hypot(c.goalX - c.x, c.goalZ - c.z) < 0.06) {
      if (c.dug < 0.5 && c.chance.next() < 0.22) {
        c.dug = 0.03
        c.wait = c.chance.between(15, 40)
        return
      }
      const a = c.chance.between(0, 2 * PI), d = c.chance.between(0.3, 1.8)
      c.goalX = c.homeX + sin(a) * d
      c.goalZ = c.homeZ + cos(a) * d
      c.wait = c.chance.between(1, 8)
      return
    }
    c.dug = max(0, c.dug - 0.6 * TICK)
    if (c.dug === 0 && !this.sidle(c, c.goalX, c.goalZ, 0.11)) c.goalX = c.x, c.goalZ = c.z
  }

  /** One step to the side that lies nearest to where it wants to be. */
  private sidle(c: Crab, x: number, z: number, speed: number): boolean {
    const dx = x - c.x, dz = z - c.z
    const way = atan2(dx, dz)
    const side = [way + PI / 2, way - PI / 2].sort((a, b) => abs(turn(c.yaw, a)) - abs(turn(c.yaw, b)))[0]!
    c.yaw += turn(c.yaw, side) * (1 - exp(-6 * TICK))
    const go = speed * TICK * max(0, cos(turn(c.yaw, side)))
    const d = hypot(dx, dz)
    if (d < 0.02) return true
    const u = c.x + (dx / d) * go, v = c.z + (dz / d) * go
    if (!this.fits(u, v)) return false
    c.x = u
    c.z = v
    c.step += (go / c.size) * 5
    return true
  }
}
