import { createCraft } from '../sim/craft'
import { hauling } from '../sim/ledge'
import { expect, test } from 'vitest'
import type { Entry } from '../site/site'
import { createSwimmer, createWorld } from '../sim/step'
import { TICK, type Environment } from '../sim/types'
import { FixedClock, Flotilla, Interpolated, mixAngle } from './loop'

const env = { terrain: { heightAt: () => 1 } } as unknown as Environment
const entry: Entry = { id: 'e', name: 'E', x: 0, z: 0, facing: [0, -1] }

test('real time becomes whole ticks with the remainder carried over', () => {
  const clock = new FixedClock()
  let ticks = 0
  const rest = clock.advance(2.5 * TICK, () => ticks++)
  expect(ticks).toBe(2)
  expect(rest).toBeCloseTo(0.5)
  clock.advance(0.5 * TICK, () => ticks++)
  expect(ticks).toBe(3)
})

test('a long stall is not replayed', () => {
  let ticks = 0
  new FixedClock().advance(60, () => ticks++)
  expect(ticks).toBeLessThanOrEqual(6)
})

test('angles turn the short way', () => {
  expect(mixAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 1)
})

test('drawing between ticks blends motion and never writes to the simulation', () => {
  const world = createWorld()
  const swimmer = (world.swimmers.me = createSwimmer('me', entry, env))
  swimmer.phase = 0.95
  const drawn = new Interpolated(world, 'me')
  drawn.remember()
  swimmer.position.x = 2
  swimmer.phase = 0.05
  const before = structuredClone(world)
  drawn.blend(0.5)
  expect(drawn.now.position.x).toBeCloseTo(1)
  expect(Math.min(drawn.now.phase, 1 - drawn.now.phase)).toBeCloseTo(0)
  expect(world).toEqual(before)
})

test('the drawn swimmer leaves the climbing pose at the top of a ledge', () => {
  const world = createWorld()
  const s = world.swimmers.me = createSwimmer('me', entry, env)
  s.haul = { time: 1.49, fromX: 0, fromY: 0, fromZ: 0, toX: 1, toY: 1, toZ: 0 }
  const drawn = new Interpolated(world, 'me')
  hauling(s, undefined, env)
  expect(s.haul).toBeUndefined()
  drawn.blend(1)
  expect(drawn.now.haul).toBeUndefined()
})

test('a replacement craft does not inherit an anchor or rider from the previous swim', () => {
  const crafts = [createCraft('kayak', 0, 0, 0)]
  const fleet = new Flotilla(() => crafts)
  Object.assign(crafts[0]!, { anchor: { x: 1, z: 2 }, rider: 'me', gybed: 12 })
  fleet.remember()
  fleet.blend(1)
  crafts[0] = createCraft('kayak', 5, 0, 0)
  fleet.remember()
  fleet.blend(1)
  expect(fleet.now).toEqual(crafts)
})
