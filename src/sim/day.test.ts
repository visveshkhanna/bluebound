import { expect, test } from 'vitest'
import { shift } from './day'
import { createWorld, step } from './step'
import type { Environment } from './types'

const empty = {} as Environment

test('the local clock starts held at noon and can step either way across midnight', () => {
  const world = createWorld()
  step(world, {}, empty)
  expect(world.day).toEqual({ hour: 12, speed: 0 })
  shift(world.day, -12.5)
  expect(world.day.hour).toBe(23.5)
  shift(world.day, 0.5)
  expect(world.day.hour).toBe(0)
})

test('clock speed changes only the hour, with the same results on replay', () => {
  const world = createWorld()
  const held = createWorld()
  world.day = { hour: 23.95, speed: 360 }
  const replay = structuredClone(world)
  for (let i = 0; i < 60; i++) {
    for (const state of [world, replay, held]) step(state, {}, empty)
  }
  expect(world.day.hour).toBeCloseTo(0.05, 10)
  expect(world).toEqual(replay)
  expect({ ...world, day: held.day }).toEqual(held)
})
