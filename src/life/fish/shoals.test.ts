import { Chance } from '../../people/chance'
import { within } from '../../sim/step'
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { DAYS } from '../../site/fixture'
import { Ground } from '../../view/ground'
import { ReefBed } from '../../view/life/fish/bed'
import { noiseTexture } from '../../view/noise'
import { PITCH, PIVOT, ROW, Shoals, X, Y, YAW, Z, type Visitor } from './shoals'
import { KINDS, type FishInfo, type KindId, type Resident } from './species'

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

test('after a leap the water fills within a second to the same fish, a patch at a time', () => {
  const me = { x: -222, z: -238 }
  const whole = create(), slow = create()
  whole.enter(0, [me])
  const full = whole.census()
  slow.enter(0, [me], true)
  const count = () => Object.values(slow.census()).reduce((sum, n) => sum + n, 0)
  const all = Object.values(full).reduce((sum, n) => sum + n, 0)
  expect(count()).toBeLessThan(all / 2)
  for (let tick = 1; tick < 60; tick++) (slow.remember(), slow.tick(tick * TICK, [me]))
  expect(Math.abs(count() - all)).toBeLessThan(all * 0.05)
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

test('the fish to photograph at the reef crest is there even with less reef life', () => {
  const shoals = create(7, 0.25)
  shoals.setRoom(0.25, 15)
  shoals.enter(0, [{ x: -222, z: -238 }])
  expect([...shoals.around(-222, -1, -238, 6)].some(f => f.id === 'trigger')).toBe(true)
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
  const calm = { level: 0, height: () => 0, flow: (_x: number, _y: number, _z: number, _t: number, _g: number, out: { x: number; z: number }) => Object.assign(out, { x: 0, z: 0 }) }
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

const quiet: Omit<Visitor, 'x' | 'y' | 'z'> = { vx: 0, vy: 0, vz: 0, ux: 1, uy: 0, uz: 0, half: 0.75, stir: 0 }

/** One kind of fish on a flat reef five metres down, and how far each is from a visitor. */
function reef(id: KindId, { group = [1, 1], length = 0.2, station }: Partial<Pick<Resident, 'group' | 'length' | 'station'>> = {}) {
  const info: FishInfo = { density: station ? 0.001 : 0.15, species: [{ id, count: 1, length, depth: [1, 12], ground: 'any', group, range: 5, station }] }
  const shoals = new Shoals(7, info, { topAt: () => -5, reefAt: () => 0.6 }, { heightAt: () => -5 }, { level: 0, height: () => 0, flow: () => {} })
  const here = [{ x: 0, z: 0 }]
  shoals.enter(0, here)
  let ticks = 0
  const gaps = (p: Visitor) => Array.from({ length: shoals.top }, (_, i) => {
    const [x, y, z] = [X, Y, Z].map((slot) => shoals.now[i * ROW + slot]!) as [number, number, number]
    const along = Math.max(-p.half, Math.min(p.half, (x - p.x) * p.ux + (z - p.z) * p.uz))
    return Math.hypot(x - p.x - p.ux * along, y - p.y, z - p.z - p.uz * along) - 0.2
  })
  const live = (seconds: number, each?: () => void) => {
    for (const end = ticks + seconds * 60; ticks < end; ) {
      shoals.remember()
      shoals.tick(++ticks / 60, here)
      each?.()
    }
  }
  return { shoals, live, gaps }
}

test('a shoal parts before a sprinter and closes again behind', () => {
  const { shoals, live, gaps } = reef('blueTang', { group: [12, 12], station: [1, 1] })
  const p: Visitor = { ...quiet, x: shoals.now[X]! - 9, y: shoals.now[Y]! + 0.3, z: shoals.now[Z]!, vx: 2, stir: 1 }
  const middle = { ...p, x: shoals.now[X]!, half: 0 }
  live(1)
  const before = gaps(middle).filter((d) => d < 2.5).length
  shoals.people = [p]
  let touched = Infinity
  let fastest = 0
  live(4.5, () => {
    p.x += 2 / 60
    touched = Math.min(touched, ...gaps(p))
    for (let i = 0; i < shoals.top; i++) fastest = Math.max(fastest, 60 * Math.hypot(...[X, Z].map((s) => shoals.now[i * ROW + s]! - shoals.before[i * ROW + s]!)))
  })
  const during = gaps(p).filter((d) => d < 1).length
  live(5, () => void (p.x += 2 / 60))
  live(9)
  expect(before).toBeGreaterThan(5)
  expect(during).toBe(0)
  expect(touched).toBeGreaterThan(0.3)
  expect(fastest).toBeLessThan(2)
  expect(gaps(middle).filter((d) => d < 3.5).length).toBeGreaterThan(before * 0.5)
})

test('big wary fish flee from farther off than small ones, and nobody flees far from a quiet diver', () => {
  const flight = (id: KindId, length: number, stir: number) => {
    const { shoals, live, gaps } = reef(id, { length, station: [1, 1] })
    const p: Visitor = { ...quiet, x: shoals.now[X]! + 1, y: shoals.now[Y]! + 0.2, z: shoals.now[Z]! + 0.4, stir }
    shoals.people = [p]
    live(4)
    return gaps(p)[0]!
  }
  expect(flight('redlip', 0.41, 1)).toBeGreaterThan(flight('brown', 0.12, 1) + 0.8)
  expect(flight('redlip', 0.41, 1)).toBeGreaterThan(2)
  expect(flight('brown', 0.12, 1)).toBeGreaterThan(0.8)
  expect(flight('brown', 0.12, 0)).toBeLessThan(1)
})

test('startled small fish go down into the coral', () => {
  const { shoals, live } = reef('brown', { length: 0.12, group: [6, 6] })
  live(1)
  shoals.people = [{ ...quiet, x: shoals.now[X]!, y: -4.2, z: shoals.now[Z]!, stir: 1 }]
  live(1.6)
  expect(shoals.now[Y]).toBeLessThan(-5 + KINDS.brown.deep * shoals.length[0]! + 0.05)
})

test.each(['saddle', 'bluehead', 'sergeant'] as const)('%s come to look at somebody still, and not at somebody wild', (id) => {
  const near = (stir: number) => {
    const { shoals, live, gaps } = reef(id, { length: 0.14, group: [3, 5] })
    const p: Visitor = { ...quiet, x: 0, y: -4, z: 0, stir }
    shoals.people = [p]
    let sum = 0
    live(40, () => void (sum += gaps(p).filter((d) => d < 1.3).length))
    return sum / 2400
  }
  const calm = near(0)
  expect(calm).toBeGreaterThan(0.8)
  expect(near(1)).toBeLessThan(calm / 4)
})

test('a garibaldi faces a diver at its nest and lunges without touching, and stays home otherwise', () => {
  const { shoals, live, gaps } = reef('garibaldi', { station: [1, 1], length: 0.25 })
  const p: Visitor = { ...quiet, x: 1, y: -4.3, z: 2.2 }
  shoals.people = [p]
  live(4)
  let facing = 0
  let nearest = Infinity
  let rounds = 0
  let close = false
  live(30, () => {
    const at = (slot: number) => shoals.now[slot]!
    const along = Math.max(-p.half, Math.min(p.half, at(X) - p.x))
    if (Math.cos(at(YAW) - Math.atan2(at(X) - p.x - along, at(Z) - p.z)) > 0.7) facing++
    const gap = gaps(p)[0]!
    nearest = Math.min(nearest, gap)
    if (gap < 0.5 && !close) rounds++
    close = gap < (close ? 0.8 : 0.5)
  })
  expect(facing / 1800).toBeGreaterThan(0.6)
  expect(rounds).toBeGreaterThan(3)
  expect(nearest).toBeGreaterThan(0)
  p.z = 9
  live(10)
  expect(gaps(p)[0]).toBeGreaterThan(4)
})

test('a barracuda hangs off a diver and follows at a distance', () => {
  const { shoals, live, gaps } = reef('barracuda', { station: [1, 1], length: 1.1 })
  const p: Visitor = { ...quiet, x: 1, y: -3, z: 5 }
  shoals.people = [p]
  live(25)
  const from = shoals.now[Z]!
  expect(gaps(p)[0]).toBeGreaterThan(2)
  expect(gaps(p)[0]).toBeLessThan(5)
  live(12, () => void (p.z += 0.5 / 60))
  live(6)
  expect(shoals.now[Z]! - from).toBeGreaterThan(2)
  expect(gaps(p)[0]).toBeGreaterThan(1.8)
})

test.each(DAYS.filter(d => d === DAYS.find(w => w.site === d.site)))('notebook grounds have every resident even at low detail in $label', ({ info, env }) => {
  const homes: FishInfo = JSON.parse(readFileSync('public/sites/' + info.id + '/fish.json', 'utf8'))
  const floor = new ReefBed(new Ground(env.terrain), noiseTexture())
  const shoals = new Shoals(7, homes, floor, env.terrain, env.sea, (x, z) => env.ice?.underAt(x, z) ?? Infinity)
  shoals.setRoom(0.25, 15)
  for (const { id } of homes.species) {
    const beach = info.entries[0]!
    shoals.enter(0, [beach])
    const at = shoals.follow(id, beach, info.regions, (x, z) => within(info.bounds, x, z).x === x)
    expect(at, id).toBeDefined()
    shoals.enter(0, [at!])
    expect(shoals.nearest(id, at!), id).toBeDefined()
  }
})

test('a travelling shoal enters beyond sight and swims across open water well above the bottom', () => {
  const shoals = create()
  const p = { x: 40, y: -2, z: 60 }
  const chance = new Chance(23)
  shoals.enter(0, [p])
  const before = new Set(Array.from(shoals.alive, (v, i) => v ? i : -1))
  expect(shoals.stream('trevally', p, -Math.PI / 2, 2, chance)).toBe(true)
  expect(shoals.stream('trevally', p, -Math.PI / 2, 2, chance)).toBe(false)
  const group = Array.from(shoals.alive, (v, i) => v && !before.has(i) ? i : -1).filter(i => i >= 0)
  expect(group.length).toBeGreaterThan(3)
  const gap = () => Math.min(...group.map(i => Math.hypot(shoals.now[i * ROW + X]! - p.x, shoals.now[i * ROW + Y]! - p.y, shoals.now[i * ROW + Z]! - p.z)))
  expect(gap()).toBeGreaterThan(20)
  let closest = Infinity
  for (let i = 1; i <= 14 * 60; i++) {
    p.x += 2 / 60
    shoals.tick(i / 60, [p])
    closest = Math.min(closest, gap())
  }
  expect(closest).toBeLessThan(6)
})

test('each fish has a renderable appearance when the species has two colour phases', () => {
  const { shoals } = reef('palenose', { group: [24, 24], station: [1, 1] })
  expect(new Set(shoals.look.slice(0, shoals.top))).toEqual(new Set([0, 1]))
})

test('a shoal starts the same way after a visitor has left and the place is reloaded', () => {
  const make = () => reef('blueTang', { group: [12, 12], station: [1, 1] }).shoals
  const a = make(), b = make()
  const here = [{ x: 0, z: 0 }]
  a.people = [{ ...quiet, x: a.now[X]!, y: a.now[Y]!, z: a.now[Z]!, stir: 1 }]
  for (let i = 1; i <= 60; i++) a.tick(i * TICK, here)
  a.people = []
  a.enter(0, here)
  for (const shoals of [a, b]) shoals.tick(TICK, here)
  expect(a.now.slice(0, ROW * a.top)).toEqual(b.now.slice(0, ROW * b.top))
})
