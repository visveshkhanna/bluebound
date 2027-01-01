import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { Swim } from '../game/records'
import { createSwimmer, createWorld, step } from './step'
import type { Intent } from './types'

const { info, env } = DAYS[0]!

function run(power: boolean) {
  const world = createWorld()
  const s = world.swimmers.a = createSwimmer('a', info.entries[0]!, env)
  Object.assign(s, { mode: 'underwater', prone: 1, grounded: false, position: { x: -154, y: -4, z: -166 } })
  if (power) s.gear = { scooter: 'scooter' }
  const input: Intent = { forward: 1, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: true, stroke: 'freestyle', activity: 'swim' }
  const swim = new Swim()
  const tick = () => { step(world, { a: input }, env); return swim.tick(s, {}) }
  for (let i = 0; i < 150; i++) tick()
  return { s, input, tick }
}

test('a scooter adds about 1.4 m/s without setting swimming records', () => {
  const fins = run(false), tow = run(true)
  expect(fins.s.velocity.z - tow.s.velocity.z).toBeCloseTo(1.4, 0)
  expect(tow.s.charge).toBeCloseTo(1 - 2.5 / 180, 5)
  expect(tow.tick()).toBe(0)
  expect(fins.tick()).toBeGreaterThan(1)
  tow.input.fast = false
  const left = tow.s.charge
  tow.tick()
  expect(tow.s.powered).toBe(false)
  expect(tow.s.charge).toBe(left)
})

test('an empty battery stays empty in water, including when changing gear, and recharges on shore', () => {
  const { s, tick } = run(true)
  s.charge = 0.00001
  tick()
  tick()
  expect(s.powered).toBe(false)
  s.gear = {}
  tick()
  s.gear.scooter = 'scooter'
  tick()
  expect(s.charge).toBe(0)
  Object.assign(s, { mode: 'walk', grounded: true, prone: 0, position: createSwimmer('a', info.entries[0]!, env).position })
  tick()
  expect(s.charge).toBeGreaterThan(0)
})
