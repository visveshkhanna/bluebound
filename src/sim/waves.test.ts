import { describe, expect, test } from 'vitest'
import { DAYS, envOf } from '../site/fixture'
import { buildSwell } from './waves'
import { createSwimmer, createWorld, step, within } from './step'
import { TICK, type Intent } from './types'

const { info, env, site } = DAYS[0]!
const { terrain, sea } = env
const ground = (x: number, z: number) => terrain.heightAt(x, z)

test('the same seabed and tide give identical waves after a change of swell', () => {
  const grid = { ...info.grid, width: 128, height: 128 }
  const bed = (x: number, z: number) => (x - grid.x) * 0.3 - (z - grid.z) * 0.5
  const build = (size: number) => buildSwell(grid, bed, info.sea, size, undefined, 0.6)
  const first = build(1)
  expect(build(1.4).waves).not.toEqual(first.waves)
  expect(build(1)).toEqual(first)
})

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
  const rough = envOf(site, info.sea, size).sea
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

describe.each(DAYS)('$label', ({ info, env: { terrain, sea } }) => {
  const around = info.far ?? info.grid
  const { west, east, north, south } = {
    west: around.x, east: around.x + around.width * around.cell, north: around.z, south: around.z + around.height * around.cell,
  }
  const water = function* (count: number) {
    for (let i = 0; i < count; i++) {
      // Half the places are in the fine part, where people swim.
      const g = i % 2 ? info.grid : { x: west, z: north, width: east - west, height: south - north, cell: 1 }
      const x = g.x + ((i * 0.7548776662) % 1) * g.width * g.cell
      const z = g.z + ((i * 0.5698402909) % 1) * g.height * g.cell
      if (terrain.heightAt(x, z) < 0) yield { x, z, t: (i * 0.37) % 300 }
    }
  }

  test('waves are finite and bounded everywhere', () => {
    for (const values of [sea.field.waves, sea.field.slopes, sea.field.breaking]) expect(values.every(Number.isFinite)).toBe(true)
    const out = { x: 0, z: 0 }
    let top = 0
    let fastest = 0
    for (const { x, z, t } of water(40_000)) {
      const bed = terrain.heightAt(x, z)
      top = Math.max(top, Math.abs(sea.height(x, z, t, bed)))
      sea.flow(x, 0, z, t, bed, out)
      fastest = Math.max(fastest, Math.hypot(out.x, out.z))
    }
    expect(top).toBeLessThan(6)
    expect(fastest).toBeLessThan(9)
  })

  test('the surface has no steps in space or time, also where the fine sea meets the wide', () => {
    let space = 0
    let time = 0
    const reachable = (x: number, z: number) => within(info.bounds, x, z).x === x && within(info.bounds, x, z).z === z
    const look = (x: number, z: number, t: number) => {
      const bed = terrain.heightAt(x, z)
      const y = sea.height(x, z, t, bed)
      for (const [dx, dz] of [[0.05, 0], [0, 0.05]] as const)
        space = Math.max(space, Math.abs(sea.height(x + dx, z + dz, t, terrain.heightAt(x + dx, z + dz)) - y))
      time = Math.max(time, Math.abs(sea.height(x, z, t + TICK, bed) - y))
    }
    for (const { x, z, t } of water(20_000)) if (terrain.heightAt(x, z) < -1 && reachable(x, z)) look(x, z, t)
    const g = info.grid
    for (let i = 0; i < 4000; i++) {
      const k = (i * 0.618) % 1
      const x = [g.x, g.x + (g.width - 1) * g.cell][i % 2]! - 0.025
      const z = [g.z, g.z + (g.height - 1) * g.cell][i % 2]! - 0.025
      const across = g.x + k * g.width * g.cell
      const down = g.z + k * g.height * g.cell
      for (const [u, v] of [[x, down], [across, z]] as const) if (terrain.heightAt(u, v) < -1) look(u, v, i * 0.37)
    }
    expect(space).toBeLessThan(0.1)
    expect(time).toBeLessThan(0.15)
  })
})

test.each(DAYS)('the sea meets the rock without a fringe of spikes ($label)', ({ info, env: { terrain, sea } }) => {
  const { grid } = info
  let steepest = 0
  for (let j = 1; j < grid.height - 1; j += 2)
    for (let i = 1; i < grid.width - 1; i += 2) {
      const x = grid.x + i * grid.cell, z = grid.z + j * grid.cell
      // Water on one side and a wall on the other.
      if (terrain.heightAt(x, z) > -0.3 || Math.max(terrain.heightAt(x + 2, z), terrain.heightAt(x, z + 2)) < 2) continue
      for (let d = 0; d < 2; d += 0.25) {
        const y = sea.height(x + d, z + d, 40, -1)
        steepest = Math.max(steepest, Math.abs(sea.height(x + d + 0.05, z + d, 40, -1) - y) / 0.05, Math.abs(sea.height(x + d, z + d + 0.05, 40, -1) - y) / 0.05)
      }
    }
  expect(steepest).toBeLessThan(1)
})
