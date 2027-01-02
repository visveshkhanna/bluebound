import { beforeEach, expect, test, vi } from 'vitest'
import { atHelm, createBoat } from '../sim/boat'
import { createCraft, takeCraft } from '../sim/craft'
import { createSwimmer, createWorld, step } from '../sim/step'
import type { World } from '../sim/types'
import { fresh } from '../sim/vitals'
import { Caving } from '../sim/cavern'
import { sit } from '../sim/tube'
import { DAYS } from '../site/fixture'
import { where } from '../ui/whereabouts'
import { fairStart } from './body'
import { enoughToRise } from './dive'
import { adopt, bodiesOf, forgetMoment, keepMoment, lastMoment, putBack, readMoment, type Moment } from './moment'

vi.mock('../view/senses', () => ({ Senses: class {} }))

const { site, env } = DAYS.find((d) => d.info.id === 'hanauma-bay')!

function anew(): World {
  const world = createWorld()
  world.swimmers.me = createSwimmer('me', site.info.entries[0]!, env)
  world.swimmers.me.vitals = fresh()
  world.boats = (site.info.moorings ?? []).map(createBoat)
  world.crafts = [createCraft('kayak', 0, 0, 0), createCraft('paddleboard', 4, 0, 0), createCraft('sail', 8, 0, 0)]
  return world
}

const momentOf = (world: World): Moment => ({
  version: 1, at: 1, site: site.info.id, entry: site.info.entries[0]!.id, activity: 'freedive', sea: 0, sky: 0, month: 0,
  view: { yaw: 1, pitch: -0.4, person: 'first', torch: false, stroke: 'freestyle' }, ...bodiesOf(world, 'me'), parts: { dive: { tank: 0.4 } },
})
const onPaper = (m: Moment) => readMoment(JSON.parse(JSON.stringify(m)))

beforeEach(forgetMoment)

test('a dive goes on from the same depth with the same breath', () => {
  const world = anew()
  const s = world.swimmers.me!
  Object.assign(s, { mode: 'underwater', activity: 'freedive', prone: 1 })
  Object.assign(s.position, { x: -20, y: -6, z: 84 })
  Object.assign(s.vitals!, { air: 21, ears: 0.4, narcosis: 0.1 })
  world.time = 500
  s.vitals!.bled = 480
  world.boats![0]!.x += 30

  keepMoment(momentOf(world))
  const back = anew()
  putBack(back, 'me', lastMoment()!, env)
  const now = back.swimmers.me!
  expect(now).toMatchObject({ id: 'me', mode: 'underwater', position: { x: -20, y: -6, z: 84 }, vitals: { air: 21, ears: 0.4, narcosis: 0.1, bled: -20 } })
  expect(back.boats![0]!.x).toBeCloseTo(world.boats![0]!.x)
  step(back, { me: { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'freedive' } }, env)
  expect(now.mode).toBe('underwater')
})

test('somebody in a kayak is still in it, and a ride on a wave is left behind', () => {
  const world = anew()
  const s = world.swimmers.me!
  Object.assign(world.crafts![0]!, { x: -20, z: 84, ashore: false })
  takeCraft(world, s, 0, env, { seated: true })
  const back = anew()
  putBack(back, 'me', onPaper(momentOf(world))!, env)
  expect(back.swimmers.me!.crew).toMatchObject({ kind: 'kayak', craft: 0 })
  expect(back.crafts![0]!.rider).toBe('me')
  expect(where(momentOf(world), 0, 'metric')).toBe('in the kayak')

  s.ride = { phase: 'stand' } as typeof s.ride
  expect(momentOf(world).swimmer.ride).toBeUndefined()
})

test('a swimmer is not put at the helm where the place begins aboard', () => {
  const world = anew()
  Object.assign(world.swimmers.me!, { mode: 'underwater', prone: 1 })
  Object.assign(world.swimmers.me!.position, { x: -20, y: -6, z: 84 })
  const back = anew()
  atHelm(back.swimmers.me!, back, 0)
  putBack(back, 'me', onPaper(momentOf(world))!, env)
  expect(back.swimmers.me!.passage).toBeUndefined()
  expect(back.boats![0]!.pilot).toBeUndefined()
  expect(back.swimmers.me!.position).toMatchObject({ x: -20, y: -6, z: 84 })
})

test('a cave diver goes on inside the cave, and a floater in the tube', () => {
  const river = DAYS.find((d) => d.info.id === 'ginnie-springs')!
  const caves = river.site.terrain.deep!.caves!
  const from = () => {
    const world = createWorld()
    world.swimmers.me = createSwimmer('me', river.info.entries[0]!, river.env)
    world.swimmers.me.vitals = fresh()
    return world
  }
  const world = from()
  const s = world.swimmers.me!
  const { x, z, floor, roof } = caves.spot(0, caves.mouths[0]! + 12)
  Object.assign(s, { mode: 'underwater', activity: 'scuba', prone: 1 })
  Object.assign(s.position, { x, y: (floor + roof) / 2, z })
  s.vitals!.tank = 0.9
  const visit = new Caving(caves)
  expect(visit.step(s, true, 3, 0, 0)).toBe('in')
  s.vitals!.tank = 0.7

  const back = from()
  putBack(back, 'me', onPaper(momentOf(world))!, river.env)
  const now = back.swimmers.me!
  expect(now.position.y).toBeCloseTo((floor + roof) / 2)
  const again = new Caving(caves)
  again.resume(JSON.parse(JSON.stringify(visit.kept)), now.position)
  expect(again.turnAt).toBeCloseTo(0.6)
  expect(again.step(now, true, 3, 0, 0)).toBeUndefined()

  sit(s)
  s.tube!.metres = 240
  expect(where(momentOf(world), 0, 'metric')).toBe('in the tube')
  putBack(back, 'me', onPaper(momentOf(world))!, river.env)
  expect(back.swimmers.me!.tube?.metres).toBe(240)
})

test('under a roof the breath is made good where one is, and nobody is moved up into the rock', () => {
  const v = { ...fresh(), air: 3 }
  const s = { mode: 'underwater', activity: 'freedive', position: { x: 0, y: -28, z: 0 } } as Parameters<typeof fairStart>[0]
  expect(fairStart(s, v, 28, 0, undefined, true)).toMatch(/way out/)
  expect(s.position.y).toBe(-28)
  expect(v.air).toBe(v.airFull)
})

test('a damaged or foreign note is passed over', () => {
  const good = momentOf(anew())
  expect(onPaper(good)).toBeDefined()
  expect(readMoment(undefined)).toBeUndefined()
  expect(readMoment({ version: 1, swimmer: {}, parts: {} })).toBeUndefined()
  expect(readMoment({ ...good, version: 2 })).toBeUndefined()
  expect(onPaper({ ...good, swimmer: { ...good.swimmer, position: { x: NaN, y: 0, z: 0 } } })).toBeUndefined()
  expect(onPaper({ ...good, crafts: good.crafts.slice(1) })).toBeUndefined()
  expect(onPaper({ ...good, swimmer: { ...good.swimmer, passage: { boat: 9, elapsed: 0 } as never } })).toBeUndefined()
})

test('only what fits is taken over from what a part kept', () => {
  expect(adopt({ a: 1, b: 'x', c: true }, { a: 2, b: 5, d: 9, c: Infinity })).toEqual({ a: 2, b: 'x', c: true })
  expect(adopt({ a: 1 }, null)).toEqual({ a: 1 })
})

test('a last breath or a bite is not where anybody has to start', () => {
  const s = { mode: 'underwater', activity: 'freedive', position: { x: 0, y: -9, z: 0 }, passage: undefined } as never
  const v = Object.assign(fresh(), { air: 3 })
  expect(fairStart(s, v, 9, 0)).toMatch(/out of breath/)
  expect(v.air).toBeGreaterThan(20)
  expect(fairStart(s, v, 9, 0)).toBeUndefined()

  v.health = 0.2
  expect(fairStart(s, v, 9, 0, 'Tiger shark')).toMatch(/tiger shark has gone/)
  expect(v.health).toBeGreaterThanOrEqual(0.7)
  expect(enoughToRise(30, 180)).toBeGreaterThan(enoughToRise(10, 0))
  expect(enoughToRise(30, 180)).toBeLessThan(0.5)
})

test('a timed breath hold ends when carrying on at the surface', () => {
  const world = anew()
  const s = world.swimmers.me!
  s.mode = 'surface'
  s.vitals!.holding = true
  const back = anew()
  putBack(back, 'me', onPaper(momentOf(world))!, env)
  expect(back.swimmers.me!.vitals!.holding).toBeFalsy()
})

test('the clock keeps its pace when carrying on', () => {
  const world = anew()
  world.day.speed = 60
  const back = anew()
  putBack(back, 'me', onPaper(momentOf(world))!, env)
  expect(back.day.speed).toBe(60)
})

test('another tab cannot restore an erased swim, even after refreshing its profile', async () => {
  const { useGeneration } = await import('./moment')
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  })
  try {
    const m = momentOf(anew())
    keepMoment(m)
    useGeneration('new')
    forgetMoment()
    keepMoment({ ...m, at: 2 })
    useGeneration('')
    expect(lastMoment()).toBeUndefined()
    keepMoment(m, '')
    useGeneration('new')
    keepMoment(m, '')
    expect(lastMoment()?.at).toBe(2)
  } finally {
    vi.unstubAllGlobals()
    useGeneration('')
  }
})
