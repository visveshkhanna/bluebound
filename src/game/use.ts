import type { Game } from './game'
import type { Vec3 } from '../sim/types'
import { lengthIn } from '../ui/units'
import { aside } from './lookout'

export interface Offer {
  distance: number
  label: string
  use(): void
}

type Provider = () => Offer | undefined
const providers = new WeakMap<Game, Set<Provider>>()

/** A provider offers its nearest usable target, in metres, while it is in reach. */
export function offerUse(game: Game, provider: Provider) {
  const all = providers.get(game) ?? new Set<Provider>()
  providers.set(game, all)
  all.add(provider)
  return () => all.delete(provider)
}

export function nearest(game: Game) {
  let best: Offer | undefined
  for (const provider of providers.get(game) ?? []) {
    const next = provider()
    if (next && next.distance >= 0 && (!best || next.distance < best.distance)) best = next
  }
  return best
}

export function distanceTo(game: Game, at: Vec3) {
  const p = game.swimmer.position
  return Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z)
}

export function direction(game: Game, at: Vec3) {
  const p = game.swimmer.position
  const angle = aside(p, game.controls.yaw, at)
  const side = Math.abs(angle) < 0.3 ? 'ahead' : Math.abs(angle) > 2.65 ? 'behind' : angle > 0 ? 'left' : 'right'
  return lengthIn(distanceTo(game, at), game.settings.units) + ' ' + side + (p.y - at.y > 1.3 ? ' and down' : '')
}
