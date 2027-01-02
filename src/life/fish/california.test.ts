import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { shapes, type Trace } from '../../view/life/fish/shape'
import { FLAP, ROW, Shoals, X, Y, Z } from './shoals'
import { KINDS, type FishInfo } from './species'

const residents = ['blacksmith', 'senorita', 'garibaldi', 'kelp-bass', 'opaleye', 'sheephead'] as const

test('every California fish has a usable shape and a picture in the separate pack', () => {
  const data = readFileSync('public/life/california.bin')
  const start = 4 + data.readUInt32LE()
  const { fish, pictures }: { fish: Trace[]; pictures: [number, number][] } = JSON.parse(data.toString('utf8', 4, start))
  expect(fish.map((f) => f.name)).toEqual(residents.flatMap((id) => Object.keys(KINDS[id].looks)))
  expect(pictures).toHaveLength(fish.length + 1)
  for (const [offset, length] of pictures) {
    expect(data.toString('ascii', start + offset + 8, start + offset + 12)).toBe('WEBP')
    expect(start + offset + length).toBeLessThanOrEqual(data.length)
  }
  expect(shapes(fish).image.data!.every(Number.isFinite)).toBe(true)
})

test('garibaldi and señorita settle onto the bed after dusk and resume swimming at dawn', () => {
  const info: FishInfo = {
    density: 0.06,
    species: residents.slice(1, 3).map((id) => ({ id, count: 1, length: 0.22, depth: [1, 12], ground: 'reef', group: [1, 1], range: 3 })),
    reefs: [{ x: 0, z: 0, across: 32, along: 32 }],
  }
  const shoals = new Shoals(7, info, { topAt: () => -5, reefAt: () => 0 }, { heightAt: () => -5 }, {
    level: 0, height: () => 0, flow: () => ({ x: 0, z: 0 }),
  })
  const here = [{ x: 0, z: 0 }]
  shoals.enter(0, here)
  expect(shoals.census().garibaldi).toBeGreaterThan(5)
  expect(shoals.census().senorita).toBeGreaterThan(5)
  shoals.night = 1
  for (let i = 1; i <= 720; i++) shoals.tick(i / 60, here)
  for (let i = 0; i < shoals.top; i++) {
    if (!shoals.alive[i]) continue
    expect(shoals.now[i * ROW + Y]).toBeLessThan(-4.89)
    expect(shoals.now[i * ROW + FLAP]).toBeLessThan(0.1)
  }
  shoals.night = 0
  for (let i = 721; i <= 1080; i++) shoals.tick(i / 60, here)
  expect(shoals.now[FLAP]).toBeGreaterThan(0.8)
})

test('garibaldi patrol a small territory and return to the same shelter', () => {
  const info: FishInfo = {
    density: 0.025,
    species: [{ id: 'garibaldi', count: 1, length: 0.25, depth: [1, 12], ground: 'reef', group: [1, 1], range: 3 }],
  }
  const shoals = new Shoals(7, info, { topAt: () => -5, reefAt: () => 1 }, { heightAt: () => -5 }, {
    level: 0, height: () => 0, flow: () => {},
  })
  const here = [{ x: 0, z: 0 }]
  shoals.enter(0, here)
  const start = shoals.now.slice()
  const away = new Set<number>(), returned = new Set<number>()
  let farthest = 0
  for (let t = 1; t <= 7200; t++) {
    shoals.tick(t / 60, here)
    if (t % 30) continue
    for (let i = 0; i < shoals.top; i++) {
      if (!shoals.alive[i]) continue
      const at = i * ROW
      const d = Math.hypot(shoals.now[at + X]! - start[at + X]!, shoals.now[at + Z]! - start[at + Z]!)
      farthest = Math.max(farthest, d)
      if (d > 1.7) away.add(i)
      if (away.has(i) && d < 1.2) returned.add(i)
    }
  }
  expect(farthest).toBeLessThan(5)
  expect(returned.size).toBeGreaterThan(shoals.top / 2)
})
