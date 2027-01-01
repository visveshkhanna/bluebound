import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { DAYS } from '../../site/fixture'
import { Ground } from '../../view/ground'
import { ReefBed } from '../../view/life/fish/bed'
import { noiseTexture } from '../../view/noise'
import { PITCH, PIVOT, ROW, Shoals, X, Y, YAW, Z } from './shoals'
import { KINDS, type FishInfo, type KindId } from './species'

const { terrain, sea } = DAYS[0]!.env
const fish: FishInfo = JSON.parse(readFileSync('public/sites/hanauma-bay/fish.json', 'utf8'))
const bed = new ReefBed(new Ground(terrain), noiseTexture())
const TICK = 1 / 60

const create = (seed = 3, share = 0.6) => {
  const shoals = new Shoals(seed, fish, bed, terrain, sea)
  shoals.setRoom(share, 20)
  return shoals
}

interface Seen {
  i: number
  kind: KindId
  length: number
  at: (slot: number) => number
  moved: (slot: number) => number
}

function live(at: { x: number; z: number }, seconds: number, look: (fish: Seen, time: number) => void, shoals = create()): Shoals {
  const me = { ...at }
  shoals.enter(0, [me])
  for (let tick = 1; tick <= seconds * 60; tick++) {
    const time = tick * TICK
    me.x = at.x + 6 * Math.sin(time * 0.05)
    shoals.remember()
    shoals.tick(time, [me])
    // Every fish is looked at every few ticks, in turn.
    for (let i = tick % 5; i < shoals.top; i += 5) {
      if (!shoals.alive[i]) continue
      const now = (slot: number) => shoals.now[i * ROW + slot]!
      look({ i, kind: fish.species[shoals.who[i]!]!.id, length: shoals.length[i]!, at: now, moved: (slot) => now(slot) - shoals.before[i * ROW + slot]! }, time)
    }
  }
  return shoals
}

describe.each([
  ['the flat off the north beach', { x: -270, z: -310 }],
  ['the crest and the slope beyond it', { x: -215, z: -225 }],
  ['deep reef', { x: -110, z: -165 }],
])('a minute of fish over %s', (_, place) => {
  let buried = 0
  let dry = 0
  let samples = 0
  let fastest = 0
  let spin = 0
  let jump = 0
  const shoals = live(place, 60, ({ kind, length, at, moved }, time) => {
    const reach = PIVOT * length * Math.cos(at(PITCH))
    const x = at(X) - Math.sin(at(YAW)) * reach
    const z = at(Z) - Math.cos(at(YAW)) * reach
    samples++
    if (at(Y) + PIVOT * length * Math.sin(at(PITCH)) < bed.topAt(x, z) - 0.01 || at(Y) < bed.topAt(at(X), at(Z)) + 0.01) buried++
    const level = sea.height(at(X), at(Z), time, terrain.heightAt(at(X), at(Z)))
    if (at(Y) + KINDS[kind].deep * length > level) dry++
    fastest = Math.max(fastest, Math.hypot(moved(X), moved(Z)) / TICK / (KINDS[kind].travel * 2.9 + 0.75))
    spin = Math.max(spin, Math.abs(moved(YAW)) / TICK)
    jump = Math.max(jump, Math.abs(moved(Y)) / TICK)
  })

  test('there are fish', () => expect(samples / 720).toBeGreaterThan(40))
  test('none go into the ground or out of the water', () => {
    expect(buried).toBe(0)
    expect(dry / samples).toBeLessThan(1e-4)
  })
  test('none streak, spin or jump', () => {
    expect(fastest).toBeLessThan(1)
    expect(spin).toBeLessThan(6)
    expect(jump).toBeLessThan(2)
  })
  test('all numbers stay numbers', () => expect(shoals.now.every(Number.isFinite)).toBe(true))
})

test('the same seed gives the same fish', () => {
  const at = { x: -270, z: -310 }
  const first = live(at, 20, () => {}).now
  expect(live(at, 20, () => {}).now).toEqual(first)
  expect(live(at, 20, () => {}, create(4)).now).not.toEqual(first)
})

test('kinds turn up in the proportions of the survey', () => {
  const found: Partial<Record<KindId, number>> = {}
  const shoals = create(1, 1)
  for (let n = 0; n < 60; n++) {
    const x = -300 + (n % 10) * 42
    const z = -300 + Math.floor(n / 10) * 42
    if (terrain.heightAt(x, z) > -0.5 || terrain.heightAt(x, z) < -2.5) continue
    shoals.enter(0, [{ x, z }])
    for (const [id, count] of Object.entries(shoals.census()) as [KindId, number][]) found[id] = (found[id] ?? 0) + count
  }
  const all = Object.values(found).reduce((a, b) => a + b, 0)
  const surveyed = fish.species.reduce((sum, s) => sum + s.count, 0)
  expect(all).toBeGreaterThan(1000)
  for (const { id, count } of fish.species) {
    const share = (found[id] ?? 0) / all
    expect(share, id).toBeGreaterThan((count / surveyed) * 0.3)
    expect(share, id).toBeLessThan((count / surveyed) * 3)
  }
  expect(found.convict).toBeGreaterThan(found.brown!)
  expect(found.brown).toBeGreaterThan(found.palenose!)
})

test('a lower share keeps fewer of the same fish', () => {
  const at = [{ x: -270, z: -310 }]
  const count = (share: number) => {
    const shoals = create(3, share)
    shoals.enter(0, at)
    return Object.values(shoals.census()).reduce((a, b) => a + b, 0)
  }
  expect(count(0.25) / count(1)).toBeGreaterThan(0.15)
  expect(count(0.25) / count(1)).toBeLessThan(0.35)
})

test('fish go round rocks that stand out of the water', () => {
  // A cone every 6 metres, 2 metres higher than the sea.
  const gap = (v: number) => v - 6 * Math.round(v / 6)
  const rocks = { topAt: (x: number, z: number) => Math.max(-2, 2 - 2 * Math.hypot(gap(x), gap(z))), reefAt: () => 0.6 }
  const calm = { height: () => 0, flow: (_x: number, _y: number, _z: number, _t: number, _g: number, out: { x: number; z: number }) => Object.assign(out, { x: 0, z: 0 }) }
  const shoals = new Shoals(5, fish, rocks, { heightAt: () => -2 }, calm)
  shoals.setRoom(0.6, 20)
  let highest = -Infinity
  let seen = 0
  live({ x: 0, z: 0 }, 30, ({ at }) => {
    seen++
    highest = Math.max(highest, at(Y))
  }, shoals)
  expect(seen).toBeGreaterThan(1000)
  expect(highest).toBeLessThan(0)
})

test('small fish clear a path for a hunter', () => {
  const at = { x: -215, z: -225 }
  const near = (shoals: Shoals, p: { x: number; y: number; z: number }, r: number) => {
    let n = 0
    for (let i = 0; i < shoals.top; i++) {
      const [x, y, z] = [X, Y, Z].map((slot) => shoals.now[i * ROW + slot]!)
      if (shoals.alive[i] && Math.hypot(x! - p.x, y! - p.y, z! - p.z) < r) n++
    }
    return n
  }
  const shoals = create()
  shoals.enter(0, [at])
  // Comes down in the thick of them.
  let thick = { x: 0, y: 0, z: 0 }
  let most = 0
  for (let i = 0; i < shoals.top; i++) {
    const p = { x: shoals.now[i * ROW + X]!, y: shoals.now[i * ROW + Y]!, z: shoals.now[i * ROW + Z]! }
    const n = near(shoals, p, 2.5)
    if (n > most) [most, thick] = [n, p]
  }
  shoals.threats = [{ ...thick, r: 5 }]
  for (let tick = 1; tick <= 360; tick++) shoals.tick(tick * TICK, [at])
  expect(most).toBeGreaterThan(8)
  expect(near(shoals, thick, 2.5)).toBeLessThan(most / 2)
})
