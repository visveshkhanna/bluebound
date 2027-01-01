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
    stage: { ground: { brokenAt: () => 0 } }, settings: { demand: 3 },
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
