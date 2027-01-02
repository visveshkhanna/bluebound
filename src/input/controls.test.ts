import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Controls } from './controls'
import { device } from './device'
import { bindings, defaults, describe, layOut, names, type Keys } from './keys'
import { scene } from './actions'

let page: EventTarget & { pointerLockElement: unknown; exitPointerLock(): void; hidden: boolean }
let view: EventTarget
let surface: EventTarget & { requestPointerLock(): Promise<void> }
let controls: Controls
const key = (type: 'keydown' | 'keyup', code: string) => view.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, shiftKey: code === 'ShiftLeft' && type === 'keydown' }))

beforeEach(() => {
  view = new EventTarget()
  const locked = (to: unknown) => {
    page.pointerLockElement = to
    page.dispatchEvent(new Event('pointerlockchange'))
  }
  page = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, hidden: false, exitPointerLock: () => locked(null) })
  surface = Object.assign(new EventTarget(), { requestPointerLock: async () => locked(surface) })
  vi.stubGlobal('window', view)
  vi.stubGlobal('document', page)
  vi.stubGlobal('HTMLElement', class {})
  device.use('keys')
  controls = new Controls(surface as unknown as HTMLElement)
})
afterEach(() => {
  vi.unstubAllGlobals()
  device.use('keys')
  scene.hands = 'both'
})

test('the mouse is taken for keys, and never for a controller, fingers or the mouse alone', () => {
  controls.start()
  expect(page.pointerLockElement).toBe(surface)
  controls.stop()
  for (const now of ['pad', 'touch'] as const) {
    device.use(now)
    controls.start()
    expect(page.pointerLockElement).toBeNull()
    expect(controls.captured).toBe(true)
    controls.stop()
  }
  device.use('keys')
  controls.look = { sensitivity: 1, invert: false, hands: 'mouse' }
  controls.start()
  expect(page.pointerLockElement).toBeNull()
})

test('giving the pointer back pauses once', () => {
  controls.onRelease = vi.fn()
  controls.start()
  page.exitPointerLock()
  expect(controls.onRelease).toHaveBeenCalledTimes(1)
  key('keydown', 'KeyW')
  expect(controls.read().forward).toBe(0)
})

test('keys, a stick and a button do the same things', () => {
  controls.start()
  key('keydown', 'KeyW')
  key('keydown', 'KeyC')
  const keys = controls.read()
  key('keyup', 'KeyW')
  key('keyup', 'KeyC')
  expect(controls.read()).toMatchObject({ forward: 0, vertical: 0, dive: false })
  controls.lean(0, 1)
  controls.hold('dive', true)
  // A stick pushed forward is one more pull for whoever times their own.
  expect(controls.read()).toEqual({ ...keys, pulls: keys.pulls! + 1 })
  controls.hold('dive', false)
  controls.lean(-0.4, 0.5)
  expect(controls.read()).toMatchObject({ forward: 0.5, strafe: -0.4, vertical: 0 })
})

test('a tap on a button shorter than a frame still counts once', () => {
  controls.start()
  controls.hold('boat', true)
  controls.hold('boat', false)
  expect(controls.read().board).toBe(true)
  expect(controls.read().board).toBe(false)
})

test('moving on by itself lasts until it is pressed again, or the player steers back or ahead', () => {
  controls.start()
  key('keydown', 'Digit1')
  expect(controls.read().forward).toBe(1)
  controls.lean(0.5, 0)
  expect(controls.read()).toMatchObject({ forward: 1, strafe: 0.5 })
  controls.press('auto')
  expect(controls.read().forward).toBe(0)
  controls.press('auto')
  key('keydown', 'KeyS')
  key('keyup', 'KeyS')
  controls.read()
  expect(controls.read().forward).toBe(0)
  controls.press('auto')
  controls.lean(0, -1)
  controls.lean(0, 0)
  expect(controls.read().forward).toBe(0)
})

test('with one hand, a press keeps diving until the next one, or until there is nowhere to dive', () => {
  controls.look = { sensitivity: 1, invert: false, hands: 'left' }
  controls.start()
  const tap = (code: string) => {
    key('keydown', code)
    key('keyup', code)
    controls.read()
    return controls.read().vertical
  }
  expect(tap('KeyC')).toBe(0)
  controls.lasting = { rise: true, dive: true }
  expect(tap('KeyC')).toBe(-1)
  expect(tap('Space')).toBe(1)
  expect(tap('Space')).toBe(0)
  tap('KeyC')
  controls.lasting = { rise: false, dive: false }
  controls.settle()
  expect(controls.read().vertical).toBe(0)
})

test('nothing stays held after play has stopped', () => {
  controls.start()
  controls.hold('fast', true)
  controls.press('auto')
  controls.lean(1, 1)
  controls.leave()
  controls.lean(1, 1)
  controls.start()
  expect(controls.read()).toMatchObject({ forward: 0, strafe: 0, fast: false })
})

test('each layout gives every action a key of its own, and both hands get the usual ones back', () => {
  const keys: Keys = { ...defaults }
  for (const hands of ['left', 'right', 'mouse', 'both'] as const) {
    layOut(keys, hands)
    expect(new Set(Object.values(keys)).size).toBe(bindings.length)
  }
  expect(keys).toEqual(defaults)
})

test('hints name what is in the player’s hands', () => {
  const say = (hint: string, aloft?: 'drone') => describe(defaults, hint, aloft)
  names.label = () => 'Dive'
  expect(say('C')).toBe('C')
  device.use('pad')
  names.pad = 'playstation'
  expect(say('C')).toBe('○')
  names.pad = 'xbox'
  expect(say('C')).toBe('B')
  expect(say('W A S D')).toBe('Left stick')
  expect(say('Space', 'drone')).toBe('RT')
  // No button of its own, so the one that opens the quick menu.
  expect(say('B')).toBe('LB')
  device.use('touch')
  expect(say('C')).toBe('“Dive”')
})

test('typing a choice in a drone dropdown does not trigger gameplay shortcuts', () => {
  controls.start()
  controls.setFree(true)
  controls.onAction = vi.fn()
  vi.stubGlobal('HTMLElement', EventTarget)
  Object.assign(view, { matches: (selector: string) => selector === 'select' })
  expect(key('keydown', 'KeyN')).toBe(true)
  expect(controls.onAction).not.toHaveBeenCalled()
})

test('dragging to look dismisses the pointer hint without pointer lock', () => {
  surface.requestPointerLock = async () => {}
  controls.start()
  expect(controls.captured).toBe(false)
  const move = Object.assign(new Event('mousemove'), { movementX: 6, movementY: 0, buttons: 1 })
  Object.defineProperty(move, 'target', { value: surface })
  page.dispatchEvent(move)
  expect(controls.yaw).not.toBe(0)
  expect(controls.captured).toBe(true)
})
