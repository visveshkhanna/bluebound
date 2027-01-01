import { expect, test } from 'vitest'
import { Floor } from './notice'

test('a warning is not wiped out by a passing remark, but is by the next warning', () => {
  const floor = new Floor()
  expect(floor.take(0, 3, false)).toBe(true)
  expect(floor.take(1, 6, true)).toBe(true)
  expect(floor.take(3, 3, false)).toBe(false)
  expect(floor.take(4, 4, true)).toBe(true)
  expect(floor.take(7.5, 3, false)).toBe(false)
  expect(floor.take(8.1, 3, false)).toBe(true)
})
