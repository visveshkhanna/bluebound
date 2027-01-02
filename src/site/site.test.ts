import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { DAYS, readSite } from './fixture'
import { placeIn } from './coast/scenes'
import { addressOf, pictureOf, PLACES } from './places'
import { buildSite, swellOf, unpack } from './site'

test('starting in a season gives the same sea as changing to it', () => {
  const { info } = DAYS[0]!
  const grid = { ...info.grid, width: 128, height: 128 }
  const plan = { ...info, grid, far: undefined, pools: undefined }
  const bed = new Float32Array(grid.width * grid.height).fill(-8)
  const { terrain, sea } = buildSite(plan, bed, undefined, undefined, undefined, undefined, undefined, 1.12)
  expect(sea.field).toEqual(swellOf(plan, terrain, plan.sea, 1.12))
})

test('the bay keeps its surveyed depths', () => {
  const { terrain } = readSite('hanauma-bay')
  const survey = (x: number, s: number) => terrain.heightAt(x - 1100, s - 1500)
  expect(survey(1330, 1745)).toBeCloseTo(-23.5, 0)
  expect(survey(1500, 1950)).toBeCloseTo(-34.1, 0)
})

test('the structure the survey caught on the north beach is gone, and the cliff behind it is not', () => {
  const { terrain } = readSite('hanauma-bay')
  for (let dx = -3; dx <= 3; dx += 0.5) expect(terrain.heightAt(-315.5 + dx, -361.5 + dx / 2)).toBeLessThan(2.4)
  expect(terrain.heightAt(-315.5, -367.5)).toBeGreaterThan(8)
})

test('height data loads whether or not the host already unpacked it', async () => {
  const { info } = readSite('hanauma-bay')
  const packed = new Uint8Array(readFileSync('public/sites/hanauma-bay/height.dat')).buffer
  const once = await unpack(packed)
  expect(once.byteLength).toBe(info.grid.width * info.grid.height * 2)
  expect(await unpack(once)).toBe(once)
})

describe.each(PLACES)('$name', (place) => {
  const { info, terrain } = readSite(place.id)
  const root = `public/sites/${place.id}`

  test('is described the same way before and after it is loaded, and has a picture', () => {
    expect([info.id, info.name, info.region]).toEqual([place.id, place.name, place.region])
    expect(existsSync('public' + pictureOf(place))).toBe(true)
    expect(existsSync(`${root}/fish.json`)).toBe(true)
  })

  test('has two or more entries, all on dry, walkable ground', () => {
    expect(info.entries.length).toBeGreaterThan(1)
    for (const entry of info.entries) {
      if (entry.aboard) continue
      const y = terrain.heightAt(entry.x, entry.z)
      expect(y).toBeGreaterThan(0.5)
      expect(y).toBeLessThan(info.bounds.maxLandHeight)
    }
  })

  test('has boats moored in water deep enough for them', () => {
    for (const { x, z } of info.moorings ?? []) expect(terrain.heightAt(x, z)).toBeLessThan(-0.5)
  })

  // A glacier has walls so steep that two centimetres across them are a hand's width of height.
  test('has no step where the fine ground meets the wide', () => {
    if (!terrain.far) return
    const { x, z, width, height, cell } = info.grid
    const east = x + (width - 1.001) * cell
    const south = z + (height - 1.001) * cell
    for (let i = 0; i < 2000; i++) {
      const u = x + ((i * 0.618) % 1) * (east - x)
      const v = z + ((i * 0.618) % 1) * (south - z)
      for (const [ax, az, dx, dz] of [[x, v, 1, 0], [east, v, 1, 0], [u, z, 0, 1], [u, south, 0, 1]] as const) {
        const inside = terrain.heightAt(ax - 0.01 * dx, az - 0.01 * dz)
        expect(Math.abs(terrain.heightAt(ax + 0.01 * dx, az + 0.01 * dz) - inside)).toBeLessThan(info.polar ? 0.3 : 0.12)
      }
    }
  })
})

test('an address names a place, and one that is not known falls back to the choice', () => {
  expect(placeIn('')).toEqual({})
  expect(placeIn('?site=')).toEqual({})
  expect(placeIn('?webgl&site=waimea-bay').place?.name).toBe('Waimea Bay')
  expect(placeIn('?site=Waimea-Bay').place?.id).toBe('waimea-bay')
  for (const odd of ['atlantis', '../../etc', '__proto__', '<b>'])
    expect(placeIn(`?site=${encodeURIComponent(odd)}`)).toEqual({ unknown: odd })
})

test('changing place keeps the rest of the address', () => {
  expect(new URLSearchParams(addressOf(PLACES[1], '?webgl&site=hanauma-bay')).get('site')).toBe(PLACES[1]!.id)
  expect(new URLSearchParams(addressOf(undefined, '?webgl&site=hanauma-bay')).has('webgl')).toBe(true)
  expect(addressOf(undefined, '?site=hanauma-bay')).not.toContain('site')
})

test('every place has a sea for each of its days', () => {
  expect(new Set(DAYS.map((d) => d.label)).size).toBe(DAYS.length)
  expect(DAYS.length).toBeGreaterThanOrEqual(PLACES.length)
})
