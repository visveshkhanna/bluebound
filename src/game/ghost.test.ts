import { expect, test } from 'vitest'
import { createProfile } from './profile'
import { keepRun, replay, sample, type Run } from './ghost'
import { pack, unpack } from './store'
import type { Swimmer } from '../sim/types'

test('only the best complete track travels with a save and turns across north smoothly', async () => {
  const run: Run = { path: [], step: 0.2, seconds: 1, activity: 'swim' }
  for (let i = 0; i <= 60; i++) sample(run, { position: { x: i, y: 0, z: 1 }, yaw: i ? -3 : 3, prone: 1 } as Swimmer, i / 60)
  const profile = createProfile(), id = 'race/la-jolla/dash'
  keepRun(profile, id, run)
  keepRun(profile, id, { ...run, seconds: 3 })
  const copy = (await unpack(pack({ profile, photos: [] }))).profile.ghosts![id]!
  expect(copy.seconds).toBe(1)
  expect(replay(copy, 0.1)?.x).toBe(6)
  expect(replay(copy, 0.1)?.yaw).toBeCloseTo(Math.PI)
  expect(replay(copy, 1.2)).toBeUndefined()
  copy.path[0] = NaN
  profile.ghosts![id] = copy
  await expect(unpack(pack({ profile, photos: [] }))).rejects.toThrow()
})

test('a pool ghost from the shallow wall starts at the diving end without rewriting the run', () => {
  const run: Run = { path: [-125, -17, 2430, 0, 100], step: 0.2, seconds: 1, activity: 'swim' }
  expect(replay(run, 0, true)).toMatchObject({ z: -24.3, yaw: Math.PI })
  expect(replay(run, 0)).toMatchObject({ z: 24.3, yaw: 0 })
})
