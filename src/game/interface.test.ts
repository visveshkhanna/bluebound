import { parseHTML } from 'linkedom'
import { afterEach, expect, test, vi } from 'vitest'
import { Events } from './events'
import type { Game } from './game'
import { Interface } from './interface'

afterEach(() => vi.unstubAllGlobals())

test('the map marks an encounter once and clears the previous visit on arrival', () => {
  const { window, document } = parseHTML('<body></body>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  const events = new Events()
  const ui = new Interface({
    site: { info: {} }, events, drawn: { position: { x: 1, z: 2 } }, hud: { root: document.body }, settings: {},
  } as unknown as Game)
  events.send('seen', { species: 'Green turtle', first: true })
  events.send('seen', { species: 'Green turtle', first: false })
  expect(ui.found).toHaveLength(1)
  ui.arrive()
  expect(ui.found).toHaveLength(0)
})
