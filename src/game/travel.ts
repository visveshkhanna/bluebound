import { offshore } from '../sim/currents'
import { call } from '../sim/pickup'
import { edge } from '../sim/step'
import type { Region } from '../site/site'
import type { Game } from './game'
import { nextBuoy } from './progress'

type Journey = Pick<Game, 'world' | 'environment' | 'me' | 'swimmer'>
type Point = { x: number; z: number }
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)

export function requestBoat(game: Game) {
  const { world, swimmer, environment, hud } = game
  const boat = world.boats?.[0]
  if (!boat || swimmer.passage || swimmer.crew || boat.pilot) return
  if (boat.pickup) {
    boat.pickup = undefined
    hud.say('Boat call cancelled')
  } else if (gap(boat, swimmer.position) < 10) hud.say('The boat is already close by.')
  else if (nextBuoy()) hud.say('Finish the race before calling the boat.')
  else if (call(boat, world, environment, game.me)) hud.say('Boat on its way. Watch the compass.', 4)
  else hud.say('The boat needs a clear route. Try deeper water.', 5)
}

export function danger({ world, environment, me }: Journey, at: Point) {
  const { sea, terrain } = environment
  if (sea.rip && offshore(sea.rip, at.x, sea.level, at.z, world.time, terrain.heightAt(at.x, at.z), sea.level) > 0.24) return true
  for (const id in world.creatures) {
    const a = world.creatures[id]!
    // A seal scolding somebody else along the beach is no danger here.
    if (['warn', 'charge', 'stalk', 'bite'].includes(a.mood) && (a.target === me || gap(at, a.position) < (a.mood === 'warn' ? 15 : 45))) return true
    if (a.species.endsWith('shark') && a.species !== 'Leopard shark' && gap(at, a.position) < 35) return true
  }
  return false
}

export function held(game: Journey) {
  const { swimmer: s, world } = game
  if (nextBuoy()) return 'Finish the race to travel.'
  if (s.passage || s.ride || s.crew) return 'Leave the boat or board to travel.'
  if (s.mode === 'underwater') return 'Surface to travel.'
  const v = s.vitals
  if (v?.out || v?.unsafe || danger(game, s.position)) return 'Move clear of danger to travel.'
  if (v?.hurt && world.time - v.hurt.at < 12) {
    if (v.hurt.by === 'cold') return 'Too cold. Warm up ashore or try a wetsuit in Swimmer.'
    return 'Move clear of danger to travel.'
  }
  return ''
}

export function landing(game: Journey, region: Region) {
  const { terrain, bounds, sea } = game.environment
  let shallows: Point | undefined
  for (let r = 0; r < region.radius; r += 4) {
    for (let i = 0; i < (r ? 16 : 1); i++) {
      const x = region.x + r * Math.sin(i * Math.PI / 8), z = region.z + r * Math.cos(i * Math.PI / 8)
      const limit = edge(bounds.water, x, z)
      if (!limit.inside || limit.distance < 6 || sea.level - terrain.heightAt(x, z) < 0.45 || Number.isFinite(terrain.roofAt?.(x, z))) continue
      if (game.world.boats?.some(b => gap(b, { x, z }) < 6) || game.world.crafts?.some(c => gap(c, { x, z }) < 4) || danger(game, { x, z })) continue
      if (sea.level - terrain.heightAt(x, z) >= 1.8) return { x, z }
      shallows ??= { x, z }
    }
  }
  return shallows
}
