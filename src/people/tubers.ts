import { sit } from '../sim/tube'
import type { Environment, Swimmer, World } from '../sim/types'
import type { Spot } from './beach'
import type { Member } from './cast'
import { Chance } from './chance'
import type { Crowd, Person } from './crowd'

const { hypot, sin, floor } = Math
/** Nobody comes or goes nearer to a player than this. */
const OUT_OF_SIGHT = 80
const COUNT = 6
/** Friends in a row, and metres between them. */
const TOGETHER = 2
const BESIDE = 1.9

/** Who floats down the river. */
export function tubersOf(cast: readonly Member[], seed: number): Member[] {
  const able = cast.filter((m) => !m.dressed && !m.guard)
  if (able.length < COUNT + 14) return []
  const first = floor(new Chance(seed ^ 0x1f35).next() * (able.length - COUNT))
  return able.slice(first, first + COUNT)
}

/** People in tubes, in pairs. They drift, and go up by road to drift down again. */
export class Tubers {
  private readonly people: Person[] = []
  private readonly channel: Spot[]
  private readonly chance: Chance

  constructor(private readonly crowd: Crowd, private readonly env: Environment, seed: number) {
    this.channel = env.sea.river!.channel(12).filter(({ x, z }) => env.sea.level - env.terrain.heightAt(x, z) > 1)
    this.chance = new Chance(seed ^ 0x2b7)
  }

  holds(p: Person): boolean {
    return this.people.includes(p)
  }

  join(p: Person): void {
    const n = this.people.push(p) - 1
    p.doing = 'float'
    const pair = floor(n / TOGETHER)
    const spread = (pair + 0.3 + 0.4 * this.chance.next()) / (COUNT / TOGETHER)
    this.place(p, n, floor(spread * (this.channel.length - 2)))
  }

  private place(p: Person, n: number, i: number): void {
    const at = this.channel[i]!
    const { position, velocity } = p.body
    Object.assign(position, { x: at.x, y: this.env.sea.level, z: at.z + (n % TOGETHER) * BESIDE })
    Object.assign(velocity, { x: 0, y: 0, z: 0 })
    sit(p.body, n + 1)
    p.body.yaw = this.chance.between(0, 6.28)
    p.act = 'chair'
    p.away = false
  }

  think(p: Person, world: World, guests: readonly Swimmer[]): void {
    const { people, channel, crowd } = this
    const n = people.indexOf(p)
    if ((world.tick + n * 7) % 30) return
    const { x, z } = p.body.position
    const seen = (at: Spot) => guests.some(({ position: g }) => hypot(g.x - at.x, g.z - at.z) < OUT_OF_SIGHT)
    const closed = world.day.hour > 18 + 0.2 * floor(n / TOGETHER) || world.day.hour < 8.5 || crowd.rain > 0.5
    const end = channel.at(-1)!
    const done = hypot(x - end.x, z - end.z) < 30 || x < end.x
    if (p.away) {
      if (!closed && !seen(channel[1]!)) this.place(p, n, 1)
      return
    }
    if ((closed || done) && !seen(p.body.position)) {
      p.away = true
      return
    }
    // Only a hand in the water now and then, to come back to the middle or to a friend.
    const { intent } = p
    intent.forward = intent.strafe = intent.vertical = 0
    const near = channel.reduce((a, b) => (hypot(b.x - x, b.z - z) < hypot(a.x - x, a.z - z) ? b : a))
    const friend = people[n ^ 1]
    const gap = friend && !friend.away ? hypot(friend.body.position.x - x, friend.body.position.z - z) : 0
    const aim = gap > 3.5 && gap < 40 ? friend!.body.position : hypot(near.x - x, near.z - z) > 9 ? near : undefined
    if (aim) {
      intent.yaw = Math.atan2(x - aim.x, z - aim.z)
      intent.forward = 0.8
    }
    const guest = guests.find(({ position: g }) => hypot(g.x - x, g.z - z) < 14)
    const beat = floor(world.time / 5 + n * 1.7) % 3
    p.gaze = guest && beat ? { ...guest.position, y: guest.position.y + 0.3 } : friend && beat === 2 ? { ...friend.body.position, y: 0.7 }
      : { x: x + 30 * sin(world.time * 0.05 + n), y: 3, z: z - 30 }
  }
}
