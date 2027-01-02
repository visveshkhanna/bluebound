import { expect, test } from 'vitest'
import { createProfile } from './profile'
import { combine, pack, readProfile, unpack, type Photo } from './store'

test('damaged fields do not discard valid records or equip a locked item', () => {
  const p = readProfile({
    version: 1, skills: { depth: Infinity, stamina: 0.5 }, totals: { water: -4, metres: 60 },
    gear: { fins: 'long-fins', mask: 'mask' }, visit: { site: 'unknown', activity: 'swim', entry: 'beach' },
    goals: { good: { progress: 0.4 }, broken: { progress: 10 }, bad: null },
    met: { constructor: { first: 45, site: 'la-jolla', times: 1 } },
  })
  expect(p.skills.depth).toBe(0)
  expect(p.skills.stamina).toBe(0.5)
  expect(p.totals).toEqual({ metres: 60 })
  expect(p.gear).toEqual({ mask: 'mask' })
  expect(p.goals).toEqual({ good: { progress: 0.4 } })
  expect(p.visit).toBeUndefined()
  expect(p.met).toEqual({})
  expect(readProfile({ version: 99, totals: { metres: 23 } })).toEqual(createProfile())
})

test('concurrent swims add distance, keep both rewards and use the faster time', () => {
  const p = createProfile()
  p.totals.metres = 90
  p.gear.mask = 'mask'
  const first = structuredClone(p), second = structuredClone(p)
  first.totals.metres = 100
  first.unlocked.push('coral')
  first.gear.mask = 'snorkel'
  first.records['race/test'] = { value: 45, site: 'la-jolla', at: 100 }
  second.totals.metres = 150
  second.unlocked.push('kelp')
  second.gear.fins = 'short-fins'
  second.records['race/test'] = { value: 58, site: 'la-jolla', at: 200 }
  const merged = combine(first, p, second)
  expect(merged.totals.metres).toBe(160)
  expect(merged.unlocked).toEqual(['coral', 'kelp'])
  expect(merged.gear).toEqual({ mask: 'snorkel', fins: 'short-fins' })
  expect(merged.records['race/test']?.value).toBe(45)
})

test('save files retain captions, metadata and bytes, rejecting partial or wrong files', async () => {
  const profile = createProfile()
  profile.visit = { site: 'waimea-bay', activity: 'freedive', entry: 'beach' }
  const blob = new Blob([new Uint8Array([255, 216, 100, 120, 255, 217])], { type: 'image/jpeg' })
  const photo: Photo = { id: '001', blob, site: 'waimea-bay', depth: 4, activity: 'freedive', at: 14, caption: 'Honu · 🐢', species: ['Green turtle'] }
  const file = pack({ profile, photos: [photo, { ...photo, id: '002' }] })
  const decoded = await unpack(file)
  expect(decoded.profile).toEqual(profile)
  expect(decoded.photos[1]).toMatchObject({ caption: photo.caption, species: photo.species, at: 14, depth: 4 })
  expect(await decoded.photos[0]!.blob.arrayBuffer()).toEqual(await blob.arrayBuffer())
  await expect(unpack(file.slice(0, -1))).rejects.toThrow()
  await expect(unpack(new Blob(['broken']))).rejects.toThrow()
  await expect(unpack(pack({ profile, photos: [photo, photo] }))).rejects.toThrow()
})

test('a swimmer who completed Steady strokes before scooters can keep one equipped', () => {
  const p = createProfile()
  p.gear.scooter = 'scooter'
  expect(readProfile(p).gear.scooter).toBeUndefined()
  p.goals.distance = { done: 42, progress: 1 }
  expect(readProfile(p).gear.scooter).toBe('scooter')
})

test('a completed goal keeps its reward when the completion date is missing', async () => {
  const profile = createProfile()
  profile.goals.first = { progress: 1 }
  profile.gear.fins = 'long-fins'
  expect((await unpack(pack({ profile, photos: [] }))).profile.gear.fins).toBe('long-fins')
})

test('a save from before there were kayaks opens with nothing lost', async () => {
  const profile = createProfile()
  profile.skills.swimming = 0.4
  profile.totals.metres = 1200
  const file = pack({ profile, photos: [] })
  const old = structuredClone(profile) as unknown as { skills: Record<string, number> }
  delete old.skills.paddling
  delete old.skills.sailing
  const decoded = await unpack(pack({ profile: old as unknown as typeof profile, photos: [] }))
  expect(decoded.profile).toEqual((await unpack(file)).profile)
  expect(decoded.profile.skills).toMatchObject({ swimming: 0.4, paddling: 0, sailing: 0 })
})

test('swim positions and favourites survive file transfer and concurrent edits', async () => {
  const profile = createProfile()
  profile.favourites = ['waimea-bay']
  profile.visit = { site: 'waimea-bay', activity: 'snorkel', entry: 'beach', hour: 13, surface: { x: -2, z: 100, yaw: -0.5 } }
  expect((await unpack(pack({ profile, photos: [] }))).profile).toEqual(profile)
  const other = structuredClone(profile)
  other.favourites!.push('trunk-bay')
  expect(combine(other, profile, { ...profile, favourites: [] }).favourites).toEqual(['trunk-bay'])
  profile.visit.surface!.yaw = NaN
  await expect(unpack(pack({ profile, photos: [] }))).rejects.toThrow()
  profile.visit = undefined
  profile.favourites.push('unknown')
  await expect(unpack(pack({ profile, photos: [] }))).rejects.toThrow()
})

test('a name is kept, tidied, and only changed by the tab that changed it', () => {
  expect(readProfile({ version: 1 }).name).toBeUndefined()
  expect(readProfile({ version: 1, name: '' }).name).toBe('')
  expect(readProfile({ version: 1, name: '  Asha\n Rao ' }).name).toBe('Asha Rao')
  const saved = { ...createProfile(), name: 'Asha' }
  expect(combine({ ...saved }, createProfile(), createProfile()).name).toBe('Asha')
  expect(combine({ ...saved }, saved, { ...saved, name: 'Kim' }).name).toBe('Kim')
})
