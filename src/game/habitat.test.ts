import { expect, test } from 'vitest'
import { searchArea } from './habitat'

test('the search patch narrows to a patch of reef, keeping the fish inside', () => {
  const fish = { x: 35.3, z: -6.9 }
  const far = searchArea(fish, { x: -180, z: 0 }, false)
  const near = searchArea(fish, fish, false)
  expect(far.inside).toBe(false)
  expect(near.inside).toBe(true)
  expect(near.radius).toBeLessThan(far.radius)
  expect(near.radius).toBeGreaterThanOrEqual(5)
  expect(near.x).not.toBe(fish.x)
})
