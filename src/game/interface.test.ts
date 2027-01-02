import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { CreaturePanel } from '../ui/creature'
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

test('turning away pauses study without choosing the next animal in view', () => {
  const { window, document } = parseHTML('<body></body>')
  vi.stubGlobal('window', Object.assign(window, { innerWidth: 1280, innerHeight: 720 }))
  vi.stubGlobal('document', document)
  const show = vi.spyOn(CreaturePanel.prototype, 'show').mockImplementation(() => {})
  const camera = new PerspectiveCamera(60, 1280 / 720)
  const position = new Vector3()
  const game = {
    site: { info: { entries: [position], regions: [] }, sea: { level: 0 }, terrain: { heightAt: () => -5 } },
    profile: { totals: {} }, settings: {}, controls: { yaw: 0 }, world: {}, herd: {}, mode: 'play', events: new Events(),
    drawn: { position }, swimmer: { position }, human: { centre: position }, cameras: { camera },
    stage: { waterAt: () => 0, groundAt: () => -5 }, environment: { sea: {} }, notebook: { habitat: { area() {} } },
    hud: { root: document.body, gauge: { read() {}, update() {} }, point() {}, follow() {}, warn() {} },
    murk: 20, sees: () => true, sights: [
      { name: 'Green turtle', where: () => new Vector3(0, 0, -5) },
      { name: 'Eagle ray', where: () => new Vector3(0, 0, 5) },
    ],
  } as unknown as Game
  const ui = new Interface(game)
  ui.action('inspect')
  ui.frame(0.25)
  camera.rotation.y = Math.PI
  camera.updateMatrixWorld()
  for (let i = 0; i < 16; i++) ui.frame(0.25)
  expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ species: 'Green turtle', direction: expect.any(String) }), 0.25)
  ui.action('inspect')
  ui.action('inspect')
  ui.frame(0.25)
  expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ species: 'Eagle ray' }), 0.25)
  show.mockRestore()
})
