import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { shapes, type Trace } from '../../view/life/fish/shape'
import { ROW, Shoals, X, Y, Z } from './shoals'
import { KINDS, type FishInfo } from './species'

const info: FishInfo = JSON.parse(readFileSync('public/sites/neko-harbour/fish.json', 'utf8'))

test('every Antarctic fish has a usable shape and a picture in its pack', () => {
  const data = readFileSync('public/life/polar.bin')
  const { fish, pictures }: { fish: Trace[]; pictures: unknown[] } = JSON.parse(data.toString('utf8', 4, 4 + data.readUInt32LE()))
  expect(fish.map((f) => f.name).sort()).toEqual(info.species.flatMap((r) => Object.keys(KINDS[r.id].looks)).sort())
  expect(pictures).toHaveLength(fish.length + 1)
  expect(shapes(fish).image.data!.every(Number.isFinite)).toBe(true)
})

test('bald rockcod stay just under the ice, and emerald rockcod rest on the bottom', () => {
  // Ice covers the eastern half.
  const roof = (x: number) => (x > 0 ? -0.9 : Infinity)
  const shoals = new Shoals(5, { ...info, density: 0.3 }, { topAt: () => -9, reefAt: () => 0.3 }, { heightAt: () => -9 }, { level: 0, height: () => 0, flow: () => {} }, roof)
  const here = [{ x: 0, z: 0 }]
  shoals.enter(0, here)
  let still = 0, moving = 0, hanging = 0, open = 0
  for (let t = 1; t <= 3600; t++) {
    shoals.tick(t / 60, here)
    if (t < 600 || t % 60) continue
    for (let i = 0; i < shoals.top; i++) {
      if (!shoals.alive[i]) continue
      const id = info.species[shoals.who[i]!]!.id, o = i * ROW
      const y = shoals.now[o + Y]!
      if (id === 'baldRockcod') {
        if (shoals.now[o + X]! > 0) hanging++
        else open++
        expect(y).toBeGreaterThan(-2)
        if (shoals.now[o + X]! > 0.5) expect(y).toBeLessThan(-0.9)
      }
      if (id === 'emeraldRockcod') {
        if (y < -8.95) still++
        else moving++
        expect(y).toBeLessThan(-7.5)
      }
      expect(Number.isFinite(shoals.now[o + Z]!)).toBe(true)
    }
  }
  expect(hanging).toBeGreaterThan(10)
  expect(hanging).toBeGreaterThan(open * 4)
  expect(still).toBeGreaterThan(moving)
})
