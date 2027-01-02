import { Chance } from '../people/chance'
import { TICK } from '../sim/types'
import type { RiverInfo } from '../site/river'

const { hypot, atan2, max, min, sin, PI } = Math

/** Metres at which someone who keeps quiet, and someone who does not, sends a turtle into the water. */
const CLOSE = 2.4
const LOUD = 9
/** Metres that must be free of people before it climbs out again. */
const ALONE = 16
const SLIDE = 0.7
const CLIMB = 5

export interface Basker {
  x: number
  y: number
  z: number
  yaw: number
  length: number
  log: number
  /** 1 on the log, 0 under the water. */
  up: number
  /** Side of the log that it slides off. */
  side: 1 | -1
  state: 'bask' | 'slide' | 'gone' | 'climb'
  /** World time at which the state may end. */
  until: number
  /** Draws its neck in at 0, and stretches it in the sun at 1. */
  ease: number
  turn: number
  chance: Chance
}

export interface Trunk {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  thick: number
}

/** How a fallen tree lies: its dry end on the bank and the other just under the water. */
export function trunks({ logs }: Pick<RiverInfo, 'logs'>, heightAt: (x: number, z: number) => number): Trunk[] {
  return logs.map(([ax, az, bx, bz, thick]) => {
    const a = heightAt(ax, az), b = heightAt(bx, bz)
    const lie = (ground: number, other: number) => ground > other ? max(ground + thick * 0.6, thick * 0.9) : max(ground + thick * 0.5, -thick * 0.35)
    return { ax, ay: lie(a, b), az, bx, by: lie(b, a), bz, thick }
  })
}

/** Turtles that warm themselves on fallen trees, and slip off when somebody comes too near or too fast. */
export class Baskers {
  readonly all: Basker[] = []

  constructor(seed: number, logs: readonly Trunk[], depthAt: (x: number, z: number) => number) {
    logs.forEach((l, log) => {
      const long = hypot(l.bx - l.ax, l.bz - l.az)
      const chance = new Chance(seed + log * 977)
      const way = atan2(l.bx - l.ax, l.bz - l.az)
      for (let d = 1; d < long - 0.6; d += chance.between(0.45, 1.5)) {
        const t = d / long
        const x = l.ax + (l.bx - l.ax) * t, z = l.az + (l.bz - l.az) * t
        const y = l.ay + (l.by - l.ay) * t + l.thick * (1 - 0.3 * t)
        const side = chance.next() < 0.5 ? 1 : -1
        if (y < 0.1 || depthAt(x, z) < 0.5 || chance.next() < 0.2) continue
        this.all.push({
          x, y, z, log, side, length: chance.between(0.2, 0.36), yaw: way + side * PI / 2 + chance.between(-0.6, 0.6), up: 1,
          state: 'bask', until: 0, ease: 1, turn: chance.between(0, 6), chance,
        })
      }
    })
  }

  /** `people` are those who might frighten one. `splash` is called where one goes in. */
  tick(time: number, night: number, people: readonly { x: number; y: number; z: number; speed: number }[], splash?: (b: Basker) => void): void {
    for (const b of this.all) {
      let near = Infinity, loud = Infinity
      for (const p of people) {
        const away = hypot(p.x - b.x, p.z - b.z)
        if (away < near) near = away
        if (p.speed > 0.9 && p.y > -1.5 && away < loud) loud = away
      }
      if (b.state === 'bask') {
        const wary = near < CLOSE * 2.2 || loud < LOUD * 1.5
        b.ease += ((wary ? 0.25 : 1) - b.ease) * 1.5 * TICK
        if (near < CLOSE || loud < LOUD * (0.55 + 0.45 * sin(b.turn) ** 2) || night > 0.6) {
          b.state = 'slide'
          splash?.(b)
        }
      } else if (b.state === 'slide') {
        b.up = max(0, b.up - TICK / SLIDE)
        if (b.up > 0) continue
        b.state = 'gone'
        b.until = time + b.chance.between(50, 140)
      } else if (b.state === 'gone') {
        if (time > b.until && near > ALONE && loud > LOUD * 2 && night < 0.3) b.state = 'climb'
      } else {
        b.up = min(1, b.up + TICK / CLIMB)
        if (near < CLOSE) b.state = 'slide'
        else if (b.up === 1) b.state = 'bask'
      }
    }
  }
}
