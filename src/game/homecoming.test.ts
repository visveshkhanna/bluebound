import { expect, test, vi } from 'vitest'
import { createProfile } from './profile'
import { homecoming } from './homecoming'
import type { Game } from './game'
import { pack, unpack } from './store'
import { defaults } from '../input/keys'

test('the guide waits for practice and a fresh encounter with the same turtle across visits', async () => {
  const profile = createProfile()
  const info = { id: 'hanauma-bay' }
  const position = { x: 0, y: 0, z: 0 }
  const g = { profile, site: { info }, swimmer: { position, activity: 'snorkel', effort: 0, mode: 'surface' },
    world: {}, settings: { keys: defaults }, environment: { sea: { level: 0 } }, herd: { animals: [{ id: 'green-turtle-2', position }] },
    hud: { say: vi.fn() }, sound: {}, save() {} } as unknown as Game
  const journey = homecoming(g)
  expect(journey.track(false)).toBeUndefined()
  profile.tracked = 'homecoming'
  const turtle = { name: 'Fern', species: 'Green turtle', times: 1, first: 10, last: 10, site: info.id }
  profile.familiar = { 'hanauma-bay:green-turtle-2': turtle }
  journey.track(false)
  expect(journey.chapter()).toBe(1)
  info.id = 'fifty-metre-pool'
  Object.assign(position, { x: 1.25, z: -18 })
  journey.track(false)
  expect(journey.chapter()).toBe(1)
  profile.goals.laneStart = { progress: 1, done: Date.now() }
  journey.track(false)
  info.id = 'la-jolla'
  Object.assign(position, { x: -540, z: 150 })
  for (let i = 0; i < 30; i++) journey.track(false)
  expect(journey.chapter()).toBe(3)
  journey.pause()
  const saved = (await unpack(pack({ profile, photos: [] }))).profile
  const again = homecoming({ ...g, profile: saved })
  expect(again.active()).toBe(false)
  saved.tracked = 'homecoming'
  info.id = 'hanauma-bay'
  again.track(false)
  expect(again.chapter()).toBe(3)
  saved.familiar!['hanauma-bay:green-turtle-2']!.times++
  again.track(false)
  expect(again.chapter()).toBe(4)
  expect(saved.goals.homecoming?.done).toBeTruthy()
})
