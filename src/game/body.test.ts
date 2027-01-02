import { trial } from './trial'
import { expect, test, vi } from 'vitest'
import { createSwimmer } from '../sim/step'
import { fresh } from '../sim/vitals'
import { DAYS } from '../site/fixture'
import { ashore, body } from './body'
import { Events } from './events'
import type { Game } from './game'
import { createProfile } from './profile'

vi.mock('../view/senses', () => ({ Senses: class {} }))

test('using a tank partway through a freedive makes it a scuba dive even if removed before surfacing', () => {
  const { site, env } = DAYS[0]!
  const swimmer = createSwimmer('me', site.info.entries[0]!, env)
  swimmer.vitals = fresh()
  swimmer.mode = 'underwater'
  swimmer.activity = 'freedive'
  Object.assign(swimmer.position, { x: 40, y: -5, z: 40 })
  const events = new Events()
  const surfaced = vi.fn()
  events.on('surfaced', surfaced)
  const world = { time: 0 }
  const feature = body({
    swimmer, site, environment: env, events, world, mode: 'play', profile: createProfile(),
    stage: { ground: { brokenAt: () => 0 } }, settings: { demand: 3 }, herd: {},
  } as unknown as Game)
  feature.tick!()
  swimmer.activity = 'scuba'
  swimmer.vitals.tank = 1
  world.time = 1
  feature.tick!()
  swimmer.activity = 'freedive'
  swimmer.vitals.tank = undefined
  world.time = 16
  feature.tick!()
  swimmer.mode = 'surface'
  world.time = 17
  feature.tick!()
  expect(surfaced).toHaveBeenCalledWith(expect.objectContaining({ seconds: 17, activity: 'scuba' }))
})

test('someone who blacks out wakes where the lifeguard is, unless another beach is far nearer', () => {
  const bay = DAYS.find((d) => d.info.id === 'hanauma-bay')!.info.entries
  expect(ashore(bay, { x: 300, z: 200 }, 'north-beach').id).toBe('north-beach')
  expect(ashore(bay, { x: 300, z: 200 }).id).toBe('west-beach')
  const cove = DAYS.find((d) => d.info.id === 'la-jolla')!.info.entries
  expect(ashore(cove, { x: 560, z: -290 }, 'cove').id).toBe('shores')
})

function immersed() {
  const { site, env } = DAYS[0]!
  const swimmer = createSwimmer('me', site.info.entries[0]!, env)
  swimmer.vitals = fresh()
  swimmer.mode = 'underwater'
  swimmer.activity = 'freedive'
  Object.assign(swimmer.position, { x: 40, y: -5, z: 40 })
  const game = {
    swimmer, site, environment: env, events: new Events(), world: { time: 0 }, mode: 'play', profile: createProfile(),
    me: 'me', flying: false, controls: {}, hud: { say() {} }, drop() { swimmer.mode = 'walk' },
    stage: { ground: { brokenAt: () => 0 } }, settings: { demand: 3 }, herd: {},
  }
  const feature = body(game as unknown as Game)
  return { game, swimmer, tick: feature.tick! }
}

test('time in the drone cannot finish a breath hold or earn depth practice', () => {
  const { game, swimmer, tick } = immersed()
  const surfaced = vi.fn()
  game.events.on('surfaced', surfaced)
  tick()
  game.flying = true
  game.world.time = 18
  tick()
  game.flying = false
  swimmer.mode = 'surface'
  tick()
  expect(surfaced).not.toHaveBeenCalled()
  expect(game.profile.skills.depth).toBe(0)
})

test('a blackout has one rescue and no completed dive', () => {
  const { game, swimmer, tick } = immersed()
  const blackout = vi.fn(), rescued = vi.fn(), surfaced = vi.fn()
  game.events.on('blackout', blackout)
  game.events.on('rescued', rescued)
  game.events.on('surfaced', surfaced)
  tick()
  swimmer.vitals!.air = 0
  tick()
  game.world.time = 1
  tick()
  game.world.time = 2
  tick()
  tick()
  expect(blackout).toHaveBeenCalledTimes(1)
  expect(rescued).toHaveBeenCalledTimes(1)
  expect(surfaced).not.toHaveBeenCalled()
  expect(swimmer.mode).toBe('walk')
})

test('invulnerability prevents blackout events even after running out of air', () => {
  const { game, swimmer, tick } = immersed()
  const blackout = vi.fn()
  game.events.on('blackout', blackout)
  trial.god = true
  try {
    swimmer.vitals!.air = 0
    tick()
    tick()
    expect(blackout).not.toHaveBeenCalled()
    expect(swimmer.vitals!.out).toBeUndefined()
  } finally {
    trial.god = false
  }
})

test('an ill diver comes round lying down, sits up, and can leave after resting', () => {
  const { game, swimmer, tick } = immersed()
  const human = { manner: undefined as { act: string } | undefined }
  Object.assign(game, { human })
  swimmer.vitals!.resting = true
  tick()
  expect(swimmer.mode).toBe('walk')
  expect(human.manner?.act).toBe('supine')
  game.world.time = 3
  tick()
  expect(human.manner?.act).toBe('back')
  game.world.time = 13
  tick()
  expect(human.manner).toBeUndefined()
  expect(swimmer.vitals!.resting).toBe(false)
})
