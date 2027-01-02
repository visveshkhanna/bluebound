import { expect, test } from 'vitest'
import { combine, pack, unpack } from '../game/store'
import { createProfile } from '../game/profile'
import { markings } from './marks'

test('an individual keeps its spots and chosen name across saves and later visits', async () => {
  const key = 'hanauma-bay:green-turtle-2'
  const profile = createProfile()
  profile.familiar = { [key]: { site: 'hanauma-bay', species: 'Green turtle', name: 'Fern', first: 1, last: 1, times: 1 } }
  const saved = (await unpack(pack({ profile, photos: [] }))).profile
  expect(saved.familiar).toEqual(profile.familiar)
  const again = structuredClone(profile)
  again.familiar![key]!.times++
  expect(combine(saved, profile, again).familiar![key]!.times).toBe(2)
  expect(markings('green-turtle-2')).not.toEqual(markings('green-turtle-3'))
  expect(markings('green-turtle-2')).toEqual(markings(key.split(':')[1]!))
})
