import { expect, test } from 'vitest'
import { aheadOf, bearingLabel, type Point } from './compass'

test('a nearby landmark cannot hide the direction to a buoy or a story stop', () => {
  const water: Point = { name: 'Backdoors', kind: 'water', away: 110, bearing: Math.PI }
  const goal: Point = { name: 'Next buoy', kind: 'goal', away: 4, bearing: -Math.PI + 0.08 }
  expect(aheadOf([water, goal], Math.PI)).toBe(goal)
  expect(aheadOf([goal, water], Math.PI)).toBe(goal)
  expect(aheadOf([water, goal], Math.PI - 0.15)).toBe(goal)
  expect(aheadOf([water, goal], 0)).toBe(goal)
  expect(bearingLabel(goal, 0, 'metric')).toBe('← Turn around · Next buoy · 4 m')
  expect(bearingLabel(goal, Math.PI, 'metric')).toBe('Next buoy · 4 m · 5° →')
  expect(aheadOf([water], 0)).toBeUndefined()
})
