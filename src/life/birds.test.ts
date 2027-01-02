import { expect, test } from 'vitest'
import { mannerOf, perch, WAYS } from './birds'
import { SMALL } from './catalogue'
import type { Flight } from '../site/site'

const spot = () => ({ x: 0, y: 0, z: 0, yaw: 0, bank: 0 })

test('birds on foot walk from stop to stop without jumping, and stay near home', () => {
  const flight: Flight = { kind: 'sheathbill', x: 10, z: -5, radius: 20, height: 0, count: 6 }
  for (let n = 0; n < flight.count; n++) {
    let stood = 0, walked = 0
    let last = perch(flight, n, 0, spot())
    for (let t = 0.1; t < 300; t += 0.1) {
      const now = perch(flight, n, t, spot())
      const gone = Math.hypot(now.x - last.x, now.z - last.z)
      expect(gone).toBeLessThan(0.12)
      expect(Math.hypot(now.x - flight.x, now.z - flight.z)).toBeLessThan(flight.radius)
      if (gone < 0.001) stood++
      else walked++
      last = now
    }
    expect(stood).toBeGreaterThan(300)
    expect(walked).toBeGreaterThan(300)
  }
})

test('a skua can be on the wing or on its feet, and every named bird has a page', () => {
  const skua = { kind: 'skua', x: 0, z: 0, radius: 20, height: 15, count: 1 } as const
  expect(mannerOf(skua)).toBe('loose')
  expect(mannerOf({ ...skua, ashore: true })).toBe('walk')
  for (const { name } of Object.values(WAYS)) if (name) expect(SMALL).toHaveProperty([name])
})
