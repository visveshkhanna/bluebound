import { expect, test } from 'vitest'
import { createSwimmer, createWorld } from '../../sim/step'
import { DAYS } from '../../site/fixture'
import { bark, clearSeaLions, leopardShark, seaLion, type SeaLion } from './cove'

const terrain = { heightAt: (x: number, z: number) => -3 + x * 0.018 + z * 0.01 }
const water = { terrain, sea: { height: () => 0 } }
const swimming: SeaLion = { x: 0, z: 0, heading: 1, length: 1.85, radius: 11, offset: 3, pose: 'swim' }
const sitting: SeaLion = { ...swimming, pose: 'sit', offset: 0 }

test('a sea lion strokes, coasts, rolls and breathes without jumping at the loop', () => {
  const at = (t: number) => seaLion(swimming, water, t)
  const poses = Array.from({ length: 1600 }, (_, i) => at(i / 20))
  expect(at(7)).toEqual(poses[140])
  let breath = 0, glide = 0, stroke = 0, inverted = 0, speed = 0, spin = 0
  let last = poses[0]!
  for (const p of poses) {
    if (p.pose !== 'swim') throw new Error('Expected a swimming animal')
    if (p.y + p.length * 0.4 * Math.sin(p.pitch + 0.17 * p.breath) > 0) breath++
    if (p.effort < 0.02) glide++
    if (p.effort > 0.99) stroke++
    if (Math.cos(p.bank) < -0.85) inverted++
    speed = Math.max(speed, 20 * Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z))
    spin = Math.max(spin, 20 * Math.abs(Math.sin(p.bank - last.bank)))
    last = p
  }
  expect(Math.min(breath, glide, stroke, inverted)).toBeGreaterThan(10)
  expect(speed).toBeLessThan(3.4)
  expect(spin).toBeLessThan(4)
})

test('the jaw opens for each bark and the resting animal stays on its ledge', () => {
  for (const t of [0.1, 0.91, 1.72]) {
    expect(bark(sitting, t)).toBeCloseTo(0.1)
    expect(seaLion(sitting, water, t)).toMatchObject({ x: 0, z: 0, y: -3, jaw: 1 })
  }
  expect(seaLion(sitting, water, 13)).toMatchObject({ jaw: 0, stretch: 1 })
  expect(bark({ ...sitting, pose: 'lie' }, 0.1)).toBe(Infinity)
})

test('a walker and a submerged swimmer stay clear without changing the animals’ routes', () => {
  const { env, info } = DAYS[0]!
  const world = createWorld()
  const walker = createSwimmer('a', info.entries[0]!, env)
  const swimmer = createSwimmer('b', info.entries[0]!, env)
  Object.assign(swimmer, { mode: 'underwater', prone: 1, grounded: false })
  world.swimmers = { a: walker, b: swimmer }
  const p = seaLion(swimming, water, 0)
  walker.position = { x: 0, z: 0, y: -3 }
  swimmer.position = { x: p.x, y: p.y, z: p.z }
  clearSeaLions([sitting, swimming], water, world)
  expect(Math.hypot(walker.position.x, walker.position.z)).toBeGreaterThan(1.2)
  expect(Math.hypot(swimmer.position.x - p.x, swimmer.position.z - p.z)).toBeGreaterThan(2)
  expect(seaLion(swimming, water, 0)).toEqual(p)
})

test('sharks turn at different times and stay over the sand without crossing', () => {
  const home = { x: 0, z: 0, heading: -0.43, radius: 14, count: 10 }
  let low = Infinity, high = 0, gap = Infinity, small = Infinity, big = 0
  for (let t = 0; t < 360; t += 0.5) {
    const group = Array.from({ length: home.count }, (_, i) => leopardShark(home, i, terrain, t))
    for (const a of group) {
      const clearance = a.y - terrain.heightAt(a.x, a.z)
      small = Math.min(small, a.length)
      big = Math.max(big, a.length)
      low = Math.min(low, clearance)
      high = Math.max(high, clearance)
      for (const b of group) if (b !== a) gap = Math.min(gap, Math.hypot(a.x - b.x, a.z - b.z))
    }
  }
  expect(low).toBeGreaterThan(0.28)
  expect(high).toBeLessThan(0.76)
  expect(small).toBeGreaterThanOrEqual(1.2)
  expect(big).toBeLessThanOrEqual(1.5)
  expect(gap).toBeGreaterThan(1.5)
})
