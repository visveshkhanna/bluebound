import { expect, test, vi } from 'vitest'
import { createCraft, CRAFTS } from '../sim/craft'
import { createSwimmer, createWorld } from '../sim/step'
import { fresh } from '../sim/vitals'
import { DAYS } from '../site/fixture'
import type { GoalsScreen } from '../ui/goals'
import { Events } from './events'
import type { Game } from './game'
import { createProfile } from './profile'
import { progress } from './progress'

type Source = ConstructorParameters<typeof GoalsScreen>[0]
vi.mock('../ui/goals', () => ({ GoalsScreen: class { constructor(readonly source: Source) {} } }))
vi.mock('../view/buoys', () => ({ Buoys: class { show() {} } }))
vi.mock('./store', () => ({ Store: class { load() {} save() {} } }))

async function play() {
  const { site, env } = DAYS.find(d => d.info.id === 'waimea-bay')!
  const swimmer = createSwimmer('me', site.info.entries[0]!, env)
  swimmer.vitals = fresh()
  const world = createWorld()
  world.crafts = CRAFTS.map(kind => createCraft(kind, 0, 0, 0))
  const events = new Events()
  const profile = createProfile()
  const say = vi.fn()
  const prompt = vi.fn()
  const controls: { yaw?: number } = {}
  let goals!: Source
  const feature = await progress({
    site, settings: {}, herd: { animals: [] }, environment: env, swimmer, world, events, profile, me: 'me', mode: 'play',
    stage: { add() {}, ground: { brokenAt: () => 0 }, weather: { choice: 'Clear' } }, notebook: { connect() {} },
    hud: { say, prompt, race() {} }, controls, choices: {}, play() {},
    open(screen: { source: Source }) { goals = screen.source },
    drop(x: number, z: number) { Object.assign(swimmer.position, { x, z }); swimmer.mode = 'surface' },
  } as unknown as Game)
  feature.action!('goals')
  return { goals, swimmer, feature, events, say, prompt, profile, controls }
}

test('starting a race cannot surface a diver or evade a blackout', async () => {
  const { goals, swimmer } = await play()
  expect(goals.held()).toBe('')
  swimmer.mode = 'underwater'
  expect(goals.held()).toContain('Surface')
  swimmer.mode = 'surface'
  swimmer.vitals!.out = { at: 1, by: 'breath' }
  expect(goals.held()).toContain('wait for rescue')
})

test('the prompt at the buoy follows starts and stops even without moving', async () => {
  const { goals, swimmer, feature, prompt, events } = await play()
  const race = vi.fn()
  events.on('race', race)
  const course = goals.courses[0]!
  Object.assign(swimmer.position, course.marks[0])
  swimmer.mode = 'surface'
  feature.tick!()
  expect(prompt).toHaveBeenLastCalledWith('M', expect.any(String))
  goals.start(course)
  expect(prompt).toHaveBeenLastCalledWith()
  goals.stop()
  expect(prompt).toHaveBeenLastCalledWith('M', expect.any(String))
  feature.arrive!()
  expect(goals.near()).toBe(false)
  expect(race).toHaveBeenCalledTimes(1)
})

test.each(CRAFTS)('a race in the %s begins seated at the start buoy, facing the first', async kind => {
  const { goals, swimmer, controls, feature } = await play()
  const course = goals.courses.find(c => c.craft === kind)!
  const start = course.marks[0]!
  goals.start(course)
  expect(goals.racing()).toBe(course)
  const input = { board: true, forward: 1 } as import('../sim/types').Intent
  expect(feature.intent!(input)).toMatchObject({ board: true, forward: 0 })
  expect(swimmer.crew).toMatchObject({ kind, phase: 'ride' })
  expect(Math.hypot(swimmer.position.x - start.x, swimmer.position.z - start.z)).toBeLessThan(4)
  const first = course.marks[1]!
  expect(controls.yaw).toBeCloseTo(Math.atan2(start.x - first.x, start.z - first.z))
  goals.stop()
})

test('travelling from Jump Rock cannot stand in for jumping into the bay', async () => {
  const { swimmer, feature, profile } = await play()
  swimmer.grounded = true
  Object.assign(swimmer.position, { x: 24, z: 556, y: 5 })
  feature.tick!()
  expect(profile.goals.leap?.progress).toBe(1 / 3)
  swimmer.grounded = false
  swimmer.mode = 'surface'
  Object.assign(swimmer.position, { x: 200, z: 200, y: -0.17 })
  feature.tick!()
  expect(profile.goals.leap?.progress).toBe(1 / 3)
})

test('trying to jump on land explains the edge once per press', async () => {
  const { swimmer, feature, say } = await play()
  swimmer.grounded = true
  swimmer.mode = 'walk'
  const rise = { vertical: 1 } as import('../sim/types').Intent
  feature.intent!(rise)
  feature.intent!(rise)
  expect(say).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Jump Rock'), 4)
})
