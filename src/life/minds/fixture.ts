import { createSwimmer, createWorld } from '../../sim/step'
import type { Swimmer, World } from '../../sim/types'
import { DAYS } from '../../site/fixture'
import { Herd } from './herd'

export const day = (id: string) => DAYS.find((d) => d.info.id === id)!

/** A herd at one of the places, ready to be watched, with nobody in the water yet. */
export function bay({ site, env }: (typeof DAYS)[number], seed = 7) {
  const world: World = createWorld()
  const herd = new Herd({ ...site, ...env }, seed)
  herd.enter(world)
  const player = { id: 'me', yaw: 0, pitch: 0 }
  /** Lets time pass, and calls `each` after every tick. */
  const live = (seconds: number, each?: () => void | boolean, demand = 3) => {
    const end = world.tick + Math.round(seconds * 60)
    while (world.tick < end) {
      world.tick++
      world.time = world.tick / 60
      herd.tick(world, { demand, player: world.swimmers.me && player })
      if (each?.() === false) return
      herd.news.length = 0
    }
  }
  /** Somebody afloat, whom the test moves by hand. */
  const float = (x: number, y: number, z: number, id = 'me'): Swimmer => {
    const s = (world.swimmers[id] = createSwimmer(id, site.info.entries[0]!, env))
    Object.assign(s, { mode: y < -0.5 ? 'underwater' : 'surface', prone: 1, immersion: 1, grounded: false, effort: 0.1 })
    Object.assign(s.position, { x, y, z })
    return s
  }
  return { world, herd, live, float, player, env, info: site.info }
}
