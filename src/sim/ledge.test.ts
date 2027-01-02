import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { depthAt, laneAt } from '../site/pool'
import { createSwimmer, createWorld, step } from './step'
import { fresh } from './vitals'
import type { Intent } from './types'

const day = DAYS.find((d) => d.info.pool)!
const { info, env } = day
const plan = info.pool!

function afloat(x: number, z: number, yaw: number) {
  const world = createWorld()
  const s = (world.swimmers.a = createSwimmer('a', info.entries[0]!, env))
  Object.assign(s.position, { x, y: -0.2, z })
  Object.assign(s, { mode: 'surface', grounded: false, prone: 1, yaw })
  const input: Intent = { forward: 0, strafe: 0, vertical: 0, yaw, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      step(world, { a: input }, env)
      each?.()
    }
  }
  return { s, input, run }
}

test.each([
  ['the west wall', -12, 5, Math.PI / 2],
  ['the east wall', 12, -12, -Math.PI / 2],
  ['the deep end', 6.25, -24.4, 0],
])('someone afloat can push themselves up at %s', (_, x, z, yaw) => {
  const { s, input, run } = afloat(x, z, yaw)
  run(0.5)
  input.vertical = 1
  const last = { ...s.position }
  run(2, () => {
    const { x, y, z } = s.position
    expect(y).toBeGreaterThanOrEqual(env.terrain.heightAt(x, z))
    expect(Math.hypot(x - last.x, y - last.y, z - last.z)).toBeLessThan(0.15)
    Object.assign(last, s.position)
    if (s.mode === 'walk') input.vertical = 0
  })
  expect(s.mode).toBe('walk')
  expect(s.position.y).toBeCloseTo(plan.deck, 1)
})

test('someone standing in the shallow end can climb out too', () => {
  const { s, input, run } = afloat(-11.9, 21, Math.PI / 2)
  Object.assign(s, { prone: 0, mode: 'wade', grounded: true })
  s.position.y = -1.35
  run(0.5)
  input.vertical = 1
  run(1.6)
  expect(s.position.y).toBeCloseTo(plan.deck, 1)
})

test('nobody climbs out without asking to, or from the middle of the pool', () => {
  const wall = afloat(-12, 5, Math.PI / 2)
  wall.input.forward = 1
  wall.run(6)
  expect(wall.s.position.x).toBeGreaterThan(plan.basin.west - 0.1)
  expect(wall.s.mode).toBe('surface')
  expect(wall.s.atEdge).toBe(true)
  const middle = afloat(laneAt(plan, 4), 0, 0)
  middle.input.vertical = 1
  middle.run(3)
  expect(middle.s.mode).toBe('surface')
  expect(middle.s.atEdge).toBe(false)
})

test('the steps lead down into the water and out again', () => {
  const world = createWorld()
  const s = (world.swimmers.a = createSwimmer('a', info.entries[0]!, env))
  const input: Intent = { forward: 1, strafe: 0, vertical: 0, yaw: Math.PI / 2, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
  const until = (done: () => boolean) => {
    for (let i = 0; i < 3600 && !done(); i++) step(world, { a: input }, env)
    expect(done()).toBe(true)
  }
  until(() => s.position.x < 8)
  expect(s.position.y).toBeLessThan(0)
  input.yaw = -Math.PI / 2
  until(() => s.mode === 'walk' && s.position.x > plan.steps.east)
})

test('a length of the pool takes about as long as it should', () => {
  const { s, input, run } = afloat(laneAt(plan, 4), 24.3, 0)
  input.forward = 1
  let time = 0
  run(60, () => { if (s.position.z > -23.1) time += 1 / 60 })
  expect(time).toBeGreaterThan(33)
  expect(time).toBeLessThan(42)
})

test('the ground under the water follows the plan', () => {
  for (const z of [20, 0, -5, -11, -20]) expect(env.terrain.heightAt(2, z)).toBeCloseTo(-depthAt(plan, z), 1)
})

test('a lane rope stops a swimmer at the surface, and lets one who ducks pass below', () => {
  const rope = env.lido!.ropes.x[5]!
  const { s, input, run } = afloat(rope - 1, 0, -Math.PI / 2)
  s.vitals = fresh()
  input.forward = 1
  run(5)
  expect(s.atRope).toBe(true)
  expect(s.position.x).toBeLessThan(rope)
  input.pitch = -0.9
  input.vertical = -1
  run(2)
  input.pitch = 0
  input.vertical = 0
  run(3)
  expect(s.position.x).toBeGreaterThan(rope + 0.3)
})
