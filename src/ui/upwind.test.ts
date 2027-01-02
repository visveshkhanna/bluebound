import { expect, it } from 'vitest'
import { Upwind } from './sail'

it('teaches once per buoy and calls for a tack when the opposite course gains ground', () => {
  const coach = new Upwind()
  const aim = (angle: number) => coach.steer('one', angle, 1, -1)
  expect(aim(0.9)).toBeUndefined()
  expect(aim(0.25)).toMatchObject({ explain: true, turn: 0, side: 1 })
  expect(aim(-0.3)).toMatchObject({ explain: false, tack: false })
  expect(aim(-0.56)).toMatchObject({ tack: true, turn: -1 })
  expect(coach.steer('one', -0.6, -1, 1)).toMatchObject({ tack: false, turn: 0 })
  expect(aim(-1)).toBeUndefined()
  expect(aim(0.1)?.explain).toBe(false)
  expect(coach.steer('two', -3, 3, 0)?.explain).toBe(true)
})
