import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { ashore } from './body'

test('someone who blacks out wakes where the lifeguard is, unless another beach is far nearer', () => {
  const bay = DAYS.find((d) => d.info.id === 'hanauma-bay')!.info.entries
  expect(ashore(bay, { x: 300, z: 200 }, 'north-beach').id).toBe('north-beach')
  expect(ashore(bay, { x: 300, z: 200 }).id).toBe('west-beach')
  const cove = DAYS.find((d) => d.info.id === 'la-jolla')!.info.entries
  expect(ashore(cove, { x: 560, z: -290 }, 'cove').id).toBe('shores')
})
