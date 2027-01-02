import { expect, test } from 'vitest'
import { createSwimmer, createWorld } from '../sim/step'
import { fresh } from '../sim/vitals'
import { DAYS } from '../site/fixture'
import { held, landing } from './travel'

function trip({ info, env }: typeof DAYS[number]) {
  const swimmer = createSwimmer('me', info.entries[0]!, env)
  swimmer.vitals = fresh()
  const world = createWorld()
  return { swimmer, world, me: 'me', environment: env }
}

test('travel waits for a safe surface and for a pursuing animal to break off', () => {
  const game = trip(DAYS[0]!)
  expect(held(game)).toBe('')
  game.swimmer.mode = 'underwater'
  expect(held(game)).toContain('Surface')
  game.swimmer.mode = 'surface'
  game.swimmer.vitals!.unsafe = true
  expect(held(game)).toContain('danger')
  game.swimmer.vitals!.unsafe = false
  game.world.creatures = { hunter: { mood: 'stalk', target: 'me' } } as unknown as typeof game.world.creatures
  expect(held(game)).toContain('danger')
})

test('a warning to somebody else holds up travel only from close by', () => {
  const game = trip(DAYS[0]!)
  const { x, z } = game.swimmer.position
  const warn = (gap: number, target: string) => {
    game.world.creatures = { seal: { species: 'California sea lion', mood: 'warn', target, position: { x: x + gap, y: 0, z } } } as unknown as typeof game.world.creatures
    return held(game)
  }
  expect(warn(30, 'other')).toBe('')
  expect(warn(10, 'other')).toContain('danger')
  expect(warn(30, 'me')).toContain('danger')
})

test.each(DAYS.filter(d => d === DAYS.find(w => w.site === d.site)))('visited regions have an open landing at $label', day => {
  const game = trip(day)
  for (const region of day.info.regions.filter(r => day.env.terrain.heightAt(r.x, r.z) < 0)) {
    const spot = landing(game, region)
    expect(spot, region.name).toBeDefined()
    expect(Math.hypot(spot!.x - region.x, spot!.z - region.z)).toBeLessThan(region.radius)
    expect(day.env.terrain.heightAt(spot!.x, spot!.z)).toBeLessThanOrEqual(-0.45)
  }
})

test('a cold swimmer gets a way to warm up until travel opens again', () => {
  const game = trip(DAYS[0]!)
  game.swimmer.vitals!.hurt = { by: 'cold', at: game.world.time }
  expect(held(game)).toContain('wetsuit')
  game.world.time += 12
  expect(held(game)).toBe('')
})
