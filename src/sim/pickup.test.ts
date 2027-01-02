import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { boatsStep, createBoat } from './boat'
import { call, route } from './pickup'
import { createSwimmer, createWorld } from './step'

const sites = DAYS.filter(d => d.info.moorings && d === DAYS.find(w => w.site === d.site))
test.each(sites)('the boat reaches open water and slows on approach at $label', ({ info, env }) => {
  const world = createWorld()
  const b = createBoat(info.moorings![0]!)
  world.boats = [b]
  const s = world.swimmers.me = createSwimmer('me', info.entries[0]!, env)
  const to = info.regions.find(r => ['Deep bay', 'Turtle grass', 'Canyon lip', 'The Channel', 'The drop-off', 'Penguin water'].includes(r.name))!
  s.position = { x: to.x, z: to.z, y: -0.2 }
  s.mode = 'surface'
  expect(call(b, world, env, 'me')).toBe(true)
  const gap = () => Math.hypot(to.x - b.x, to.z - b.z)
  let fastest = 0, close = 0
  for (let i = 0; i < 300 * 60; i++) {
    world.time = i / 60
    boatsStep(world, {}, env)
    fastest = Math.max(fastest, b.speed)
    if (gap() < 10) close = Math.max(close, b.speed)
    if (!b.pickup && b.speed === 0) break
  }
  expect(gap()).toBeGreaterThan(3.5)
  expect(gap()).toBeLessThan(10)
  expect(fastest).toBeGreaterThan(4)
  expect(close).toBeLessThan(3)
  expect(b.pickup).toBeUndefined()
})

test('the route goes around land and other swimmers', () => {
  const env = sites[0]!.env
  const terrain = { normalAt: env.terrain.normalAt, heightAt: (x: number, z: number) => Math.hypot(x, z) < 14 ? 4 : -5 }
  const path = route({ x: -50, z: 0 }, { x: 50, z: 0 }, { ...env, terrain }, [{ x: 25, z: 0 }])
  expect(path.length).toBeGreaterThan(1)
  expect(path.some(p => Math.abs(p.z) > 14)).toBe(true)
})

test('a boat stops following a swimmer who blacked out', () => {
  const { info, env } = sites[0]!
  const world = createWorld()
  const boat = createBoat(info.moorings![0]!)
  world.boats = [boat]
  const s = world.swimmers.me = createSwimmer('me', info.entries[0]!, env)
  s.position = { x: 40, z: 40, y: -0.2 }
  expect(call(boat, world, env, 'me')).toBe(true)
  s.vitals = { health: 0, air: 0, airFull: 40, stamina: 0, out: { at: 0, by: 'breath' } }
  boatsStep(world, {}, env)
  expect(boat.pickup).toBeUndefined()
})
