import { describe, expect, test } from 'vitest'
import { DAYS } from '../site/fixture'

import { createSwimmer, createWorld, layer, step, within } from './step'
import type { Intent } from './types'

const { info, env } = DAYS[0]!
const { terrain, sea } = env

function setup(index = 0, { info, env } = DAYS[0]!) {
  const { sea } = env
  const world = createWorld()
  const s = createSwimmer('a', info.entries[index]!, env)
  world.swimmers.a = s
  const input: Intent = {
    forward: 1,
    strafe: 0,
    vertical: 0,
    yaw: s.yaw,
    pitch: 0,
    fast: true,
    stroke: 'freestyle',
    activity: 'swim',
  }
  const p = s.position
  const ground = () => layer(env, p).terrain.heightAt(p.x, p.z)
  const tick = () => step(world, { a: input }, env)
  return { world, s, input, p, ground, tick, sea }
}

describe.each(DAYS)('$label', (day) => {
  const entries = day.info.entries.map((entry, index) => ({ name: entry.name, index, aboard: entry.aboard })).filter((e) => !e.aboard)
  // Big waves may knock people about, but never trap them.
  const mild = day.site === DAYS[0]!.site

  // A pool has walls to climb, not a beach to walk up, and a river takes people along.
  if (!day.info.pool && !day.info.river) for (const { name, index } of entries)
    for (const style of ['freestyle', 'breaststroke'] as const)
      for (const fast of [false, true])
        test(`${name} ${style} round trip, fast=${fast}`, () => {
          const { world, s, input, p, ground, tick } = setup(index, day)
          input.stroke = style
          input.fast = fast
          let max = 0
          let previous = -100
          for (const out of [true, false]) {
            const modes: string[] = []
            for (let i = 0; i < 18000 && (out ? ground() > -4 : ground() < 0.5 || s.mode !== 'walk'); i++) {
              const { x, y, z } = p
              tick()
              max = Math.max(max, 60 * Math.hypot(x - p.x, y - p.y, z - p.z))
              if (modes.at(-1) !== s.mode) {
                if (mild) expect(world.tick - previous).toBeGreaterThan(8)
                previous = world.tick
                modes.push(s.mode)
              }
              if (p.y < ground()) throw Error('Below terrain')
            }
            expect(max).toBeLessThan(mild ? (fast ? 4.5 : 3.8) : 12)
            if (mild) expect(modes).not.toContain('underwater')
            expect(modes.at(-1)).toBe(out ? 'surface' : 'walk')
            expect(out ? ground() <= -4 : ground() >= 0.5).toBe(true)
            if (mild && out) expect(world.time).toBeLessThan(fast ? 150 : 250)
            input.yaw += Math.PI
          }
        })

  test.each(entries)('can reach swimming depth from $name', ({ index }) => {
    const { s, tick } = setup(index, day)
    for (let i = 0; i < 12000 && s.mode !== 'surface'; i++) tick()
    expect(s.mode).toBe('surface')
  })

  test.each(entries)('15 minute seeded swim from $name', ({ index }) => {
    const { s, input, tick, p, ground } = setup(index, day)
    let seed = index + 1
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32
    const yaw = s.yaw
    let distance = 0
    for (let i = 0; i < 54000; i++) {
      if (i % 120 === 0) {
        input.yaw = yaw + (random() - 0.5) * 3
        input.pitch = random() * 2 - 1
        input.fast = random() > 0.35
        input.vertical = random() > 0.8 ? 1 : 0
        input.strafe = random() * 2 - 1
      }
      const { x, y, z } = p
      tick()
      const delta = Math.hypot(x - p.x, y - p.y, z - p.z)
      if (
        !(
          delta < 0.3 &&
          p.y >= ground() &&
          Number.isFinite(s.pitch + s.yaw + s.phase + s.effort + s.immersion)
        )
      )
        throw Error('Invalid motion at ' + i)
      distance += delta
    }
    expect(distance).toBeGreaterThan(500)
  })
})

function offshore() {
  const result = setup()
  Object.assign(result.p, { x: 230.5, z: 173.5, y: -0.17 })
  Object.assign(result.s, { prone: 1, mode: 'surface', grounded: false })
  result.input.forward = 0
  return result
}

test('dive', () => {
  const { world, s, p, input, tick } = offshore()
  input.activity = 'freedive'
  for (const dir of [-1, 1]) {
    input.vertical = dir
    for (let i = 0; i < 1800 && (dir < 0 ? !s.grounded : s.mode !== 'surface'); i++) tick()
    expect(world.time).toBeLessThan(dir < 0 ? 11 : 22)
    expect(s.mode).toBe(dir < 0 ? 'underwater' : 'surface')
    if (dir < 0) expect(p.y).toBeLessThan(-19)
  }
})
test('float', () => {
  const { world, s, p, tick, ground } = offshore()
  let max = 0
  for (let i = 0; i < 7800; i++) {
    tick()
    // Dropped in at the mean level, they first have to find the wave.
    if (i >= 600) max = Math.max(max, Math.abs(sea.height(p.x, p.z, world.time, ground()) - p.y - 0.17))
  }
  expect(s.mode).toBe('surface')
  expect(max).toBeLessThan(0.1)
})
for (const stroke of ['freestyle', 'breaststroke'] as const)
  for (const fast of [false, true])
    test(stroke + fast, () => {
      const { p, input, tick } = offshore()
      Object.assign(input, { stroke, fast, forward: 1 })
      for (let i = 0; i < 600; i++) tick()
      const { x, z } = p
      for (let i = 0; i < 1200; i++) tick()
      const speed = Math.hypot(p.x - x, p.z - z) / 20
      input.forward = 0
      const start = { ...p }
      for (let i = 0; i < 180; i++) tick()
      expect(speed).toBeCloseTo((fast ? 1.9 : 1.3) * (stroke === 'freestyle' ? 1 : 0.8), 1)
      const glide = Math.hypot(p.x - start.x, p.z - start.z)
      expect(glide).toBeGreaterThan(1)
      expect(glide).toBeLessThan(4)
    })

for (const index of [0, 1])
  for (const fast of [false, true])
    test(`${info.entries[index]!.name}: nobody swims until the water covers 85% of them, fast=${fast}`, () => {
      const { world, s, p, input, tick, ground } = setup(index)
      input.fast = fast
      // Looking down at the water is not a wish to lie in it.
      input.pitch = -1.2
      for (let i = 0; i < 12000 && s.prone === 0; i++) tick()
      expect(s.mode).toBe('surface')
      expect((sea.height(p.x, p.z, world.time, ground()) - ground()) / s.height).toBeGreaterThan(0.84)
      input.pitch = 0
      let under = 0
      for (let i = 0; i < 120; i++) {
        tick()
        const hips = p.y + (1 - s.prone) * s.height * 0.55
        under = Math.max(under, sea.height(p.x, p.z, world.time, ground()) - hips)
      }
      expect(under).toBeLessThan(0.75)
    })

test('standing still at chest depth, waves float nobody, and waist depth is too shallow to lie down', () => {
  const { s, input, tick, ground } = setup()
  for (let i = 0; i < 6000 && ground() > -0.95; i++) tick()
  Object.assign(input, { forward: 0, vertical: -1 })
  for (let i = 0; i < 20; i++) tick()
  expect(s.mode).toBe('wade')
  Object.assign(input, { forward: 1, vertical: 0 })
  for (let i = 0; i < 6000 && ground() > -1.3; i++) tick()
  input.forward = 0
  for (let i = 0; i < 1800; i++) {
    tick()
    expect(s.mode).toBe('wade')
  }
})

test.each([1.68, 1.8])('Dive respects the start depth for a %s m swimmer crossing a reef', height => {
  const { s, input, world } = setup()
  s.height = height
  input.forward = 0
  input.vertical = -1
  let depth = height * 0.7
  const flat = { ...env, terrain: Object.assign(Object.create(terrain), { heightAt: () => -depth }), sea: Object.assign(Object.create(sea), { height: () => 0 }) }
  const advance = () => step(world, { a: input }, flat)
  advance()
  expect(s.mode).toBe('wade')
  depth = height * 0.86
  advance()
  expect(s.mode).toBe('surface')
  depth = height * 0.7
  input.vertical = 0
  advance()
  expect(s.mode).toBe('surface')
  input.vertical = 1
  advance()
  expect(s.mode).toBe('wade')
})

test('open water buffer gradually opposes outward swimming', () => {
  const { s, p, input, world } = offshore()
  const edge = p.z + 40
  const bounds = {
    ...info.bounds,
    water: [
      [0, 0],
      [500, 0],
      [500, edge],
      [0, edge],
    ] as [number, number][],
  }
  input.yaw = Math.PI
  input.forward = 1
  let peak = 0
  for (let i = 0; i < 1200; i++) {
    step(world, { a: input }, { terrain, sea, bounds })
    peak = Math.max(peak, s.velocity.z)
    if (p.z >= edge) throw Error('Left bay')
  }
  expect(peak).toBeGreaterThan(1.8)
  expect(p.z).toBeGreaterThan(edge - 20)
  expect(Math.abs(s.velocity.z)).toBeLessThan(0.7)
})

test('missing and invalid inputs leave other swimmers and replay intact', () => {
  const { world, input } = setup()
  world.swimmers.b = createSwimmer('b', info.entries[1]!, env)
  const replay = structuredClone(world)
  const bad = { ...input, yaw: NaN, pitch: Infinity, forward: 200, strafe: -Infinity, vertical: NaN }
  for (let i = 0; i < 600; i++) {
    step(world, { a: bad }, env)
    step(replay, { a: { ...input, yaw: world.swimmers.a!.yaw } }, env)
  }
  expect(world).toEqual(replay)
  expect(world.swimmers.b!.position.x).toBe(info.entries[1]!.x)
})

test('looking down dives and a level gaze lets the swimmer glide up', () => {
  const { input, s, p, tick } = offshore()
  input.forward = 1
  input.pitch = -Math.PI / 3
  input.fast = false
  for (let i = 0; i < 360; i++) tick()
  expect(s.mode).toBe('underwater')
  expect(p.y).toBeLessThan(-3)
  input.forward = 0
  input.pitch = 0
  for (let i = 0; i < 1200; i++) tick()
  expect(s.mode).toBe('surface')
})

test('a diagonal approach slides along a cliff and can turn away', () => {
  const { world, input, p } = setup()
  const start = { ...p }
  const cliff = {
    heightAt: (x: number) => start.y + Math.max(0, 3 * (x - start.x - 1)),
    normalAt: () => ({ x: -3 / Math.sqrt(10), y: 1 / Math.sqrt(10), z: 0 }),
  }
  input.yaw = -Math.PI / 4
  for (let i = 0; i < 180; i++) step(world, { a: input }, { ...env, terrain: cliff })
  expect(p.x).toBeLessThan(start.x + 1.05)
  expect(p.z).toBeLessThan(start.z - 6)
  input.yaw = Math.PI / 2
  for (let i = 0; i < 120; i++) step(world, { a: input }, { ...env, terrain: cliff })
  expect(p.x).toBeLessThan(start.x - 3)
})

test('feet stay on the sand while running down the beach', () => {
  const { s, tick } = setup(1)
  let airborne = 0
  for (let i = 0; i < 1200 && s.mode === 'walk'; i++) {
    tick()
    if (!s.grounded) airborne++
  }
  expect(s.mode).not.toBe('walk')
  expect(airborne).toBe(0)
})

test('looking at the reef from the surface does not start a dive', () => {
  const { s, input, tick } = offshore()
  input.forward = 1
  input.pitch = -0.5
  for (let i = 0; i < 600; i++) {
    tick()
    expect(s.mode).toBe('surface')
  }
})

test('a swimmer only drifts slowly backwards or sideways', () => {
  for (const [forward, strafe] of [[-1, 0], [0, 1]] as const) {
    const { s, input, tick } = offshore()
    Object.assign(input, { forward, strafe, fast: true })
    for (let i = 0; i < 600; i++) tick()
    const speed = Math.hypot(s.velocity.x, s.velocity.z)
    expect(speed).toBeGreaterThan(0.2)
    expect(speed).toBeLessThan(1)
  }
})

test.each([
  ['standing still', -419.218, -106.057, 0],
  ['holding the up key', -289.637, -326.839, 1],
])('waves leave someone %s in chest-deep water on their feet', (_, x, z, vertical) => {
  const { s, p, input, tick } = setup()
  Object.assign(p, { x, z, y: terrain.heightAt(x, z) })
  Object.assign(input, { forward: 0, fast: false, vertical })
  const modes = new Set<string>()
  for (let i = 0; i < 60 * 120; i++) {
    tick()
    modes.add(s.mode)
  }
  expect([...modes].filter((mode) => mode !== 'wade' && mode !== 'walk')).toEqual([])
})

test.each(['freestyle', 'breaststroke'] as const)('%s travels evenly and lies along the water', (stroke) => {
  const { world, s, p, input, tick, ground } = offshore()
  Object.assign(input, { stroke, forward: 1 })
  for (let i = 0; i < 600; i++) tick()
  for (let i = 0; i < 1800; i++) {
    tick()
    expect(Math.abs(sea.height(p.x, p.z, world.time, ground()) - p.y - 0.17)).toBeLessThan(0.15)
    expect(Math.abs(s.pitch)).toBeLessThan(0.2)
    expect(Math.hypot(s.velocity.x, s.velocity.z)).toBeLessThan(stroke === 'freestyle' ? 2.5 : 2.3)
  }
})

test('a swimmer placed beside an animal stays at its depth', () => {
  const { s, p, tick } = offshore()
  p.y = -3.4
  s.mode = 'underwater'
  for (let i = 0; i < 120; i++) tick()
  expect(p.y).toBeLessThan(-2.8)
  expect(s.mode).toBe('underwater')
})

test('places beyond the bay move to its edge, and others stay', () => {
  const far = within(info.bounds, 795, 321)
  expect(within(info.bounds, far.x, far.z)).toEqual(far)
  expect(Math.hypot(far.x - 795, far.z - 321)).toBeGreaterThan(50)
  expect(within(info.bounds, -200, -200)).toEqual({ x: -200, z: -200 })
})
