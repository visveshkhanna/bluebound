import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { logDive, newDive } from './scuba'
import { createSwimmer, createWorld, step } from './step'
import { TICK, type Activity, type Intent } from './types'

function offshore(activity: Activity) {
  const { info, env } = DAYS[0]!
  const world = createWorld()
  const s = createSwimmer('diver', info.entries[0]!, env)
  world.swimmers.diver = s
  Object.assign(s.position, { x: 230.5, z: 173.5, y: -0.17 })
  Object.assign(s, { mode: 'surface', prone: 1, grounded: false, activity })
  const log = newDive()
  const input: Intent = { activity, forward: 0, vertical: 0, strafe: 0, fast: false, yaw: 0, pitch: 0, stroke: 'freestyle' }
  function swim(seconds: number) {
    for (let i = 0; i < seconds / TICK; i++) {
      step(world, { diver: input }, env)
      logDive(log, s, 0, false)
    }
  }
  return { s, log, input, swim }
}

test('a snorkeller can look down while swimming over the reef and choose when to dive', () => {
  const { swim, input, s } = offshore('snorkel')
  input.pitch = -1
  input.forward = 1
  swim(8)
  expect(s.mode).toBe('surface')
  expect(s.position.z).toBeLessThan(168)
  input.vertical = -1
  swim(2)
  expect(s.mode).toBe('underwater')
  input.vertical = 1
  input.forward = 0
  swim(7)
  expect(s.mode).toBe('surface')
})

test('a diver can vent to sink, hover level, ascend gently or get a warning for rushing', () => {
  const { swim, input, s, log } = offshore('scuba')
  input.vertical = -1
  swim(10)
  expect(s.mode).toBe('underwater')
  expect(log.depth).toBeGreaterThan(5)
  input.vertical = 0
  swim(3)
  const start = s.position.y
  swim(12)
  expect(s.position.y).toBeCloseTo(start, 2)
  expect(Math.abs(s.pitch)).toBeLessThan(0.01)
  input.vertical = 1
  swim(4)
  expect(s.position.y).toBeGreaterThan(start + 0.35)
  expect(log.tooFast).toBe(false)
  input.fast = true
  swim(2)
  expect(log.tooFast).toBe(true)
  input.vertical = 0
  swim(3)
  expect(log.tooFast).toBe(false)
})

test('deeper dives and harder swimming draw more air, except with unlimited breath', () => {
  const { s } = offshore('scuba')
  s.mode = 'underwater'
  function minute(depth: number, effort: number, unlimited = false) {
    const d = newDive()
    s.position.y = -depth
    s.effort = effort
    for (let i = 0; i < 60 / TICK; i++) logDive(d, s, 0, unlimited)
    return d
  }
  const shallow = minute(10, 0)
  const deep = minute(23, 0)
  expect(deep.bottomTime).toBeCloseTo(60)
  expect(deep.tank).toBeLessThan(shallow.tank)
  expect(deep.noStop).toBeLessThan(shallow.noStop)
  expect(minute(23, 1).tank).toBeLessThan(deep.tank)
  expect(minute(23, 1, true).tank).toBe(1)
})

test('a safety stop counts down only while hovering in its depth band', () => {
  const { log, s } = offshore('scuba')
  s.mode = 'underwater'
  const stay = (depth: number, seconds: number) => {
    s.position.y = -depth
    for (let i = 0; i < seconds / TICK; i++) logDive(log, s, 0, false)
  }
  stay(18, 180)
  expect(log.safetyStop).toBe(180)
  stay(5, 30)
  stay(7, 20)
  expect(log.safetyStop).toBeCloseTo(150)
  stay(5, 151)
  expect(log.safetyStop).toBe(0)
  const air = log.tank
  s.mode = 'surface'
  logDive(log, s, 0, false)
  expect(log.tank).toBe(air)
  expect(log.bottomTime).toBe(0)
})
