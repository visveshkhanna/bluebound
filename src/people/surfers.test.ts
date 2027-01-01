import { expect, test } from 'vitest'
import { createSwimmer, createWorld, step } from '../sim/step'
import { lineup, takeBoard } from '../sim/surf'
import type { Intent } from '../sim/types'
import { DAYS } from '../site/fixture'
import { createCast } from './cast'
import { Crowd, type Person } from './crowd'

const still: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
const surfDays = DAYS.filter((d) => d.env.sea.field.peel)

/** A day at the beach nearest to the waves, with the player on the sand unless `place` puts them elsewhere. */
function visit(day = surfDays[0]!, seed = 5) {
  const { info, env } = day
  const [x, z] = env.sea.field.peel!.spot.from
  const far = (e: { x: number; z: number }) => Math.hypot(e.x - x, e.z - z)
  const entry = [...info.entries].sort((a, b) => far(a) - far(b))[0]!
  const world = createWorld()
  world.day.hour = 11
  const crowd = new Crowd(seed, env, entry, createCast(seed))
  const me = (world.swimmers.me = createSwimmer('me', entry, env))
  const surfers = crowd.people.filter((p) => p.surf)
  const run = (seconds: number, each?: () => boolean | void, before?: () => void) => {
    for (let n = 0; n < seconds * 60; n++) {
      before?.()
      crowd.think(world)
      step(world, { ...crowd.intents, me: still }, env)
      crowd.settle()
      if (each?.()) return true
    }
    return false
  }
  return { env, world, crowd, me, surfers, run }
}
const riding = (p: Person) => p.body.ride?.phase === 'stand' || p.body.ride?.phase === 'popup'
const ashore = (p: Person) => p.away || p.surf!.stage === 'ashore'

test.each(surfDays)('$label has a few surfers from the same crowd, who wait apart from each other', (day) => {
  const { crowd, surfers, run } = visit(day)
  expect(surfers.length).toBeGreaterThanOrEqual(3)
  expect(surfers.length).toBeLessThanOrEqual(6)
  expect(crowd.people.length).toBeLessThanOrEqual(createCast(5).length)
  let closest = Infinity
  run(20, () => {
    for (const a of surfers) for (const b of surfers) if (a !== b && !riding(a) && !riding(b)) closest = Math.min(closest, Math.hypot(a.body.position.x - b.body.position.x, a.body.position.z - b.body.position.z))
  })
  expect(closest).toBeGreaterThan(1.5)
})

test('they take turns, and come back out after a ride', () => {
  const { surfers, run } = visit()
  const had = new Set<string>()
  let together = 0
  run(240, () => {
    const up = surfers.filter(riding)
    up.forEach((p) => had.add(p.id))
    together = Math.max(together, up.length)
  })
  expect(had.size).toBeGreaterThanOrEqual(2)
  expect(together).toBe(1)
  expect(surfers.every((p) => !p.away && p.surf!.stage === 'out')).toBe(true)
})

test('nobody drops in on the player', () => {
  const { env, world, me, surfers, run } = visit()
  const spot = lineup(env.sea.field.peel!.spot)
  takeBoard(me, 'longboard', { demand: 1, skill: 0.5 })
  const stood = run(120, () => surfers.some(riding), () => {
    Object.assign(me.position, { x: spot.x, z: spot.z })
    Object.assign(me.ride!, { phase: 'stand', since: world.time })
  })
  expect(stood).toBe(false)
})

test.each(['dusk', 'heavy rain', 'an alarm'])('%s empties the line-up', (why) => {
  const { env, world, crowd, surfers, run } = visit()
  if (why === 'dusk') world.day.hour = 18.7
  else if (why === 'heavy rain') crowd.rain = 1
  else {
    const [x, z] = env.sea.field.peel!.spot.from
    Object.assign(crowd.alarm, { phase: 'alarm', since: 0, last: 0, threat: { id: 'shark', x, y: -2, z } })
    for (const p of surfers) p.alert = world.time
  }
  const held = why === 'an alarm' ? () => void Object.assign(crowd.alarm, { last: world.time }) : undefined
  expect(run(420, () => surfers.every(ashore), held)).toBe(true)
})
