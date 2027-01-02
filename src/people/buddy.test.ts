import { expect, test } from 'vitest'
import { createSwimmer, createWorld, step } from '../sim/step'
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

test('the guide descends first, holds position facing the player and leaves the talking to the tour', () => {
  const { info, env } = DAYS.find(d => d.info.id === 'hanauma-bay')!
  const s = createSwimmer('me', info.entries[0]!, env)
  s.position = { x: -166, y: -0.15, z: -216 }
  s.activity = 'scuba'
  s.mode = 'surface'
  s.vitals = fresh()
  const p = { body: structuredClone(s), intent: {}, away: true } as Person
  const buddy = new Buddy(), world = createWorld()
  const floor = (x: number, z: number) => env.terrain.heightAt(x, z)
  buddy.join(p, s, floor)
  world.swimmers.guide = p.body
  buddy.touring = true
  buddy.order = 'wait'
  buddy.anchor = { ...p.body.position, y: -3 }
  const messages = new Set<string>()
  for (let i = 0; i < 1200; i++) {
    const message = buddy.think(p, s, world, 16, floor, false)
    if (message) messages.add(message)
    step(world, { guide: p.intent }, env)
  }
  const at = p.body.position
  expect(messages.size).toBe(0)
  expect(Math.hypot(at.x - buddy.anchor.x, at.z - buddy.anchor.z)).toBeLessThan(0.8)
  expect(Math.abs(at.y + 3)).toBeLessThan(0.3)
  expect(Math.cos(p.body.yaw - Math.atan2(at.x - s.position.x, at.z - s.position.z))).toBeGreaterThan(0.99)
})
