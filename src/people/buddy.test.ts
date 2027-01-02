import { expect, test } from 'vitest'
import { createSwimmer, createWorld } from '../sim/step'
import { fresh } from '../sim/vitals'
import { DAYS } from '../site/fixture'
import { Buddy } from './buddy'
import type { Person } from './crowd'

test('a buddy watches a freedive from above, follows scuba and shares only within reach', () => {
  const { info, env } = DAYS[0]!
  const s = createSwimmer('me', info.entries[0]!, env)
  const p = { body: structuredClone(s), intent: {}, away: true } as Person
  const buddy = new Buddy(), world = createWorld()
  const think = () => buddy.think(p, s, world, 16, () => -20, false)
  s.vitals = fresh()
  s.activity = 'freedive'
  s.mode = 'underwater'
  s.position.y = -8
  think()
  expect(p.body.position.y).toBeGreaterThan(-1)
  expect(p.intent.vertical).toBe(0)
  s.activity = 'scuba'
  s.vitals.tank = 0
  think()
  expect(p.intent.vertical).toBeLessThan(0)
  expect(s.vitals.sharing).toBe(false)
  Object.assign(p.body.position, s.position)
  p.body.mode = 'underwater'
  think()
  expect(s.vitals.sharing).toBe(true)
  expect(buddy.reserve).toBeLessThan(1)
  s.vitals.tank = 0.15
  think()
  expect(s.vitals.sharing).toBe(false)
  buddy.order = 'help'
  think()
  expect(s.vitals.sharing).toBe(true)
  buddy.reserve = 0
  think()
  expect(s.vitals.sharing).toBe(false)
})

test('a buddy waits at the surface where the tide has it', () => {
  const { info, env } = DAYS[0]!
  const s = createSwimmer('me', info.entries[0]!, env)
  const p = { body: structuredClone(s), intent: {}, away: true } as Person
  const world = { ...createWorld(), tide: -1.4 }
  Object.assign(s, { vitals: fresh(), activity: 'freedive', mode: 'underwater' })
  s.position.y = -8
  new Buddy().think(p, s, world, 16, () => -20, false)
  expect(p.body.position.y).toBeLessThan(-1.4)
  expect(p.body.position.y).toBeGreaterThan(-1.8)
})
