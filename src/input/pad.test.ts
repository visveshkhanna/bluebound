import { expect, test } from 'vitest'
import { PAD_BUTTONS } from './actions'
import { namesFor, readPad, Repeat, shape } from './pad'

const press = (...held: number[]) => Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), touched: false, value: Number(held.includes(i)) }))
function read(pad: object): { down: string[]; axes: number[] } {
  const out = { buttons: [] as boolean[], axes: [0, 0, 0, 0] }
  readPad({ id: '', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: press(), ...pad } as unknown as Gamepad, out)
  return { down: PAD_BUTTONS.filter((_, i) => out.buttons[i]), axes: out.axes }
}

test('a worn stick at rest moves nothing, and a full push is a full push in every direction', () => {
  const rest = shape(0.1, -0.08, 0.15, 1.2, { x: 9, y: 9 })
  expect(Math.hypot(rest.x, rest.y)).toBe(0)
  for (let a = 0; a < 6.28; a += 0.5) {
    const out = shape(Math.cos(a), Math.sin(a), 0.15, 2, { x: 0, y: 0 })
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1)
    expect(Math.atan2(out.y, out.x)).toBeCloseTo(Math.atan2(Math.sin(a), Math.cos(a)))
  }
})

test('a stick starts gently past its dead zone, and a little push is finer than half of a big one', () => {
  const at = (x: number) => shape(x, 0, 0.15, 2, { x: 0, y: 0 }).x
  expect(at(0.16)).toBeLessThan(0.01)
  expect(at(0.5)).toBeLessThan(0.3)
  expect(at(0.8)).toBeGreaterThan(at(0.5))
})

test('buttons are named after the controller', () => {
  expect(namesFor('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)')).toBe('xbox')
  expect(namesFor('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('playstation')
  expect(namesFor('DualSense Wireless Controller Extended Gamepad')).toBe('playstation')
  expect(namesFor('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe('nintendo')
  expect(namesFor('Generic USB Joystick')).toBe('xbox')
})

test('a trigger counts once it is pulled part of the way', () => {
  const buttons = press()
  buttons[7] = { pressed: false, touched: true, value: 0.1 }
  expect(read({ buttons }).down).toEqual([])
  buttons[7] = { pressed: false, touched: true, value: 0.6 }
  expect(read({ buttons }).down).toEqual(['rt'])
})

test('a PlayStation controller without a standard mapping has its buttons, right stick and D-pad where they belong', () => {
  const raw = { id: '054c-09cc-Wireless Controller', mapping: '' }
  const axes = [0.1, 0.2, 0.3, -1, -1, 0.4, 0, 0, 0, 3.28]
  expect(read({ ...raw, axes, buttons: press(1) })).toEqual({ down: ['south'], axes: [0.1, 0.2, 0.3, 0.4] })
  expect(read({ ...raw, axes, buttons: press(0) }).down).toEqual(['west'])
  const hat = (n: number) => read({ ...raw, axes: [...axes.slice(0, 9), n] }).down
  expect(hat(-1)).toEqual(['up'])
  expect(hat(-3 / 7)).toEqual(['right'])
  expect(hat(1 / 7)).toEqual(['down'])
  expect(hat(5 / 7)).toEqual(['left'])
  expect(hat(-5 / 7)).toEqual(['up', 'right'])
})

test('a direction held in a menu steps once, waits, and then runs', () => {
  const steps = new Repeat()
  const times = [0, 100, 300, 390, 420, 480].map((t) => steps.take('ArrowDown', t))
  expect(times).toEqual(['ArrowDown', '', '', 'ArrowDown', '', 'ArrowDown'])
  expect(steps.take('', 490)).toBe('')
  expect(steps.take('ArrowDown', 500)).toBe('ArrowDown')
})
