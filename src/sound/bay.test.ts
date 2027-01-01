import { expect, it } from 'vitest'
import { crossed, handEntry } from './bay'

it('counts a wrapped contact exactly once', () => {
  expect(crossed(0.98, 0, 0)).toBe(true)
  expect(crossed(0, 0.02, 0)).toBe(false)
  expect(crossed(0.9, 0.04, 0.95)).toBe(true)
  expect(crossed(0.9, 0.04, 0.5)).toBe(false)
})

it('places alternating crawl entries and one breaststroke reach per cycle', () => {
  const phases = Array.from({ length: 100 }, (_, i) => (i + 1) / 100)
  const hits = (stroke: 'freestyle' | 'breaststroke') =>
    phases.filter((p, i) => handEntry(i / 100, p, stroke))
  expect(hits('freestyle')).toEqual([0.16, 0.66])
  expect(hits('breaststroke')).toEqual([0.32])
})
