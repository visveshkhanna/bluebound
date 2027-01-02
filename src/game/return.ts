import { traitsOf } from '../life/traits'
import { edge } from '../sim/step'
import { jellies } from '../sim/hazards'
import type { Game } from './game'
import { danger } from './travel'
import type { Visit } from './profile'

export function safeSurface(game: Game, at: NonNullable<Visit['surface']>) {
  const { x, z } = at
  const { environment: { terrain, bounds, sea }, world, settings } = game
  const limit = edge(bounds.water, x, z)
  const floor = terrain.heightAt(x, z) - sea.level
  if (!limit.inside || limit.distance < 6 || !Number.isFinite(floor) || floor > -0.45 || (settings.shallow && floor < -5)) return false
  if (Number.isFinite(terrain.roofAt?.(x, z)) || danger(game, at)) return false
  if (world.boats?.some(b => Math.hypot(b.x - x, b.z - z) < 8)) return false
  if (!settings.calmAnimals && jellies(game.site.info.id, Date.now() / 86400000).some(j => Math.hypot(j.x - x, j.z - z) < 8)) return false
  if (game.herd.animals.some(a => (traitsOf(a.species)?.danger ?? 0) >= 2 && Math.hypot(a.position.x - x, a.position.z - z) < 20)) return false
  return Math.abs(sea.height(x, z, world.time, floor + sea.level) - sea.level) < 0.65 && (floor < -2 || game.stage.ground.brokenAt(x, z) < 0.5)
}
