import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { buildSwell, Sea } from '../../sim/waves'
import { decodeHeights, HeightGrid, type SiteInfo } from '../../site/site'
import { honu } from './honu'
import { glide } from './ray'

const root = 'public/sites/hanauma-bay'
const info: SiteInfo = JSON.parse(readFileSync(`${root}/site.json`, 'utf8'))
const raw = gunzipSync(readFileSync(`${root}/height.dat`))
const terrain = new HeightGrid(info.grid, decodeHeights(new Uint8Array(raw).buffer, info.grid))
const ground = (x: number, z: number) => terrain.heightAt(x, z)
const sea = new Sea(buildSwell(info.grid, ground))

test('the same instant gives the same pose after a skip or a replay', () => {
  const home = info.honu![0]!
  const at = (time: number, seed = 7) => honu(home, seed, terrain, sea, time)
  const pose = at(29)
  for (let i = 0; i < 1200; i++) at(i / 30)
  expect(at(29)).toEqual(pose)
  expect(at(29, 8)).not.toEqual(pose)
})

test.each(info.honu!)('honu at $x, $z rests on the bed and raises its nose to breathe', (home) => {
  let lowest = Infinity,
    shallowest = Infinity,
    breaths = 0,
    resting = 0,
    above = false
  for (let step = 0; step < 12000; step++) {
    const t = step / 10
    const p = honu(home, 7, terrain, sea, t)
    const floor = ground(p.x, p.z)
    const level = sea.height(p.x, p.z, t, floor)
    lowest = Math.min(lowest, (p.y - floor) / home.length)
    shallowest = Math.min(shallowest, (level - p.y) / home.length)
    if (!p.moving && p.y - floor < 0.2) resting++
    const nose = p.y + home.length * (0.22 * Math.sin(p.pitch) + 0.28 * Math.sin(p.pitch + p.neck))
    if (nose > level && !above) breaths++
    above = nose > level
  }
  expect(lowest).toBeGreaterThan(0.12)
  expect(shallowest).toBeGreaterThan(0.17)
  expect(resting).toBeGreaterThan(1000)
  expect(breaths).toBeGreaterThanOrEqual(8)
})

test('the eagle ray has room for a full downstroke around the circuit', () => {
  let clearance = Infinity
  for (let t = 0; t < 130; t += 0.1) {
    const p = glide(info.eagleRay!, t, 7)
    for (const span of [-1, 0, 1]) {
      clearance = Math.min(clearance, p.y - ground(p.x + span * Math.sin(p.yaw), p.z + span * Math.cos(p.yaw)))
    }
  }
  expect(clearance).toBeGreaterThan(1.25)
})
