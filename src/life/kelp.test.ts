import { describe, expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { Ground } from '../view/ground'
import { growKelp } from './kelp'

describe.each(DAYS.filter((day) => day.info.kelp))('kelp at $label', ({ info, site }) => {
  const ground = new Ground(site.terrain, info)
  const plants = growKelp(info.kelp!, ground)

  test('a forest stands on rock, in water of the depth it grows in', () => {
    expect(plants.length).toBeGreaterThan(1500)
    for (const { x, y, z } of plants) {
      expect(y).toBe(site.terrain.heightAt(x, z))
      expect(-y).toBeGreaterThan(info.kelp!.depth[0])
      expect(-y).toBeLessThan(info.kelp!.depth[1])
      expect(ground.brokenAt(x, z)).toBeGreaterThan(0.3)
    }
  })

  test('it is always the same forest, and leaves the boats and the ways in clear', () => {
    expect(growKelp(info.kelp!, ground)).toEqual(plants)
    for (const at of [...(info.moorings ?? []), ...info.entries])
      for (const p of plants) expect(Math.hypot(p.x - at.x, p.z - at.z)).toBeGreaterThan(15)
  })
})
