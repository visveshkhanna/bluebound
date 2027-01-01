import { expect, test } from 'vitest'
import { FISH, LARGE } from '../life/catalogue'
import { advice, ALL, defence, factsOf, known, labelOf, LEARNED, moodOf } from './study'
import { pageOf } from './traits'

test('an animal gives away more the longer it is watched', () => {
  const at = (seconds: number) => (Object.keys(LEARNED) as (keyof typeof LEARNED)[]).filter((line) => known(line, seconds))
  expect(at(0)).toEqual([])
  expect(at(2)).toContain('size')
  expect(at(2)).not.toContain('danger')
  expect(at(7)).toContain('danger')
  expect(at(ALL)).toHaveLength(Object.keys(LEARNED).length)
})

test('every animal in the notebook has a page of its own', () => {
  for (const id of [...Object.keys(FISH), ...Object.keys(LARGE)]) expect(pageOf(id).diet, id).not.toBe('Not yet known')
})

test('a page tells sizes that fit the animal, in the chosen units', () => {
  const shark = pageOf('Tiger shark')
  expect(factsOf(shark, 3.2, 'metric')).toMatchObject({ size: '3.2 m', weight: 'about 390 kg', danger: 'Very dangerous', lifespan: 'about 35 years' })
  expect(factsOf(shark, 3.2, 'imperial').size).toBe('10 ft')
  expect(shark.weight(4.3)).toBeGreaterThan(shark.weight(3.2) * 1.5)
  expect(factsOf(pageOf('convict'), 0.13, 'metric')).toMatchObject({ size: '0.13 m', lifespan: undefined, fears: undefined })
})

test('the swimmer hears what to do about an animal that turns on them, and nothing while it keeps away', () => {
  expect(moodOf({ mood: 'stalk', target: 'me' }, 'me')).toBe('Following you')
  expect(moodOf({ mood: 'stalk', target: 'somebody' }, 'me')).toBe('Hunting')
  expect(defence('charge', 'H')).toContain('press H')
  expect(defence('rest', 'H')).toBe('')
  expect(advice(1, 3)).toContain('Too close')
  expect(advice(10, 3)).toBe('')
})

test('a ray is measured across its wings and a turtle along its shell', () => {
  expect(labelOf(pageOf('Eagle ray'), 'size')).toBe('Width')
  expect(labelOf(pageOf('Green turtle'), 'size')).toBe('Shell length')
  expect(labelOf(pageOf('Tiger shark'), 'size')).toBe('Length')
  expect(labelOf(pageOf('Eagle ray'), 'weight')).toBe('Weight')
})
