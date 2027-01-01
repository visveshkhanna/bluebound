import { expect, test } from 'vitest'
import { equipped } from './dive'
import { gearEffects, gearList } from './gear'

test('changing activity borrows the essentials without replacing the saved outfit', () => {
  const saved = { suit: 'full', fins: 'long-fins', mask: 'snorkel', wrist: 'computer', board: 'gun' }
  expect(equipped(saved, 'scuba')).toEqual({
    suit: 'full', fins: 'long-fins', mask: 'mask', wrist: 'computer', tank: 'tank',
  })
  expect(equipped(saved, 'surf')).toEqual({ suit: 'full', wrist: 'computer', board: 'gun' })
  expect(equipped(saved, 'snorkel')).toEqual({ suit: 'full', fins: 'long-fins', mask: 'snorkel', wrist: 'computer' })
  expect(equipped({}, 'snorkel')).toEqual({ mask: 'snorkel', fins: 'short-fins' })
  expect(equipped({}, 'swim')).toEqual({})
})

test('only effects for items in matching slots apply, once each', () => {
  expect(new Set(gearList.map(item => item.id)).size).toBe(gearList.length)
  const bare = gearEffects()
  expect(gearEffects({ mask: 'short-fins' })).toEqual(bare)
  const fins = gearEffects({ fins: 'long-fins' })
  expect(fins.speed).toBeGreaterThan(bare.speed)
  expect(fins.effort).toBeLessThan(bare.effort)
  const scuba = gearEffects(equipped({ fins: 'long-fins', suit: 'full' }, 'scuba'))
  expect(scuba.speed).toBeLessThan(fins.speed)
  expect(scuba.warmth).toBeGreaterThan(fins.warmth)
})
