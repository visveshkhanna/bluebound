import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { airAt, heavier, warmthAt, watersOf } from '../site/waters'
import { perch } from './birds'
import { Colony } from './crayfish'

const { info, env } = DAYS.find((d) => d.info.id === 'sand-harbor')!
const colony = () => new Colony(7, Array.from({ length: 12 }, (_, i) => ({ x: i * 3, z: 0, r: 1 })) as never, () => -4, () => true)
const far = { x: 15, y: 0, z: 60 }

test('crayfish come out by night, and dart away from someone who crowds them', () => {
  const day = colony(), night = colony()
  for (let i = 0; i < 1200; i++) {
    day.tick({ x: 15, z: 0 }, 0, [far])
    night.tick({ x: 15, z: 0 }, 1, [far])
  }
  const out = (c: Colony) => c.near.filter((n) => n.out > 0.9).length
  expect(out(night)).toBeGreaterThan(out(day))
  expect(out(night)).toBe(night.near.length)
  const one = night.near[0]!
  const at = { x: one.x + 0.5, y: -4, z: one.z }
  const before = Math.hypot(one.x - at.x, one.z - at.z)
  for (let i = 0; i < 120; i++) night.tick({ x: 15, z: 0 }, 1, [at])
  expect(Math.hypot(one.x - at.x, one.z - at.z)).toBeGreaterThan(before + 0.3)
})

test('the same seed gives the same crayfish', () => {
  const a = colony(), b = colony()
  for (let i = 0; i < 900; i++) for (const c of [a, b]) c.tick({ x: 15, z: 0 }, 1, [far])
  expect(a.near.map((c) => [c.x, c.z, c.yaw])).toEqual(b.near.map((c) => [c.x, c.z, c.yaw]))
})

test('the merganser and her young stay together on open water', () => {
  const brood = info.birds!.find((b) => b.kind === 'merganser')!
  const at = () => ({ x: 0, y: 0, z: 0, yaw: 0, bank: 0 })
  for (let time = 0; time < 400; time += 5) {
    const mother = perch(brood, 0, time, at())
    for (let n = 1; n < brood.count; n++) {
      const young = perch(brood, n, time, at())
      expect(Math.hypot(young.x - mother.x, young.z - mother.z)).toBeLessThan(n + 1)
      expect(env.terrain.heightAt(young.x, young.z)).toBeLessThan(-0.3)
    }
  }
})

test('the lake is fresh, thin of air and cold below', () => {
  const lake = watersOf(info)
  expect(heavier(lake)).toBeGreaterThan(0.1)
  expect(heavier(watersOf({}))).toBeCloseTo(0)
  expect(airAt(lake)).toBeLessThan(0.85)
  expect(warmthAt(lake, 1) - warmthAt(lake, 25)).toBeGreaterThan(6)
})
