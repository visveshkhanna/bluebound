import { expect, test } from 'vitest'
import { transmission } from './whales'

test('distant singing is audible but fainter and more muffled', () => {
  const near = transmission(5)
  const far = transmission(750)
  expect(far.gain).toBeGreaterThan(0)
  expect(far.gain).toBeLessThan(near.gain / 4)
  expect(far.cutoff).toBeLessThan(near.cutoff / 4)
})
