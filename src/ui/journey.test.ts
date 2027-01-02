import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Journey, STAY } from './journey'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

test('every place is seen before any comes again, and never the same twice in a row', async () => {
  const seen: string[] = []
  const journey = new Journey(['a', 'b', 'c', 'd'], async (p) => void seen.push(p))
  void journey.start()
  await vi.advanceTimersByTimeAsync(STAY * 11.5)
  journey.stop()
  expect(seen).toHaveLength(12)
  expect(new Set(seen.slice(0, 4)).size).toBe(4)
  for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1])
})

test('places without a picture to be had are passed over at once, and it gives up if there are none', async () => {
  const seen: string[] = []
  const some = new Journey(['a', 'b', 'c'], async (p) => {
    if (p !== 'b') throw Error('offline')
    seen.push(p)
  }, () => 0)
  void some.start()
  await vi.advanceTimersByTimeAsync(10)
  expect(seen).toEqual(['b'])
  some.stop()
  const tried = vi.fn(() => Promise.reject(Error('offline')))
  await new Journey(['a', 'b', 'c'], tried).start()
  expect(tried).toHaveBeenCalledTimes(3)
})

test('nothing more is shown once the place is ready, even if a picture was on its way', async () => {
  let arrive = () => {}
  const shown: string[] = []
  const journey = new Journey(['a', 'b'], async (p, going) => {
    await new Promise<void>((done) => (arrive = done))
    if (going()) shown.push(p)
  })
  void journey.start()
  journey.stop()
  arrive()
  await vi.advanceTimersByTimeAsync(STAY * 3)
  expect(shown).toEqual([])
})
