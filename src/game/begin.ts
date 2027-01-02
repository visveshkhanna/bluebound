import { beach, CRAFTS, isCraft, takeCraft } from '../sim/craft'
import { launchAt } from '../sim/launch'
import { edge } from '../sim/step'
import type { Begin } from './doing'
import type { Game } from './game'
import { safeSurface } from './return'

const { sin, cos, atan2 } = Math

/** Deep enough to float in with room under a keel. */
const DEEP = 1.6
/** Furthest that anybody is put out from the shore. */
const FAR = 160

/** Calm open water off a place on the shore, straight out if it can be. */
export function afloat(game: Game, from: { x: number; z: number }, yaw: number, least = 0): { x: number; z: number; yaw: number } | undefined {
  const { terrain, sea, bounds } = game.environment
  for (let far = Math.max(4, least); far < FAR; far += 2) {
    for (const turn of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8]) {
      const x = from.x - sin(yaw + turn) * far, z = from.z - cos(yaw + turn) * far
      if (sea.level - terrain.heightAt(x, z) < DEEP || !edge(bounds.water, x, z).inside) continue
      if (safeSurface(game, { x, z, yaw })) return { x, z, yaw: yaw + turn }
    }
  }
  return undefined
}

/** Starts an outing out on the water. False when it is better begun from the shore. */
export function setAfloat(game: Game, { doing }: Begin): boolean {
  const { controls, environment, site, swimmer: s, world, settings, profile } = game
  if (doing === 'surf') return !!game.rideOut?.()
  if (doing === 'tube') return !!game.floatOff?.()
  const face = (yaw: number) => {
    controls.yaw = s.yaw = yaw
    controls.pitch = -0.12
  }
  if (isCraft(doing)) {
    const i = CRAFTS.indexOf(doing)
    const c = world.crafts?.[i]
    const spot = launchAt(environment, site.info.entries, s.position, CRAFTS.length)?.spots[i]
    const to = c && spot && afloat(game, spot, spot.yaw, 14)
    if (!c || !to) return false
    game.drop(to.x, to.z)
    beach(c, environment, to.x, to.z, to.yaw)
    takeCraft(world, s, i, environment, { demand: settings.demand, skill: profile.skills[doing === 'sail' ? 'sailing' : 'paddling'], byHand: settings.byHand, seated: true })
    face(to.yaw)
    return true
  }
  const entry = site.info.entries.find((e) => e.id === game.choices.entry) ?? site.info.entries[0]!
  const to = afloat(game, entry, atan2(entry.x - entry.facing[0], entry.z - entry.facing[1]))
  if (!to) return false
  game.drop(to.x, to.z)
  face(to.yaw)
  return true
}
