import { parseHTML } from 'linkedom'
import { afterEach, expect, test, vi } from 'vitest'
import type { Game } from '../game/game'
import { createProfile } from '../game/profile'
import { pack, Store } from '../game/store'
import { defaults } from '../input/keys'
import { Notebook } from './notebook'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function book() {
  const { document, HTMLElement } = parseHTML('<html><body></body></html>')
  vi.stubGlobal('document', document)
  const profile = createProfile()
  const store = new Store(profile, () => {})
  const notebook = new Notebook('la-jolla')
  notebook.connect({ profile, save: () => store.save(), settings: { keys: defaults, units: 'metric' } } as unknown as Game, store)
  document.body.append(notebook.root)
  const tab = (name: string) => [...notebook.root.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent === name)!.click()
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  return { notebook, store, tab, focus }
}

test('a rejected import cannot leave an earlier copy ready for replacement', async () => {
  const { notebook, tab, store } = book()
  tab('Save')
  const input = notebook.root.querySelector('input')!
  const restore = notebook.root.querySelector<HTMLButtonElement>('.primary')!
  const replace = vi.spyOn(store, 'replace')
  const choose = (blob: Blob) => {
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([blob], '<img>.bluebound')] })
    return input.onchange!(new Event('change'))
  }
  await choose(pack({ profile: createProfile(), photos: [] }))
  expect(restore.hidden).toBe(false)
  expect(notebook.root.querySelector('img')).toBeNull()
  await choose(new Blob(['bad save']))
  expect(restore.hidden).toBe(true)
  restore.click()
  expect(replace).not.toHaveBeenCalled()
})

test('leaving a photograph returns keyboard focus to its tile and treats captions as text', () => {
  const { notebook, tab, store, focus } = book()
  for (let i = 1; i <= 2; i++) store.photos.set(String(i), {
    id: String(i), blob: new Blob(), caption: '<b>caption</b>', site: 'la-jolla', at: i, activity: 'swim', depth: 0, species: [],
  })
  tab('Photographs')
  expect(notebook.root.querySelector('.tile b')).toBeNull()
  notebook.root.querySelectorAll<HTMLButtonElement>('.tile')[1]!.click()
  notebook.escape()
  expect(focus.mock.contexts.at(-1) === notebook.root.querySelectorAll('.tile')[1]).toBe(true)
  notebook.close()
})

test('a visiting shark remains in the notebook away from its island and reuses one image URL', async () => {
  const { notebook, tab, store } = book()
  vi.stubGlobal('FocusEvent', notebook.root.ownerDocument.defaultView!.Event)
  vi.stubGlobal('fetch', async () => ({ json: () => ({ species: [], hunter: 'Caribbean reef shark' }) }))
  const make = vi.spyOn(URL, 'createObjectURL')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const id = 'trunk-bay/Caribbean reef shark'
  store.photos.set(id, {
    id, site: 'trunk-bay', species: ['Caribbean reef shark'], width: 1,
    blob: new Blob(), caption: '', depth: 0, at: 1, activity: 'swim',
  })
  tab('Animals')
  notebook.root.querySelectorAll<HTMLButtonElement>('.line .turn')[1]!.click()
  await vi.waitFor(() => expect(notebook.root.querySelector('.tile')?.textContent).toBe('Caribbean reef shark'))
  const tile = notebook.root.querySelector<HTMLButtonElement>('.tile')!
  tile.click()
  tile.click()
  expect(make).toHaveBeenCalledOnce()
  notebook.close()
  expect(revoke).toHaveBeenCalledWith(make.mock.results[0]!.value)
})

test('known individuals can be renamed without changing the species list', () => {
  const { notebook, tab, store } = book()
  const entry = { name: 'Pearl', species: 'California sea lion', site: 'la-jolla', first: 1, last: 3, times: 2 }
  store.profile.familiar = { 'la-jolla:california-sea-lion-1': entry }
  vi.spyOn(store, 'save').mockImplementation(() => {})
  tab('Known')
  const name = notebook.root.querySelector('input')!
  name.value = 'Fern'
  name.onchange!(new Event('change'))
  expect(entry.name).toBe('Fern')
  expect(notebook.root.textContent).toContain('California sea lion')
  expect(notebook.root.textContent).toContain('Seen 2 times')
  expect(store.save).toHaveBeenCalled()
})

test('Finds counts every listed entry and groups recordings by source', () => {
  const { notebook, tab, store } = book()
  store.profile.finds = {
    bag: { name: 'Bag', kind: 'clean', site: 'la-jolla', at: 1 },
    first: { name: 'Surf', kind: 'sound', site: 'la-jolla', at: 2 },
    second: { name: 'Surf', kind: 'sound', site: 'trunk-bay', at: 3 },
  }
  tab('Finds')
  expect(notebook.root.querySelector('.page h3')?.textContent).toBe('3 entries · 1 sound source')
})

test('an open name editor writes to the refreshed animal record', () => {
  const { notebook, tab, store } = book()
  const key = 'la-jolla:california-sea-lion-1'
  store.profile.familiar = { [key]: { name: 'Pearl', species: 'California sea lion', site: 'la-jolla', first: 1, last: 3, times: 2 } }
  vi.spyOn(store, 'save').mockImplementation(() => {})
  tab('Known')
  store.profile.familiar = structuredClone(store.profile.familiar)
  const name = notebook.root.querySelector('input')!
  name.value = 'Fern'
  name.onchange!(new Event('change'))
  expect(store.profile.familiar[key]!.name).toBe('Fern')
})
