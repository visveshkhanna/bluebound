import { expect, test } from 'vitest'
import { createCast } from '../people/cast'
import { Crowd } from '../people/crowd'
import { envOf, readSite } from '../site/fixture'
import { createSwimmer, createWorld, step } from './step'
import { floats, sit, slip } from './tube'
import type { Intent } from './types'

const site = readSite('ginnie-springs')
const env = envOf(site)
const river = env.sea.river!
const channel = river.channel(12)
const idle: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }

function float(x: number, z: number) {
  const world = createWorld()
  const s = (world.swimmers.a = createSwimmer('a', site.info.entries[0]!, env))
  Object.assign(s.position, { x, z })
  sit(s)
  return { s, p: s.position, tick: (i: Partial<Intent> = {}) => step(world, { a: { ...idle, ...i } }, env) }
}

test('a tube drifts from the landing to the end of the river by itself, in deep enough water all the way', () => {
  const { s, p, tick } = float(channel[1]!.x, channel[1]!.z)
  const end = channel.at(-1)!
  let wet = true
  for (let i = 0; i < 60 * 60 * 45 && p.x > end.x + 30; i++) {
    tick()
    wet &&= floats(env, p.x, p.z)
  }
  expect(wet).toBe(true)
  expect(p.x).toBeLessThanOrEqual(end.x + 30)
  expect(s.tube!.metres).toBeGreaterThan(600)
})

test('hands move it across the river but not back up', () => {
  const from = channel[20]!
  const across = float(from.x, from.z), plain = float(from.x, from.z), up = float(from.x, from.z)
  const before = channel[18]!
  const yaw = Math.atan2(from.x - before.x, from.z - before.z)
  for (let i = 0; i < 60 * 15; i++) {
    plain.tick()
    across.tick({ forward: 1, yaw: yaw + Math.PI / 2 })
    up.tick({ forward: 1, yaw })
  }
  expect(Math.hypot(across.p.x - plain.p.x, across.p.z - plain.p.z)).toBeGreaterThan(2.5)
  expect(Math.hypot(up.p.x - before.x, up.p.z - before.z)).toBeGreaterThan(Math.hypot(from.x - before.x, from.z - before.z) - 2)
})

test('trunks in the water stop a tube', () => {
  for (const [ax, az, bx, bz, thick] of river.info.logs) {
    const x = (ax + bx) / 2, z = (az + bz) / 2
    if (!floats(env, x, z)) continue
    const { p, tick } = float(x + 0.3, z)
    for (let i = 0; i < 600; i++) tick()
    const dx = bx - ax, dz = bz - az
    const t = Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz)))
    expect(Math.hypot(p.x - ax - t * dx, p.z - az - t * dz)).toBeGreaterThan(thick + 0.4)
  }
})

test('two tubes bump and do not go through each other', () => {
  const { x, z } = channel[20]!
  const { p, s } = float(x, z)
  const world = createWorld()
  const o = createSwimmer('b', site.info.entries[0]!, env)
  Object.assign(o.position, { x: x + 0.4, z })
  sit(o, 1)
  Object.assign(world.swimmers, { a: s, b: o })
  for (let i = 0; i < 240; i++) step(world, {}, env)
  expect(Math.hypot(p.x - o.position.x, p.z - o.position.z)).toBeGreaterThan(1)
})

test('whoever slips out is swimming', () => {
  const { s, p, tick } = float(channel[20]!.x, channel[20]!.z)
  slip(s, env)
  for (let i = 0; i < 180; i++) tick()
  expect(s.tube).toBeUndefined()
  expect(s.mode).toBe('surface')
  expect(p.y).toBeGreaterThan(-0.4)
})

test('six people float down in the day and none at night', () => {
  const world = createWorld()
  const crowd = new Crowd(3, env, site.info.entries[0]!, createCast(3))
  const afloat = (hour: number) => {
    world.day.hour = hour
    for (let i = 0; i < 120; i++) {
      crowd.think(world)
      step(world, crowd.intents, env)
      crowd.settle()
    }
    return crowd.people.filter((p) => !p.away && p.body.tube).length
  }
  expect(afloat(12)).toBe(6)
  expect(afloat(22)).toBe(0)
})
