import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { practice } from '../sim/vitals'
import { createProfile } from './profile'
import { Store, unpack } from './store'

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }))
})
afterEach(() => vi.unstubAllGlobals())

async function tab() {
  const store = new Store(createProfile(), (message) => { throw Error(message) })
  await store.load()
  return store
}

test('two tabs keep all practice, even after refreshing and saving again', async () => {
  const a = await tab()
  a.profile.skills.breath = practice(0, 90)
  await a.flush()
  const b = await tab()
  a.profile.skills.breath = practice(a.profile.skills.breath, 30)
  b.profile.skills.breath = practice(b.profile.skills.breath, 40)
  await Promise.all([a.flush(), b.flush()])
  const copy = await unpack(await a.export())
  expect(copy.profile.skills.breath).toBeCloseTo(practice(0, 160), 12)
  a.profile.skills.breath = practice(a.profile.skills.breath, 10)
  await a.flush()
  expect((await tab()).profile.skills.breath).toBeCloseTo(practice(0, 170), 12)
})

test('a stale tab cannot bring back progress after erasure', async () => {
  const a = await tab()
  const b = await tab()
  a.profile.totals.metres = 500
  await b.replace()
  await a.flush()
  expect(a.profile).toEqual(createProfile())
  expect((await tab()).profile).toEqual(createProfile())
})

test('upgrading a profile without a photo or pending store preserves progress', async () => {
  const profile = createProfile()
  profile.totals.metres = 720
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('bluebound', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('profile').put(profile, 'player')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      request.result.close()
      resolve()
    }
  })
  const store = await tab()
  expect(store.profile).toEqual(profile)
  store.profile.totals.metres! += 30
  await store.flush()
  expect((await tab()).profile.totals.metres).toBe(750)
})

test('editing a caption cannot restore a photo deleted in another tab', async () => {
  const a = await tab()
  const blob = new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' })
  a.put({ id: 'photo', blob, caption: '', site: 'la-jolla', at: 1, depth: 0, activity: 'swim', species: [] })
  await a.flush()
  a.caption('photo', 'the cove')
  await a.flush()
  const b = await tab()
  expect(b.photos.get('photo')?.caption).toBe('the cove')
  a.delete('photo')
  await a.flush()
  b.caption('photo', 'a late edit')
  await b.flush()
  expect((await tab()).photos.size).toBe(0)
})

test('an open outfit editor still saves changes after a tab refresh', async () => {
  const a = await tab()
  const look = a.profile.look
  await a.export()
  look.skin = 'tan'
  await a.flush()
  expect((await tab()).profile.look.skin).toBe('tan')
})

test('a visibility refresh cannot roll back a save while replaying queued edits', async () => {
  const a = await tab()
  document.dispatchEvent(new Event('visibilitychange'))
  a.profile.totals.metres = 125
  await a.flush()
  expect(a.profile.totals.metres).toBe(125)
  expect((await unpack(await a.export())).profile.totals.metres).toBe(125)
})

test('two tabs can import different friends and stow different tools', async () => {
  const a = await tab(), b = await tab()
  const run = { activity: 'swim' as const, step: 0.2, seconds: 0.2, path: [0, 0, 0, 0, 100] }
  a.profile.guests = { 'race/la-jolla/dash': run }
  a.profile.stowed = { bag: true }
  b.profile.guests = { 'race/la-jolla/sprint': run }
  b.profile.stowed = { recorder: true }
  await a.flush()
  await b.flush()
  const { profile } = await tab()
  expect(profile.guests).toEqual({ 'race/la-jolla/dash': run, 'race/la-jolla/sprint': run })
  expect(profile.stowed).toEqual({ bag: true, recorder: true })
})

test('a failed replacement leaves the saved swim intact', async () => {
  const store = await tab()
  const removeItem = vi.fn()
  vi.stubGlobal('localStorage', { removeItem })
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore) {
    this.transaction.abort()
    throw new DOMException('Full', 'QuotaExceededError')
  })
  try {
    await expect(store.replace()).rejects.toThrow()
    expect(removeItem).not.toHaveBeenCalled()
  } finally {
    put.mockRestore()
  }
})

test('scenes of distant coasts are kept, and broken ones are left out', async () => {
  const a = await tab()
  const goa = { id: 'near_15.494_73.768', name: 'Goa', region: 'India', latitude: 15.494, longitude: 73.768 }
  a.profile.scenes = { [goa.id]: goa }
  a.profile.favourites = [goa.id]
  const run = { activity: 'swim' as const, step: 0.2, seconds: 0.2, path: [0, 0, 0, 0, 100] }
  a.profile.ghosts = { [`race/${goa.id}/dash`]: run, [`race/${goa.id}/nonsense`]: run }
  await a.flush()
  const b = await tab()
  expect(b.profile).toMatchObject({ scenes: { [goa.id]: goa }, favourites: [goa.id] })
  expect(b.profile.ghosts).toEqual({ [`race/${goa.id}/dash`]: run })
  ;(b.profile.scenes as Record<string, unknown>)['near_9.000_9.000'] = { id: 'near_9.000_9.000', name: 7 }
  await b.flush()
  expect(Object.keys((await tab()).profile.scenes!)).toEqual([goa.id])
})

test('oversized shared runs and photos are rejected together and large backups still load', async () => {
  const { races } = await import('./races')
  const { pack } = await import('./store')
  const run = { activity: 'swim' as const, step: 0.2, seconds: 1200, path: Array(30000).fill(-99999999) }
  const runs = Object.fromEntries(Object.values(races).flat().map(c => [c.id, run]))
  const profile = createProfile()
  profile.ghosts = runs
  profile.finds = { song: { kind: 'sound', site: 'la-jolla', name: 'Song', at: 1, audio: 'data:audio/webm;base64,' + 'A'.repeat(240000) } }
  const store = new Store(profile, vi.fn())
  const blob = new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' })
  const photo = { id: 'p', blob, site: 'la-jolla', at: 1, depth: 0, activity: 'swim' as const, species: [], caption: '' }
  expect(await store.addShared({ profile, photos: [photo] })).toBeUndefined()
  expect(store.photos.size).toBe(0)
  expect(profile.guests).toBeUndefined()
  profile.guests = { ...runs }
  const copy = await unpack(pack({ profile, photos: [] }))
  expect(Object.keys(copy.profile.guests!).length).toBeLessThan(Object.keys(runs).length)
  expect(Object.keys(profile.guests)).toEqual(Object.keys(runs))
  expect(copy.profile.finds).toEqual(profile.finds)
}, 30000)

test('shared runs require a real course and different tabs import together', async () => {
  const { pack } = await import('./store')
  const a = await tab(), b = await tab()
  const run = { activity: 'swim' as const, step: 0.2, seconds: 0.2, path: [0, 0, 0, 0, 100] }
  const copy = (key: string) => ({ profile: { ...createProfile(), ghosts: { [key]: run } }, photos: [] })
  await expect(unpack(pack(copy('race/test/17')))).rejects.toThrow()
  await Promise.all([a.addShared(copy('race/la-jolla/dash')), b.addShared(copy('race/la-jolla/sprint'))])
  expect((await tab()).profile.guests).toEqual({ 'race/la-jolla/dash': run, 'race/la-jolla/sprint': run })
})
