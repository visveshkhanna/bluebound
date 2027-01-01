import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { decodeHeights, HeightGrid, type SiteInfo } from './site'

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
