import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { createSwimmer, createWorld, step } from '../../sim/step'
import type { Intent } from '../../sim/types'
import { buildSwell, Sea } from '../../sim/waves'
import { decodeHeights, HeightGrid, type SiteInfo } from '../../site/site'
import { honu } from './honu'
import { glide } from './ray'

const root = 'public/sites/hanauma-bay'
const info: SiteInfo = JSON.parse(readFileSync(`${root}/site.json`, 'utf8'))
const raw = gunzipSync(readFileSync(`${root}/height.dat`))
const terrain = new HeightGrid(info.grid, decodeHeights(new Uint8Array(raw).buffer, info.grid))
const ground = (x: number, z: number) => terrain.heightAt(x, z)
const sea = new Sea(buildSwell(info.grid, ground, info.sea))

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
    if (!p.moving && Math.abs(p.y - floor - home.rest - home.length * 0.15) < 0.005) resting++
    const nose = p.y + home.length * (0.22 * Math.sin(p.pitch) + 0.25 * Math.sin(p.pitch + p.neck))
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

test.each(info.entries)('swimming straight from $name passes a honu within three minutes', (entry) => {
  const env = { terrain, sea, bounds: info.bounds }
  for (const fast of [false, true]) {
    const world = createWorld()
    const player = createSwimmer('me', entry, env)
    world.swimmers.me = player
    const me: Intent = {
      forward: 1,
      strafe: 0,
      vertical: 0,
      yaw: player.yaw,
      pitch: 0,
      fast,
      stroke: 'freestyle',
      activity: 'swim',
    }
    const meetings = new Set<number>()
    let afloat = Infinity
    while (world.time < Math.min(afloat, 180) + 180 && meetings.size < 60) {
      step(world, { me }, env)
      if (player.mode === 'surface') afloat = Math.min(afloat, world.time)
      if (world.tick % 30) continue
      const { x, y, z } = player.position
      for (let start = 0; start < 600; start += 10) {
        if (meetings.has(start)) continue
        if (
          info.honu!.some((home) => {
            const p = honu(home, 7, terrain, sea, world.time + start)
            return Math.hypot(x - p.x, z - p.z, y - p.y) < 8
          })
        )
          meetings.add(start)
      }
    }
    expect(meetings.size).toBe(60)
  }
})

test('successive visits vary in route, dive depth and rest duration', () => {
  const home = info.honu![0]!
  const stops = new Set<number>()
  const depths = new Set<number>()
  const routes = new Set<number>()
  let stop = 0,
    bottom = 0,
    far = 0
  for (let t = 0; t < 600; t++) {
    const p = honu(home, 7, terrain, sea, t)
    if (!p.moving) stop++
    else if (stop > 0) {
      stops.add(stop)
      depths.add(Math.round(bottom * 100))
      routes.add(Math.round(far * 10))
      bottom = far = stop = 0
    } else {
      if (Math.hypot(p.x - home.x, p.z - home.z) > home.radius) bottom = Math.min(bottom, p.y)
      far = Math.max(far, Math.hypot(p.x - home.x, p.z - home.z))
    }
  }
  expect(stops.size).toBeGreaterThan(2)
  expect(depths.size).toBeGreaterThan(2)
  expect(routes.size).toBeGreaterThan(2)
})

test('two turtles share a resting site without crossing each other', () => {
  let together = 0
  let closest = Infinity
  for (let i = 0; i < 6000; i++) {
    const poses = info.honu!.map((home) => honu(home, 7, terrain, sea, i / 10))
    let pair = false
    for (const [j, a] of poses.entries()) {
      for (const b of poses.slice(j + 1)) {
        const gap = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
        closest = Math.min(closest, gap)
        if (gap < 3 && !a.moving && !b.moving && a.neck > 0 && b.neck > 0) pair = true
      }
    }
    if (pair) together++
  }
  expect(closest).toBeGreaterThan(1.3)
  expect(together).toBeGreaterThan(50)
})
