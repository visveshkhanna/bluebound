import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { createSwimmer, createWorld, step } from '../sim/step'
import { buildSwell, Sea } from '../sim/waves'
import type { Environment, Intent } from '../sim/types'
import { decodeHeights, HeightGrid, type SiteInfo } from '../site/site'
import { createCast } from './cast'
import { Crowd } from './crowd'

const root = 'public/sites/hanauma-bay'
const info: SiteInfo = JSON.parse(readFileSync(`${root}/site.json`, 'utf8'))
const raw = gunzipSync(readFileSync(`${root}/height.dat`))
const terrain = new HeightGrid(
  info.grid,
  decodeHeights(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, info.grid),
)
const env: Environment = {
  terrain,
  sea: new Sea(buildSwell(info.grid, (x, z) => terrain.heightAt(x, z), info.sea)),
  bounds: info.bounds,
}

const wander = (time: number): Intent => ({
  forward: time % 20 < 12 ? 1 : 0, strafe: 0, vertical: 0, yaw: time * 0.13, pitch: 0,
  fast: false, stroke: 'freestyle', activity: 'swim',
})

/** Runs a beach for some minutes of its own time, calling `look` twice a second. */
function live(seed: number, home: number, minutes: number, look: (crowd: Crowd, time: number) => void): Crowd {
  const entry = info.entries[home]!
  const world = createWorld()
  const crowd = new Crowd(seed, env, entry, createCast(seed))
  world.swimmers.me = createSwimmer('me', entry, env)
  for (let tick = 0; tick < minutes * 3600; tick++) {
    crowd.think(world)
    step(world, { ...crowd.intents, me: wander(world.time) }, env)
    crowd.settle()
    if (tick % 30 === 0) look(crowd, world.time)
  }
  return crowd
}

const places = (crowd: Crowd) => crowd.people.map((p) => [p.doing, p.act, p.body.position.x, p.body.position.z])

test('the same seed gives the same afternoon', () => {
  const first = places(live(5, 0, 1, () => {}))
  expect(places(live(5, 0, 1, () => {}))).toEqual(first)
  expect(places(live(6, 0, 1, () => {}))).not.toEqual(first)
})

describe.each([[11, 0], [12, 1]])('a few minutes on the beach, seed %i, entry %i', (seed, home) => {
  const doing = new Map<string, Set<string>>()
  let present = Infinity
  let closest = Infinity
  let afloat = 0
  let soaked = 0
  live(seed, home, 4, (crowd) => {
    const here = crowd.people.filter((p) => !p.away)
    present = Math.min(present, here.length)
    here.forEach((p, i) => {
      const at = p.body.position
      doing.set(p.id, (doing.get(p.id) ?? new Set()).add(p.doing))
      // Standing on the water instead of in it.
      if (p.body.prone < 0.1 && terrain.heightAt(at.x, at.z) < -0.1 && at.y > terrain.heightAt(at.x, at.z) + 0.6) afloat++
      if (p.member.dressed && terrain.heightAt(at.x, at.z) < -0.3) soaked++
      if (p.lifted || p.body.prone > 0.1) return
      for (const o of here.slice(i + 1)) {
        if (o.lifted || o.body.prone > 0.1) continue
        closest = Math.min(closest, Math.hypot(at.x - o.body.position.x, at.z - o.body.position.z))
      }
    })
  })

  test('25 or more people stay, and some find something else to do', () => {
    expect(present).toBeGreaterThanOrEqual(25)
    expect([...doing.values()].filter((d) => d.size > 1).length).toBeGreaterThan(5)
  })
  test('nobody walks through anybody else', () => expect(closest).toBeGreaterThan(0.3))
  test('nobody walks on the water', () => expect(afloat).toBe(0))
  test('nobody swims in everyday clothes', () => expect(soaked).toBe(0))
})

test('night visitors thin out, stay out of collisions and return the next day', () => {
  const world = createWorld()
  const crowd = new Crowd(7, env, info.entries[0]!, createCast(7))
  const at = (hour: number) => {
    world.day.hour = hour
    crowd.think(world)
    return Object.keys(world.swimmers).sort()
  }
  const morning = at(12)
  const night = at(22)
  expect(night.length).toBeLessThan(morning.length / 2)
  expect(night.length).toBeGreaterThan(0)
  expect(at(2)).toEqual(night)
  expect(at(12)).toEqual(morning)
})
