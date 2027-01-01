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
  notebook.connect({ profile, settings: { keys: defaults, units: 'metric' } } as unknown as Game, store)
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
