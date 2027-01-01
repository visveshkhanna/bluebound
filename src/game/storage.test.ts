import { IDBFactory } from 'fake-indexeddb'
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
