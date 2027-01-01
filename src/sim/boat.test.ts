import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { decodeHeights, HeightGrid, type SiteInfo } from '../site/site'

import { createBoat, point } from './boat'
import { createSwimmer, createWorld, step } from './step'
import type { Intent } from './types'
import { buildSwell, Sea } from './waves'

const root = 'public/sites/hanauma-bay'
const info: SiteInfo = JSON.parse(readFileSync(`${root}/site.json`, 'utf8'))
const raw = gunzipSync(readFileSync(`${root}/height.dat`))
const terrain = new HeightGrid(
  info.grid,
  decodeHeights(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, info.grid),
)
const sea = new Sea(buildSwell(info.grid, (x, z) => terrain.heightAt(x, z), info.sea))
const env = { terrain, sea, bounds: info.bounds }

function launch() {
  const world = createWorld()
  const b = createBoat(info.moorings![0]!)
  world.boats = [b]
  const s = createSwimmer('pilot', info.entries[0]!, env)
  world.swimmers.pilot = s
  const input: Intent = {
    board: true,
    forward: 0,
    strafe: 0,
    vertical: 0,
    yaw: b.yaw,
    pitch: 0,
    fast: false,
    stroke: 'freestyle',
    activity: 'swim',
  }
  const tick = (n = 1) => {
    while (n-- > 0) step(world, { pilot: input }, env)
  }
  Object.assign(s.position, point(b, 1.6, 1.35), { y: -0.45 })
  tick()
  input.board = false
  tick(180)
  expect(s.passage?.phase).toBe('helm')
  return { world, s, input, b, tick }
}

test('the initial heading clears the reef', () => {
  const { b, tick, input } = launch()
  input.forward = 1
  tick(3430)
  expect(terrain.heightAt(b.x, b.z)).toBeLessThan(-4)
})

test('the skiff stays inside the bay and afloat through repeated turns and reversals', () => {
  function voyage() {
    const { b, input, tick } = launch()
    b.x = -120
    b.z = -95
    let seed = 155
    const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 2 ** 32
    for (let i = 0; i < 420; i++) {
      input.forward = random() > 0.28 ? 1 : -1
      input.strafe = random() > 0.55 ? random() * 2 - 1 : 0
      for (let j = 0; j < 150; j++) {
        tick()
        let inside = false
        const polygon = info.bounds.water
        for (let k = 0; k < polygon.length; k++) {
          const [x, z] = polygon[k]!
          const [u, v] = polygon[(k + 1) % polygon.length]!
          if (z > b.z !== v > b.z && b.x < x + ((u - x) * (b.z - z)) / (v - z)) inside = !inside
        }
        if (!inside || terrain.heightAt(b.x, b.z) > -0.279) throw Error('Left navigable water')
      }
    }
    return b
  }
  expect(voyage()).toEqual(voyage())
})

for (const deep of [true, false])
  for (const dive of [true, false]) {
    test(`a ${dive ? 'dive' : 'jump'} in ${deep ? 'deep' : 'shallow'} water leaves the ladder available`, () => {
      const { b, s, input, tick } = launch()
      if (deep) Object.assign(b, { x: -120, z: -95 })
      tick(60)
      input.board = true
      input.dive = dive
      tick()
      input.board = false
      tick(60)
      expect(s.passage?.phase).toBe('flight')
      expect(s.passage?.dive).toBe(dive)
      tick(105)
      expect(b.splash?.power).toBeGreaterThan(1)
      expect(s.passage).toBeUndefined()
      expect(b.pilot).toBeUndefined()
      const ladder = point(b, 1.54, 1.35)
      input.forward = 1
      input.fast = true
      for (let i = 0; i < 600 && !s.ladder; i++) {
        input.yaw = Math.atan2(s.position.x - ladder.x, s.position.z - ladder.z)
        input.vertical = s.position.y < b.y - 0.55 ? 1 : 0
        tick()
      }
      expect(s.ladder).toBe(true)
      input.board = true
      tick(180)
      expect(s.passage?.phase).toBe('helm')
    })
  }

test('a bather ahead brings the boat to a stop, and reverse remains available', () => {
  const { b, world, input, tick } = launch()
  const other = createSwimmer('other', info.entries[0]!, env)
  world.swimmers.other = other
  const start = { ...b }
  const ahead = point(b, 0, -5)
  input.forward = 1
  for (let i = 0; i < 240; i++) {
    Object.assign(other.position, ahead, { y: -0.15 })
    tick()
    expect(Math.hypot(b.x - ahead.x, b.z - ahead.z)).toBeGreaterThan(3.5)
  }
  input.forward = -1
  tick(240)
  expect(b.z).toBeLessThan(start.z)
})
