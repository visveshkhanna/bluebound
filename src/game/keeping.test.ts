import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createProfile } from './profile'

function storage(): Storage {
  const held: Record<string, string> = {}
  const has = {
    getItem: (k: string) => held[k] ?? null, setItem: (k: string, v: string) => void (held[k] = String(v)), removeItem: (k: string) => void delete held[k],
  }
  for (const [k, value] of Object.entries(has)) Object.defineProperty(held, k, { value, enumerable: false })
  return held as unknown as Storage
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }))
  vi.stubGlobal('localStorage', storage())
  vi.stubGlobal('sessionStorage', storage())
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})
afterEach(() => vi.unstubAllGlobals())

/** Another page of the same tab. */
async function page() {
  vi.resetModules()
  const [{ Store, lastVisit }, keeping, moment, settings] = await Promise.all([import('./store'), import('./keeping'), import('./moment'), import('../ui/settings')])
  const set = settings.loadSettings()
  keeping.keepSettingsOnly(set.keep === 'settings')
  await lastVisit()
  const store = new Store(createProfile(), (text) => { throw Error(text) })
  await store.load()
  return { store, keeping, moment, settings, set }
}
const kept = () => JSON.stringify(localStorage)

test('a guest finds nothing, and leaves nothing behind', async () => {
  const owner = await page()
  owner.store.profile.totals.metres = 500
  await owner.store.flush()
  localStorage.setItem('bluebound.moment', 'a swim in progress')
  const before = kept()
  expect(owner.keeping.inviteGuest({ ...owner.set, guided: false })).toBe(true)

  const guest = await page()
  expect(guest.keeping.keeping()).toBe('guest')
  expect(guest.store.profile.totals).toEqual({})
  expect(guest.moment.lastMoment()).toBeUndefined()
  guest.store.profile.totals.metres = 40
  guest.store.profile.records.swim = { value: 9999, at: 1, site: 'la-jolla' }
  guest.store.put({ id: 'guest-photo', blob: new Blob(['reef'], { type: 'image/jpeg' }), at: 1, site: 'la-jolla', depth: 2, activity: 'swim', species: [], caption: 'A ray' })
  await guest.store.flush()
  guest.settings.saveSettings({ ...guest.set, volume: 0 })
  guest.moment.keepMoment({ version: 1 } as never)
  // They travel on to another place.
  const further = await page()
  expect(further.store.profile.totals.metres).toBe(40)
  expect(further.set.volume).toBe(0)
  expect(await further.store.photos.get('guest-photo')?.blob.text()).toBe('reef')
  further.store.caption('guest-photo', 'A spotted ray')
  await further.store.flush()
  const next = await page()
  expect(next.store.photos.get('guest-photo')?.caption).toBe('A spotted ray')
  next.store.delete('guest-photo')
  await next.store.flush()
  expect((await page()).store.photos.size).toBe(0)
  await further.store.replace()
  further.store.profile.totals.metres = 60
  further.keeping.seeGuestOff()
  await further.store.flush()
  expect(Object.keys(sessionStorage)).toEqual([])
  expect(kept()).toBe(before)

  const back = await page()
  expect(back.keeping.keeping()).toBe('all')
  expect(back.store.profile.totals.metres).toBe(500)
  expect(back.store.profile.records).toEqual({})
  expect(back.store.photos.size).toBe(0)
  expect(back.set.volume).toBe(owner.set.volume)
})

test('with settings only, later progress ends with the tab and earlier progress comes back', async () => {
  const a = await page()
  a.store.profile.totals.metres = 500
  await a.store.settingsOnly(true)
  a.settings.saveSettings({ ...a.set, keep: 'settings', volume: 0.3 })
  a.store.profile.totals.metres = 800
  a.store.profile.goals.first = { progress: 1, done: 5 }
  await a.store.flush()

  const b = await page()
  expect(b.keeping.keeping()).toBe('settings')
  expect(b.set.volume).toBe(0.3)
  expect(b.store.profile.totals.metres).toBe(800)
  vi.stubGlobal('sessionStorage', storage())
  const c = await page()
  expect(c.store.profile.totals.metres).toBe(500)
  c.store.profile.records.swim = { value: 9999, at: 1, site: 'la-jolla' }
  await c.store.settingsOnly(false)
  expect(c.store.profile.records).toEqual({})
  c.store.profile.totals.metres! += 10
  await c.store.flush()
  c.settings.saveSettings({ ...c.set, keep: 'all' })
  expect((await page()).store.profile.totals.metres).toBe(510)
})

test('erasing works while only settings are kept', async () => {
  const a = await page()
  a.store.profile.totals.metres = 500
  await a.store.settingsOnly(true)
  await a.store.replace()
  expect((await page()).store.profile.totals).toEqual({})
})

test('family settings hold until the digits are given', async () => {
  const { settings } = await page()
  const { turnOff, turnOn } = await import('../ui/family')
  const set = { ...settings.createSettings(), demand: 4 as const, shallow: false }
  turnOn(set, '2468')
  expect(set).toMatchObject({ demand: 1, calmAnimals: true, shallow: true })
  settings.saveSettings({ ...set, demand: 5, calmAnimals: false })
  expect(localStorage.getItem('bluebound.settings')).not.toContain('2468')
  const again = settings.loadSettings()
  expect(again).toMatchObject({ demand: 1, calmAnimals: true, shallow: true })
  expect(turnOff(again, '1111')).toBe(false)
  expect(again.family).toBeDefined()
  expect(turnOff(again, '2468')).toBe(true)
  expect(again).toMatchObject({ demand: 4, calmAnimals: false, shallow: false, family: undefined })
})
