import { expect, test } from 'vitest'
import { createSwimmer, createWorld } from '../sim/step'
import { fresh } from '../sim/vitals'
import { DAYS } from '../site/fixture'
import { ripAt } from '../sim/currents'
import { Sea } from '../sim/waves'
import { danger, held, landing } from './travel'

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
  game.swimmer.vitals!.unsafe = 'reef'
  expect(held(game)).toContain('reef')
  game.swimmer.vitals!.unsafe = false
  game.world.creatures = { hunter: { mood: 'stalk', target: 'me' } } as unknown as typeof game.world.creatures
  expect(held(game)).toContain('nearby')
})

test('a warning to somebody else holds up travel only from close by', () => {
  const game = trip(DAYS[0]!)
  const { x, z } = game.swimmer.position
  const warn = (gap: number, target: string) => {
    game.world.creatures = { seal: { species: 'California sea lion', mood: 'warn', target, position: { x: x + gap, y: 0, z } } } as unknown as typeof game.world.creatures
    return held(game)
  }
  expect(warn(30, 'other')).toBe('')
  expect(warn(10, 'other')).toContain('nearby')
  expect(warn(30, 'me')).toContain('nearby')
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

test('travel checks the same rip current as the swimmer at high tide', () => {
  const day = DAYS.find(d => d.info.id === 'hanauma-bay')!
  const sea = new Sea(day.env.sea.field)
  sea.level = 0.302
  const game = trip(day)
  const x = -359.053, z = -85.619
  const floor = day.env.terrain.heightAt(x, z)
  const before = { x: 0, z: 0 }, after = { x: 0, z: 0 }
  sea.flow(x, sea.level, z, 0, floor, before)
  sea.rip = ripAt(day.info, sea.field.swells[0].amplitude)
  sea.flow(x, sea.level, z, 0, floor, after)
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.24)
  expect(danger({ ...game, environment: { ...game.environment, sea } }, { x, z })).toBe(true)
})

test('a cold swimmer gets a way to warm up until travel opens again', () => {
  const game = trip(DAYS[0]!)
  game.swimmer.vitals!.hurt = { by: 'cold', at: game.world.time }
  expect(held(game)).toContain('wetsuit')
  expect(held(game)).toContain('Resume for 12 s')
  game.world.time += 4.3
  expect(held(game)).toContain('Resume for 8 s')
  game.world.time += 7.7
  expect(held(game)).toBe('')
})
