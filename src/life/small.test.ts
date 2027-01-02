import { expect, test } from 'vitest'
import { Crabs } from './crabs'
import { Drifters } from './drifters'
import { Rafts } from './rafts'

const floor = (x: number) => -6 - x * 0.01
const level = () => 0
const people = [{ x: 0, y: -1, z: 0 }]

test('jellyfish stay in the water, keep near home, and live the same life twice', () => {
  const live = () => {
    const d = new Drifters(5, [{ kind: 'moon', x: 10, z: 5, radius: 20, depth: 3, count: 20 }, { kind: 'mane', x: -10, z: 5, radius: 30, depth: 2, count: 3 }], floor, level)
    for (let t = 0; t < 60 * 240; t++) d.tick(t / 60, people)
    return d
  }
  const d = live()
  for (const j of d.all) {
    expect(j.y).toBeLessThan(0)
    expect(j.y).toBeGreaterThan(floor(j.x))
    expect(Math.hypot(j.x - j.home.x, j.z - j.home.z)).toBeLessThan(j.home.radius + 15)
  }
  expect(live().all.map((j) => [j.x, j.y, j.z])).toEqual(d.all.map((j) => [j.x, j.y, j.z]))
  const mane = d.all.find((j) => j.kind === 'mane')!
  expect(d.stinging({ x: mane.x, y: mane.y - mane.r * 2, z: mane.z })).toBe(mane)
  expect(d.stinging({ x: mane.x + 3, y: mane.y, z: mane.z })).toBeUndefined()
})

test('crabs walk, and get away from whoever comes close', () => {
  const crabs = new Crabs(3, [0.05, 0.08], [0.3, 9], () => -3)
  const watcher = { x: 0, y: -2.8, z: 0 }
  crabs.tick(watcher, [])
  const from = crabs.near.map((c) => [c.x, c.z] as const)
  for (let t = 0; t < 60 * 60; t++) crabs.tick(watcher, [])
  expect(crabs.near.some((c, n) => Math.hypot(c.x - from[n]![0], c.z - from[n]![1]) > 0.3)).toBe(true)
  const c = crabs.near.find((c) => c.dug < 0.5)!
  const near = { x: c.x + 0.3, y: -2.9, z: c.z }
  for (let t = 0; t < 60 * 4; t++) crabs.tick(watcher, [near])
  expect(Math.hypot(c.x - near.x, c.z - near.z) > 0.6 || c.dug > 0.5).toBe(true)
})

test('birds afloat keep together and let nobody reach them on the surface', () => {
  const rafts = new Rafts(3, [{ kind: 'puffin', x: 40, z: 0, radius: 15, count: 12 }], floor, level)
  const s = { x: 0, y: 0, z: 0 }
  let least = Infinity, dived = false
  for (let t = 0; t < 60 * 120; t++) {
    const b = rafts.all[0]!
    const d = Math.hypot(b.x - s.x, b.z - s.z) || 1
    if (t > 60 * 20) {
      s.x += ((b.x - s.x) / d) * (1 / 60)
      s.z += ((b.z - s.z) / d) * (1 / 60)
    }
    rafts.tick([s])
    for (const q of rafts.all) {
      if (q.doing === 'dive' || q.doing === 'rise') dived = true
      else least = Math.min(least, Math.hypot(q.x - s.x, q.z - s.z))
      expect(q.y).toBeGreaterThan(floor(q.x) - 0.01)
    }
  }
  expect(dived).toBe(true)
  expect(least).toBeGreaterThan(1)
  for (const q of rafts.all) for (const p of rafts.all) expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThan(60)
})
