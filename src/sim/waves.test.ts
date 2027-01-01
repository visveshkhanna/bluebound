import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { decodeHeights, HeightGrid, type SiteInfo } from '../site/site'
import { createSwimmer, createWorld, step } from './step'
import { TICK, type Intent } from './types'
import { buildSwell, Sea } from './waves'

const root = 'public/sites/hanauma-bay'
const info: SiteInfo = JSON.parse(readFileSync(`${root}/site.json`, 'utf8'))
const raw = gunzipSync(readFileSync(`${root}/height.dat`))
const terrain = new HeightGrid(
  info.grid,
  decodeHeights(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, info.grid),
)
const ground = (x: number, z: number) => terrain.heightAt(x, z)
const sea = new Sea(buildSwell(info.grid, ground))
const env = { terrain, sea, bounds: info.bounds }

function range(x: number, z: number, seconds = 80): { low: number; high: number } {
  let low = Infinity
  let high = -Infinity
  for (let t = 0; t < seconds; t += 0.1) {
    const y = sea.height(x, z, t, ground(x, z))
    low = Math.min(low, y)
    high = Math.max(high, y)
  }
  return { low, high }
}

test('swell is large outside, and small but plain to see over the inner flats', () => {
  const outside = range(300, 400)
  const inside = range(-280, -310)
  expect(outside.high - outside.low).toBeGreaterThan(0.8)
  expect(outside.high - outside.low).toBeLessThan(2)
  expect(inside.high - inside.low).toBeGreaterThan(0.15)
  expect(inside.high - inside.low).toBeLessThan(0.5)
})

test('waves run up the sand and drain back', () => {
  const entry = info.entries[0]!
  const [fx, fz] = entry.facing
  const far = Math.hypot(fx - entry.x, fz - entry.z)
  const reach = (t: number) => {
    for (let d = 0; d < far; d += 0.1) {
      const x = entry.x + ((fx - entry.x) * d) / far
      const z = entry.z + ((fz - entry.z) * d) / far
      if (sea.height(x, z, t, ground(x, z)) > ground(x, z)) return d
    }
    return far
  }
  const edge = Array.from({ length: 160 }, (_, i) => reach(i * 0.1))
  expect(Math.max(...edge) - Math.min(...edge)).toBeGreaterThan(0.8)
})

test('the surface has no steps in space or time', () => {
  for (let i = 0; i < 4000; i++) {
    const x = -450 + ((i * 137.5) % 900)
    const z = -400 + ((i * 71.3) % 850)
    if (ground(x, z) > 0) continue
    const t = (i * 0.37) % 300
    const y = sea.height(x, z, t, ground(x, z))
    expect(Math.abs(sea.height(x + 0.05, z, t, ground(x + 0.05, z)) - y)).toBeLessThan(0.05)
    expect(Math.abs(sea.height(x, z, t + TICK, ground(x, z)) - y)).toBeLessThan(0.05)
  }
})

test('swimmers ride the swell smoothly, over the breaking reef too', () => {
  for (const [x, z] of [[230, 170], [-60, -60], [-215, -250], [-185, -205]] as const) {
    for (const forward of [0, 1]) {
      const world = createWorld()
      const s = (world.swimmers.a = createSwimmer('a', info.entries[0]!, env))
      Object.assign(s.position, { x, y: sea.height(x, z, 0, ground(x, z)) - 0.17, z })
      Object.assign(s, { prone: 1, mode: 'surface', grounded: false })
      const input: Intent = { forward, strafe: 0, vertical: 0, yaw: -2.2, pitch: 0, fast: false, stroke: 'breaststroke', activity: 'swim' }
      for (let i = 0; i < 180; i++) step(world, { a: input }, env)
      let jolt = 0
      for (let i = 0; i < 1800; i++) {
        const before = s.velocity.y
        step(world, { a: input }, env)
        jolt = Math.max(jolt, Math.abs(s.velocity.y - before) / TICK)
        expect(s.mode).toBe('surface')
        const { x: px, z: pz } = s.position
        expect(Math.abs(sea.height(px, pz, world.time, ground(px, pz)) - s.position.y - 0.17)).toBeLessThan(0.2)
      }
      // Metres per second squared. A lift starting feels like 1, free fall is 9.8.
      expect(jolt).toBeLessThan(6)
    }
  }
})
