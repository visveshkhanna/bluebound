import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { decodeHeights, HeightGrid, unpack, type SiteInfo } from './site'

const root = 'public/sites/hanauma-bay'
const info: SiteInfo = JSON.parse(readFileSync(`${root}/site.json`, 'utf8'))
const raw = gunzipSync(readFileSync(`${root}/height.dat`))
const terrain = new HeightGrid(
  info.grid,
  decodeHeights(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, info.grid),
)

test('the bay keeps its surveyed depths', () => {
  const survey = (x: number, s: number) => terrain.heightAt(x - 1100, s - 1500)
  expect(survey(1330, 1745)).toBeCloseTo(-23.5, 0)
  expect(survey(1500, 1950)).toBeCloseTo(-34.1, 0)
})

test('every entry starts on dry, walkable sand', () => {
  for (const entry of info.entries) {
    const y = terrain.heightAt(entry.x, entry.z)
    expect(y).toBeGreaterThan(0.5)
    expect(y).toBeLessThan(info.bounds.maxLandHeight)
  }
})

test('height data loads whether or not the host already unpacked it', async () => {
  const packed = new Uint8Array(readFileSync(`${root}/height.dat`)).buffer
  const once = await unpack(packed)
  expect(once.byteLength).toBe(info.grid.width * info.grid.height * 2)
  expect(await unpack(once)).toBe(once)
})

test('the structure the survey caught on the north beach is gone, and the cliff behind it is not', () => {
  for (let dx = -3; dx <= 3; dx += 0.5) expect(terrain.heightAt(-315.5 + dx, -361.5 + dx / 2)).toBeLessThan(2.4)
  expect(terrain.heightAt(-315.5, -367.5)).toBeGreaterThan(8)
})
