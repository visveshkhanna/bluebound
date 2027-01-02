import { expect, test } from 'vitest'
import { clearance, FIGURES, figureOf, HEIGHTS, scaleOf } from './builds'
import { createCast } from './cast'

test('a look saved before builds and heights existed stays as it was', () => {
  const { girth, soft, full } = figureOf(undefined)
  for (const sex of ['man', 'woman'] as const) {
    expect(Object.values(girth[sex])).toEqual([1, 1, 1, 1])
    expect(clearance(girth[sex], full)).toBe(0)
  }
  expect(soft).toBe(0)
  expect(scaleOf(undefined)).toBe(1)
  expect(figureOf('gone')).toBe(FIGURES[0])
  expect(scaleOf('gone')).toBe(1)
})

test('builds and heights are told apart', () => {
  for (const list of [FIGURES, HEIGHTS]) expect(new Set(list.map((f) => f.id)).size).toBe(list.length)
  for (const sex of ['man', 'woman'] as const) expect(new Set(FIGURES.map((f) => f.girth[sex].waist * 100 + f.girth[sex].upper)).size).toBe(FIGURES.length)
})

test('a beach holds people of every kind, and the same ones each time', () => {
  for (const seed of [1, 7, 42]) {
    const cast = createCast(seed)
    expect(createCast(seed)).toEqual(cast)
    const bare = cast.filter((m) => !m.dressed && !m.guard)
    expect(bare.some((m) => m.full < 0)).toBe(true)
    expect(bare.some((m) => m.full > 0.35 && m.full < 0.75)).toBe(true)
    expect(bare.some((m) => m.full > 0.8)).toBe(true)
    for (const sex of ['man', 'woman'] as const) {
      const tall = bare.filter((m) => m.sex === sex).map((m) => m.height)
      expect(Math.max(...tall) - Math.min(...tall)).toBeGreaterThan(0.15)
    }
  }
})
