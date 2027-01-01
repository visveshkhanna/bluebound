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
const sea = new Sea(buildSwell(info.grid, ground, info.sea))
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

/** The roughest wading depth near the beaches, and how far someone standing there is moved in half a minute. */
function shoved(size: number, deep: number): number {
  const rough = new Sea(buildSwell(info.grid, ground, info.sea, size))
  let most = 0
  for (const entry of info.entries) {
    const [fx, fz] = entry.facing
    for (let k = -2; k <= 2; k += 2) {
      const a = Math.atan2(fz - entry.z, fx - entry.x) + k * 0.2
      let d = 0
      while (d < 120 && ground(entry.x + Math.cos(a) * d, entry.z + Math.sin(a) * d) > -deep) d += 0.5
      const world = createWorld()
      const s = (world.swimmers.a = createSwimmer('a', entry, env))
      const x = entry.x + Math.cos(a) * d
      const z = entry.z + Math.sin(a) * d
      Object.assign(s.position, { x, y: ground(x, z), z })
      for (let i = 0; i < 1800; i++) {
        step(world, {}, { ...env, sea: rough })
        most = Math.max(most, Math.hypot(s.position.x - x, s.position.z - z))
      }
    }
  }
  return most
}

test('waves push someone standing waist deep, less so when they are small, and not ankle deep', () => {
  const calm = shoved(1, 0.85)
  expect(calm).toBeGreaterThan(0.1)
  expect(shoved(0.3, 0.85)).toBeLessThan(calm / 2)
  expect(shoved(2, 0.85)).toBeGreaterThan(calm)
  expect(shoved(1, 0.1)).toBeLessThan(0.25)
}, 20_000)

test('a breaking wave rushes forward at the surface and passes over a diver', () => {
  const { breaking, width, cell, x: x0, z: z0 } = sea.field
  const out = { x: 0, z: 0 }
  let top = 0
  let deep = 0
  for (let a = 0; a < breaking.length; a++) {
    const x = x0 + (a % width) * cell
    const z = z0 + Math.floor(a / width) * cell
    if (breaking[a]! < 0.8 || ground(x, z) > -1.5) continue
    for (let t = 0; t < 40; t += 0.5) {
      sea.flow(x, 0, z, t, ground(x, z), out)
      top = Math.max(top, Math.hypot(out.x, out.z))
      sea.flow(x, -1.4, z, t, ground(x, z), out)
      deep = Math.max(deep, Math.hypot(out.x, out.z))
    }
  }
  expect(top).toBeGreaterThan(1.5)
  expect(top).toBeLessThan(5.5)
  expect(deep).toBeLessThan(top * 0.6)
})
