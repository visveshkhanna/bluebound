import { afterEach, expect, test, vi } from 'vitest'
import { leaveFor, takeTrip } from './visit'

afterEach(() => vi.unstubAllGlobals())

test('a journey carries its plan to the next page once', () => {
  const kept = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) })
  const plan = { site: 'waimea-bay', entry: 'beach', activity: 'swim', sea: 1, hour: 17, sky: 0 } as Parameters<typeof leaveFor>[0]
  leaveFor(plan)
  expect(takeTrip()).toEqual(plan)
  expect(takeTrip()).toBeUndefined()
})

test('travel still works where nothing may be stored', () => {
  vi.stubGlobal('sessionStorage', { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') }, removeItem() {} })
  expect(() => leaveFor({ site: 'la-jolla' } as Parameters<typeof leaveFor>[0])).not.toThrow()
  expect(takeTrip()).toBeUndefined()
})
