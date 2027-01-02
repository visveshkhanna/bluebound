import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { facing, Tilt } from './tilt'

let hear: ((e: unknown) => void) | undefined
const page = (sensor: object | undefined) => ({
  DeviceOrientationEvent: sensor, addEventListener: (_: string, f: never) => (hear = f), removeEventListener: () => (hear = undefined),
}) as never
const turn = (alpha: number, beta: number, gamma: number | null) => hear?.({ alpha, beta, gamma })
const all = (t: Tilt) => {
  const sum = { yaw: 0, pitch: 0 }
  for (let i = 0; i < 60; i++) {
    const { yaw, pitch } = t.take(1 / 60)
    sum.yaw += yaw
    sum.pitch += pitch
  }
  return sum
}
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

test('an upright screen looks level, whichever way up it is held', () => {
  expect(facing(0, 90, 0)).toMatchObject({ yaw: expect.closeTo(0), pitch: expect.closeTo(0) })
  expect(facing(90, 90, 0).yaw).toBeCloseTo(Math.PI / 2)
  expect(facing(0, 110, 0).pitch).toBeCloseTo((20 * Math.PI) / 180)
  // On its side.
  expect(facing(0, 0, -90).pitch).toBeCloseTo(0)
  expect(facing(0, 0, -70).pitch).toBeCloseTo((-20 * Math.PI) / 180)
})

test('only turning counts, and not how it was held to begin with', async () => {
  const tilt = new Tilt(page({}))
  const started = tilt.start()
  await Promise.resolve()
  turn(40, 60, 0)
  expect(await started).toBe('on')
  expect(all(tilt)).toEqual({ yaw: 0, pitch: 0 })
  turn(50, 65, 0)
  expect(all(tilt).yaw).toBeCloseTo((10 * Math.PI) / 180, 2)
  tilt.rest()
  turn(90, 30, 0)
  expect(all(tilt)).toEqual({ yaw: 0, pitch: 0 })
})

test('north passes without a spin, and a jump is ignored', async () => {
  const tilt = new Tilt(page({}))
  const started = tilt.start()
  await Promise.resolve()
  turn(355, 90, 0)
  await started
  turn(5, 90, 0)
  expect(all(tilt).yaw).toBeCloseTo((10 * Math.PI) / 180, 2)
  turn(120, 90, 0)
  expect(all(tilt).yaw).toBeCloseTo(0)
})

test('without a sensor, or without leave, nothing happens', async () => {
  expect(await new Tilt(page(undefined)).start()).toBe('missing')
  expect(await new Tilt(page({ requestPermission: async () => 'denied' })).start()).toBe('denied')
  const empty = new Tilt(page({}))
  const started = empty.start()
  await Promise.resolve()
  turn(0, 0, null)
  await vi.advanceTimersByTimeAsync(1600)
  expect(await started).toBe('missing')
  expect(empty.on).toBe(false)
  expect(hear).toBeUndefined()
})
