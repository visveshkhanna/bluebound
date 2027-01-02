import { expect, test } from 'vitest'
import { createCraft, CRAFTS, takeCraft } from '../sim/craft'
import { createSwimmer, createWorld, step } from '../sim/step'
import type { Intent } from '../sim/types'
import { DAYS } from '../site/fixture'
import { createCast } from './cast'
import { Crowd } from './crowd'
import { roundTrip } from './paddlers'

const still: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
const calm = DAYS.filter((d, i) => DAYS.findIndex((o) => o.info.id === d.info.id) === i)
  .flatMap((d) => d.info.entries.map((entry) => ({ ...d, entry, name: `${d.info.name}, ${entry.name}` })))
const busy = calm.filter(({ env, entry }) => roundTrip(env, entry))

function visit({ env, entry } = busy[0]!, seed = 5) {
  const world = createWorld()
  world.day.hour = 11
  world.crafts = CRAFTS.map((kind, i) => createCraft(kind, entry.x + i * 4, entry.z, 0))
  for (const c of world.crafts) c.ashore = true
  const crowd = new Crowd(seed, env, entry, createCast(seed))
  const me = (world.swimmers.me = createSwimmer('me', entry, env))
  const out = crowd.people.filter((p) => p.outing)
  const run = (seconds: number, each?: () => void) => {
    for (let n = 0; n < seconds * 60; n++) {
      crowd.think(world)
      step(world, { ...crowd.intents, me: still }, env)
      crowd.settle()
      each?.()
    }
  }
  return { env, world, crowd, me, out, run }
}

test('people paddle everywhere but in a pool', () => {
  const ids = (days: typeof calm) => [...new Set(days.map((d) => d.info.id))]
  expect(ids(busy)).toEqual(ids(calm).filter((id) => id !== 'fifty-metre-pool'))
})

test('whoever is on the beach, three of them are out', () => {
  for (let seed = 1; seed < 9; seed++) expect(visit(busy[0]!, seed).out).toHaveLength(3)
})

test.each(busy)('$name: they go round on the water for minutes without falling in or running aground', { timeout: 120_000 }, (day) => {
  const { env, world, out, run } = visit(day)
  run(1)
  expect(out).toHaveLength(3)
  expect(world.crafts!.slice(0, 3).every((c) => !c.rider)).toBe(true)
  const went = out.map(() => 0)
  let shallow = -Infinity
  let closest = Infinity
  let falls = 0
  run(100, () => {
    out.forEach((p, i) => {
      const { craft } = p.outing!
      went[i]! += Math.hypot(craft.vx, craft.vz) / 60
      if (p.body.crew?.phase !== 'ride') falls++
      shallow = Math.max(shallow, env.terrain.heightAt(craft.x, craft.z))
      for (const q of out) if (q !== p) closest = Math.min(closest, Math.hypot(craft.x - q.outing!.craft.x, craft.z - q.outing!.craft.z))
    })
  })
  expect(falls).toBe(0)
  expect(Math.min(...went)).toBeGreaterThan(40)
  expect(shallow).toBeLessThan(-0.8)
  expect(closest).toBeGreaterThan(3)
})

test('they turn aside for somebody in the water', () => {
  const { me, out, run } = visit()
  run(1)
  const { craft } = out[0]!.outing!
  let least = Infinity
  // Right in the way, a few seconds ahead.
  const ahead = { x: craft.x - Math.sin(craft.yaw) * 18, z: craft.z - Math.cos(craft.yaw) * 18 }
  run(30, () => {
    Object.assign(me.position, { ...ahead, y: -0.15 })
    Object.assign(me, { mode: 'surface', prone: 1, grounded: false })
    least = Math.min(least, Math.hypot(craft.x - ahead.x, craft.z - ahead.z))
  })
  expect(least).toBeGreaterThan(2.5)
})

test('they are gone by night, and out again in the morning', () => {
  const { world, out, run } = visit()
  run(1)
  world.day.hour = 21
  run(1)
  expect(out.every((p) => p.away && p.outing!.craft.stored)).toBe(true)
  world.day.hour = 10
  run(1)
  expect(out.every((p) => !p.away && !p.outing!.craft.stored && p.body.crew)).toBe(true)
})

test('a downpour brings them in, but nobody vanishes beside a player', () => {
  const { world, crowd, me, out, run } = visit()
  run(1)
  const [mate] = out
  takeCraft(world, me, 0, crowd['env'], { demand: 1, seated: true })
  const own = world.crafts![0]!
  crowd.rain = 1
  run(140, () => Object.assign(own, { x: mate!.outing!.craft.x + 8, z: mate!.outing!.craft.z, ashore: false }))
  expect(mate!.away).toBe(false)
  expect(out.slice(1).some((p) => p.away)).toBe(true)
})

test('they stay with their own craft when the beach is laid out anew', () => {
  const { world, out, run } = visit()
  run(1)
  world.crafts = CRAFTS.map((kind) => createCraft(kind, 0, 0, 0))
  run(2)
  for (const p of out) expect(world.crafts[p.body.crew!.craft]).toBe(p.outing!.craft)
})

test('changing month replaces the visiting boats and keeps the player’s craft', () => {
  const { world, env, run } = visit()
  run(1)
  const own = world.crafts!.slice(0, CRAFTS.length)
  for (let month = 0; month < 4; month++) {
    const crowd = new Crowd(5, env, busy[0]!.entry, createCast(5))
    crowd.think(world)
    expect(world.crafts).toHaveLength(own.length + 3)
    own.forEach((craft, i) => expect(world.crafts![i]).toBe(craft))
    for (const p of crowd.people) if (p.outing) expect(world.crafts).toContain(p.outing.craft)
  }
})
