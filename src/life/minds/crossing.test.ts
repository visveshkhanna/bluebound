import { expect, test } from 'vitest'
import { bay, day } from './fixture'

test.each(['Green turtle', 'Eagle ray'] as const)('%s approaches from beyond sight, passes the swimmer and leaves', species => {
  const { world, live, herd, float } = bay(day('hanauma-bay'))
  const s = float(35, -0.2, 35)
  const a = herd.pass(world, species, s.position, -Math.PI / 2, 2, 1)!
  const away = () => Math.hypot(a.position.x - s.position.x, a.position.z - s.position.z)
  expect(away()).toBeGreaterThan(45)
  expect(herd.pass(world, species, s.position, 0, 2, -1)).toBeUndefined()
  let closest = Infinity, depth = 0
  live(40, () => {
    s.position.x += 2 / 60
    if (away() < closest) {
      closest = away()
      depth = -a.position.y
    }
  })
  expect(closest).toBeLessThan(12)
  if (species === 'Green turtle') expect(a.breathed).toBeDefined()
  else expect(depth).toBeGreaterThan(2)
  s.position.x += 200
  live(1)
  expect(herd.find(a.id)).toBeUndefined()
})

test('no eagle ray visits the Caribbean and no green turtle visits La Jolla', () => {
  for (const site of ['trunk-bay', 'la-jolla']) {
    const { world, herd } = bay(day(site))
    expect(herd.pass(world, site === 'trunk-bay' ? 'Eagle ray' : 'Green turtle', { x: 0, z: 0 }, 0, 2, 1)).toBeUndefined()
  }
})
