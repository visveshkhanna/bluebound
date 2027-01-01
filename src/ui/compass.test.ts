import { expect, test } from 'vitest'
import { aheadOf, type Point } from './compass'

test('a nearby landmark cannot hide the direction to a buoy or a story stop', () => {
  const water: Point = { name: 'Backdoors', kind: 'water', away: 110, bearing: Math.PI }
  const goal: Point = { name: 'Next buoy', kind: 'goal', away: 4, bearing: -Math.PI + 0.08 }
  expect(aheadOf([water, goal], Math.PI)).toBe(goal)
  expect(aheadOf([goal, water], Math.PI)).toBe(goal)
  expect(aheadOf([water, goal], Math.PI - 0.15)).toBe(water)
  expect(aheadOf([water, goal], 0)).toBeUndefined()
})
