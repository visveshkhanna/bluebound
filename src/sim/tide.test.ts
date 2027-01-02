import { expect, test } from 'vitest'
import { Herd } from '../life/minds/herd'
import { createCast } from '../people/cast'
import { Crowd } from '../people/crowd'
import { DAYS } from '../site/fixture'
import { createBoat } from './boat'
import { beach, createCraft } from './craft'
import { inMonth } from './day'
import { launches } from './launch'
import { bare } from './pools'
import { createSwimmer, createWorld, step } from './step'
import { dampAt, flood, follow, highestOn, levelAt, lifted, tideOf, turnsAfter, type Tide } from './tide'
import type { Environment, Intent } from './types'
import { Sea } from './waves'

const PLACES = ['hanauma-bay', 'waimea-bay', 'la-jolla', 'trunk-bay']
const LOW = { date: 20839, hour: 15 }
const HIGH = { date: 20840, hour: 9 }
const STILL: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }

/** A place with its tide, for one test only. */
function at(id: string) {
  const day = DAYS.find((d) => d.info.id === id)!
  const sea = new Sea(day.env.sea.field)
  sea.rip = day.env.sea.rip
  sea.pools = day.site.sea.pools
  const env: Environment & { tide: Tide } = { ...day.env, sea, tide: tideOf(id)! }
  return { ...day, env }
}

/** Metres over mean sea level in January 2027, as predicted by NOAA, by day and hour in Greenwich. */
const PREDICTED: [string, [day: number, hour: number, level: number][]][] = [
  ['la-jolla', [[2, 0, -0.109], [4, 13, 0.73], [7, 2, -0.462], [9, 15, 0.561], [12, 4, -0.387], [14, 17, -0.131], [19, 19, -0.679], [27, 10, 0.47]]],
  ['hanauma-bay', [[2, 0, -0.123], [4, 13, 0.379], [7, 2, -0.092], [22, 8, -0.334]]],
  ['trunk-bay', [[2, 0, -0.15], [4, 13, 0.135], [9, 15, 0.193], [29, 23, -0.199]]],
]

test.each(PREDICTED)('the tide at %s is the one predicted for its gauge', (id, all) => {
  const tide = { ...tideOf(id)!, scale: 1, sooner: 0 }
  for (const [day, hour, level] of all) expect(Math.abs(levelAt(tide, { date: 20818 + day, hour: hour + tide.zone }) - level)).toBeLessThan(0.12)
})

test('the tide is small in Hawaii and the Virgin Islands and large in California', () => {
  const range = (id: string) => {
    const levels = turnsAfter(tideOf(id)!, { date: 20820, hour: 0 }, 24 * 30).map((t) => t.level)
    return Math.max(...levels) - Math.min(...levels)
  }
  expect(range('hanauma-bay')).toBeLessThan(1)
  expect(range('waimea-bay')).toBeLessThan(1)
  expect(range('trunk-bay')).toBeLessThan(0.7)
  expect(range('la-jolla')).toBeGreaterThan(2)
  expect(tideOf('a-lake')).toBeUndefined()
})

test('high and low waters take turns, and the next one is where the tide goes', () => {
  for (const id of PLACES) {
    const turns = turnsAfter(tideOf(id)!, { date: 20825, hour: 7 }, 72)
    expect(turns.length).toBeGreaterThan(5)
    turns.slice(1).forEach((t, i) => {
      expect(t.high).toBe(!turns[i]!.high)
      expect(t.level > turns[i]!.level).toBe(t.high)
    })
  }
})

test('the shore stays wet for a while after the water has left it', () => {
  const tide = tideOf('la-jolla')!
  expect(dampAt(tide, LOW)).toBeGreaterThan(levelAt(tide, LOW) + 0.2)
  expect(dampAt(tide, HIGH)).toBeCloseTo(levelAt(tide, HIGH), 1)
})

test('the sea goes to another hour without a jump, and gets there', () => {
  let level = -1.2
  for (let tick = 0; tick < 40 * 60; tick++) {
    const next = follow(level, 1.1, 1 / 60)
    expect(next - level).toBeLessThan(0.0021)
    level = next
  }
  expect(level).toBe(1.1)
})

test('a place without a tide keeps its water still', () => {
  const { env } = at('hanauma-bay')
  const world = createWorld()
  flood(world, { sea: env.sea })
  expect([env.sea.level, world.tide]).toEqual([0, undefined])
})

test.each(PLACES)('whoever floats at %s rises and falls with the tide, and whoever stands is never dropped', (id) => {
  const { env, info } = at(id)
  const entry = info.entries[0]!
  const world = createWorld()
  Object.assign(world.day, LOW)
  flood(world, env)
  const ashore = (world.swimmers.ashore = createSwimmer('ashore', entry, env))
  const afloat = (world.swimmers.afloat = createSwimmer('afloat', entry, env))
  // Straight out from the sand until the ebb leaves enough to swim in.
  const turn = Math.atan2(entry.facing[0] - entry.x, entry.facing[1] - entry.z)
  let far = 10
  while (env.terrain.heightAt(entry.x + Math.sin(turn) * far, entry.z + Math.cos(turn) * far) > -3.4) far++
  Object.assign(afloat.position, { x: entry.x + Math.sin(turn) * far, y: env.sea.level - 0.17, z: entry.z + Math.cos(turn) * far })
  Object.assign(afloat, { prone: 1, mode: 'surface', grounded: false })
  for (const [hour, seconds] of [[HIGH, 30], [LOW, 30]] as const) {
    Object.assign(world.day, hour)
    for (let tick = 0; tick < seconds * 60; tick++) {
      const before = [ashore.position.y, afloat.position.y]
      step(world, { ashore: STILL, afloat: STILL }, env)
      for (const [i, s] of [ashore, afloat].entries()) {
        const { x, y, z } = s.position
        const ground = env.terrain.heightAt(x, z)
        expect(Math.abs(y - before[i]!)).toBeLessThan(0.08)
        expect(y).toBeGreaterThan(ground - 0.05)
        // The head is never long below the water.
        if (tick % 60 === 59) expect(y + (1 - s.prone) * s.height * 0.9).toBeGreaterThan(env.sea.height(x, z, world.time, ground) - 0.75)
      }
    }
    expect(env.sea.level).toBeCloseTo(levelAt(env.tide, world.day), 2)
  }
}, 30_000)

test('boats stay afloat through the lowest and the highest tide', () => {
  for (const id of PLACES) {
    const { env, info } = at(id)
    const world = createWorld()
    Object.assign(world.day, HIGH)
    flood(world, env)
    world.boats = (info.moorings ?? []).map(createBoat)
    for (const day of [HIGH, LOW, HIGH]) {
      Object.assign(world.day, day)
      for (let tick = 0; tick < 1800; tick++) step(world, {}, env)
      for (const b of world.boats) {
        expect(b.y).toBeGreaterThan(env.terrain.heightAt(b.x, b.z) + 0.2)
        expect(Math.abs(b.y - env.sea.level)).toBeLessThan(0.8)
      }
    }
  }
}, 30_000)

test('what floats is lifted with the water, and what stands on the ground is not', () => {
  const lift = lifted({ heightAt: (x) => (x < 0 ? 2 : -3), roofAt: (x) => (x > 5 ? 0.6 : Infinity) }, -1, 1)
  const after = (x: number, y: number) => {
    const p = { x, y, z: 0 }
    lift(p)
    return p.y
  }
  expect(after(1, -1)).toBeCloseTo(1)
  expect(after(1, -2)).toBeCloseTo(-1)
  expect(after(1, -3)).toBe(-3)
  expect(after(-1, 2)).toBe(2)
  // Under the roof of a cave there is only so much room.
  expect(after(9, -1)).toBeCloseTo(0.25)
})

test('the ebb leaves pools on the rock at La Jolla, and the flood covers them', () => {
  const { env, site, info } = at('la-jolla')
  const { sea, tide, terrain } = env
  const pools = sea.pools!
  expect(pools.length).toBeGreaterThan(5)
  sea.level = levelAt(tide, LOW)
  for (const p of pools) {
    const ground = terrain.heightAt(p.x, p.z)
    expect(bare(p, sea.level)).toBe(true)
    expect(sea.height(p.x, p.z, 0, ground)).toBe(p.level)
    // Deep enough to look into, and shallow enough to stand in.
    expect(p.level - ground).toBeGreaterThan(0.25)
    expect(p.level - ground).toBeLessThan(0.9)
    // The rim holds the water.
    for (let a = 0; a < 6.3; a += 0.1) {
      const rim = Math.max(...Array.from({ length: 20 }, (_, i) => p.radius * 0.8 + i * 0.15).map((r) => terrain.heightAt(p.x + r * Math.cos(a), p.z + r * Math.sin(a))))
      expect(rim).toBeGreaterThan(p.level)
    }
  }
  sea.level = levelAt(tide, HIGH)
  for (const p of pools) expect(sea.height(p.x, p.z, 0, terrain.heightAt(p.x, p.z))).toBeGreaterThan(p.level)
  expect(info.regions.some((r) => pools.every((p) => Math.hypot(p.x - r.x, p.z - r.z) < r.radius))).toBe(true)
  expect(site.terrain.heightAt(pools[0]!.x, pools[0]!.z)).toBeLessThan(0)
})

test.each([LOW, HIGH])('people at the Cove keep their things dry and their heads up at any tide', (day) => {
  const { env, info } = at('la-jolla')
  const world = createWorld()
  Object.assign(world.day, day)
  flood(world, env)
  const crowd = new Crowd(7, env, info.entries[0]!, createCast(7), highestOn(env.tide, day.date))
  expect(crowd.people.length).toBeGreaterThan(5)
  for (const p of crowd.props) expect(env.terrain.heightAt(p.x, p.z)).toBeGreaterThan(highestOn(env.tide, day.date))
  for (let tick = 0; tick < 3600; tick++) {
    crowd.think(world)
    step(world, crowd.intents, env)
    crowd.settle()
    if (tick % 60 || tick < 300) continue
    for (const { body, away } of crowd.people) {
      if (away || body.mode === 'underwater') continue
      const { x, y, z } = body.position
      expect(y + (1 - body.prone) * body.height).toBeGreaterThan(env.sea.height(x, z, world.time, env.terrain.heightAt(x, z)) - 0.5)
    }
  }
}, 30_000)

test('sea lions rest on ledges that the highest tides leave dry', () => {
  const { env, site } = at('la-jolla')
  const herd = new Herd({ ...site, ...env }, 7)
  herd.enter(createWorld())
  const ashore = herd.animals.filter((a) => a.stance)
  expect(ashore.length).toBeGreaterThan(4)
  for (const a of ashore) expect(env.terrain.heightAt(a.position.x, a.position.z)).toBeGreaterThan(1.45)
})

test('choosing a month moves the tide to the same day of it', () => {
  const date = (text: string) => Date.parse(text) / 86_400_000
  expect(inMonth(date('2027-01-31'), 0)).toBe(date('2027-01-31'))
  expect(inMonth(date('2027-01-12'), 7)).toBe(date('2027-07-12'))
  expect(inMonth(date('2027-01-31'), 2)).toBe(date('2027-02-28'))
})

test('a kayak waits by the water at low tide, and is found there afloat once the tide is in', () => {
  const { info, env } = at('la-jolla')
  const world = createWorld()
  Object.assign(world.day, LOW)
  flood(world, env)
  const [spot] = launches(env, info.entries[0]!, 3)
  const above = env.terrain.heightAt(spot!.x, spot!.z) - env.sea.level
  expect(above).toBeGreaterThan(0.3)
  expect(above).toBeLessThan(1.7)
  const kayak = createCraft('kayak', spot!.x, spot!.z, spot!.yaw, 0)
  beach(kayak, env, spot!.x, spot!.z, spot!.yaw)
  world.crafts = [kayak]
  Object.assign(world.day, HIGH)
  for (let i = 0; i < 60 * 60; i++) step(world, {}, env)
  expect(env.sea.level).toBeGreaterThan(1)
  expect(Math.abs(kayak.y - env.sea.level)).toBeLessThan(0.6)
  expect(Math.hypot(kayak.x - spot!.x, kayak.z - spot!.z)).toBeLessThan(12)
})
