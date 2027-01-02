import { expect, test, vi } from 'vitest'
import { createSwimmer, createWorld, step } from '../../sim/step'
import type { Intent } from '../../sim/types'
import { DAYS } from '../../site/fixture'
import { traitsOf } from '../traits'
import { bay, day } from './fixture'
import { Herd } from './herd'

vi.setConfig({ testTimeout: 30000 })

test.each(DAYS)('animals live six minutes in the water of their own place: $label', (where) => {
  const { world, herd, live, env } = bay(where)
  const { terrain, sea } = env
  const breaths = new Map<string, Set<number>>()
  const roam = new Map<string, { x: number; z: number; far: number }>()
  const wrong = new Set<string>()
  live(360, () => {
    if (world.tick % 10) return
    for (const a of herd.animals) {
      const { x, y, z } = a.position
      if (a.breathed !== undefined) breaths.set(a.id, (breaths.get(a.id) ?? new Set()).add(a.breathed))
      const from = roam.get(a.id) ?? { x, z, far: 0 }
      roam.set(a.id, { ...from, far: Math.max(from.far, Math.hypot(x - from.x, z - from.z)) })
      const floor = terrain.heightAt(x, z)
      if (![x, y, z, a.yaw, a.pitch, a.roll, a.jaw, a.beat].every(Number.isFinite)) wrong.add(`${a.id} is lost`)
      if (a.jaw < 0 || a.jaw > 1) wrong.add(`${a.id} gapes by ${a.jaw}`)
      if (y < floor - 0.02) wrong.add(`${a.id} is in the ground`)
      if (a.stance || a.kind === 'whale' || a.kind === 'dolphin' || a.kind === 'penguin') continue
      if (y > sea.height(x, z, world.time, floor)) wrong.add(`${a.id} is out of the water`)
    }
  })
  expect([...wrong]).toEqual([])
  for (const a of herd.animals) {
    // These come and go between the water and the snow.
    if (a.kind === 'penguin' || a.kind === 'seal') continue
    if (a.stance) expect(roam.get(a.id)!.far).toBe(0)
    else if (a.kind !== 'stingray') expect(roam.get(a.id)!.far).toBeGreaterThan(3)
    const need = a.stance ? 0 : { turtle: 2, lion: 3, dolphin: 8, whale: 1 }[a.kind as string] ?? 0
    expect([a.id, (breaths.get(a.id)?.size ?? 0) >= need]).toEqual([a.id, true])
  }
})

test('the same seed lives the same life, and another seed a different one', () => {
  const life = (seed: number) => {
    const { herd, live, float } = bay(day('hanauma-bay'), seed)
    float(-150, -0.2, -150)
    live(90)
    return JSON.stringify(herd.animals)
  }
  const once = life(3)
  expect(life(3)).toBe(once)
  expect(life(4)).not.toBe(once)
})

test('no whale ever hangs still, and the calf keeps to its mother', () => {
  const { world, herd, live } = bay(day('waimea-bay'))
  const whales = herd.animals.filter((a) => a.kind === 'whale')
  expect(whales).toHaveLength(4)
  const mother = whales.find((a) => a.role === 'mother')!
  const calf = whales.find((a) => a.role === 'calf')!
  let from = whales.map((a) => ({ ...a.position, low: 1, high: -1 }))
  let slowest = Infinity
  let laziest = Infinity
  let near = Infinity
  let far = 0
  live(700, () => {
    whales.forEach((a, i) => {
      const swing = a.pose.effort * Math.sin(a.beat)
      from[i]!.low = Math.min(from[i]!.low, swing)
      from[i]!.high = Math.max(from[i]!.high, swing)
    })
    const gap = Math.hypot(mother.position.x - calf.position.x, mother.position.z - calf.position.z)
    near = Math.min(near, gap)
    far = Math.max(far, gap)
    if (world.tick % 600) return
    whales.forEach((a, i) => {
      slowest = Math.min(slowest, Math.hypot(a.position.x - from[i]!.x, a.position.z - from[i]!.z))
      laziest = Math.min(laziest, from[i]!.high - from[i]!.low)
    })
    from = whales.map((a) => ({ ...a.position, low: 1, high: -1 }))
  })
  expect(slowest).toBeGreaterThan(2)
  expect(laziest).toBeGreaterThan(0.2)
  expect(near).toBeGreaterThan(2.5)
  expect(far).toBeLessThan(25)
})

test.each(day('hanauma-bay').info.entries)('swimming straight out from $name passes a turtle within three minutes', (entry) => {
  const { site, env } = day('hanauma-bay')
  for (const seed of [1, 2, 3, 4, 5]) {
    const world = createWorld()
    const herd = new Herd({ ...site, ...env }, seed)
    herd.enter(world)
    const me = (world.swimmers.me = createSwimmer('me', entry, env))
    const input: Intent = { forward: 1, strafe: 0, vertical: 0, yaw: me.yaw, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
    let afloat = Infinity
    let met = false
    while (!met && world.time < Math.min(afloat, 180) + 180) {
      step(world, { me: input }, env)
      herd.tick(world, { demand: 3 })
      if (me.mode === 'surface') afloat = Math.min(afloat, world.time)
      const { x, y, z } = me.position
      met = herd.animals.some((a) => a.kind === 'turtle' && Math.hypot(a.position.x - x, a.position.y - y, a.position.z - z) < 9)
    }
    expect([seed, met]).toEqual([seed, true])
  }
})

test('nobody can stand or swim inside an animal', () => {
  const { herd, live, float, info, env } = bay(day('la-jolla'))
  const resting = herd.animals.find((a) => a.stance)!
  const { x, z } = resting.position
  const walker = float(x, env.terrain.heightAt(x, z), z)
  Object.assign(walker, { mode: 'ground', prone: 0, immersion: 0, grounded: true })
  const swimmer = herd.animals.find((a) => a.kind === 'lion' && !a.stance)!
  const diver = float(swimmer.position.x, swimmer.position.y, swimmer.position.z, 'b')
  live(2)
  expect(info.seaLions!.length).toBeGreaterThan(1)
  expect(Math.hypot(walker.position.x - x, walker.position.z - z)).toBeGreaterThan(0.5)
  expect(Math.hypot(diver.position.x - swimmer.position.x, diver.position.y - swimmer.position.y, diver.position.z - swimmer.position.z)).toBeGreaterThan(0.5)
})

test('every animal is as long as its kind is known to grow', () => {
  for (const where of DAYS) for (const { species, length, role, nest } of bay(where).herd.animals) {
    if (role === 'calf' || nest === 'chick') continue
    const [small, large] = traitsOf(species)!.length
    expect(length).toBeGreaterThanOrEqual(small * 0.9)
    expect(length).toBeLessThanOrEqual(large * 1.1)
  }
})
