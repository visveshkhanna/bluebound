import { expect, test } from 'vitest'
import { HeightGrid } from '../../site/site'
import { FORMS } from './caribbean'
import { Reef, TURF, type Head } from './reef'

const site = new HeightGrid({ width: 2, height: 2, x: 0, z: 0, base: -10, cell: 10 }, new Float32Array(4).fill(-3))

test.each([undefined, 'caribbean'] as const)('colonies keep their forms and groups when a reef cell reloads (%s)', (garden) => {
  const ground = {
    site, reef: { cover: 1, corals: ['#d7af68'], garden },
    brokenAt: () => 1, raisedAt: () => 0.7, sandy: () => false,
  }
  const cell = Reef.populate(ground, 0, 0)
  const colonies = cell.filter((h) => h.shelf && h.kind !== TURF)
  const groups = new Set<Head>()
  const forms = new Map<number, Set<number>>()
  for (const head of colonies) {
    const shelf = head.shelf!
    groups.add(shelf)
    expect(Math.hypot(head.x - shelf.x, head.z - shelf.z)).toBeLessThan(shelf.r)
    expect(head.y).toBeLessThan(shelf.y + shelf.h)
    expect(head.y + head.h).toBeLessThan(0)
    const seen = forms.get(head.kind) ?? new Set<number>()
    seen.add(head.form ?? 0)
    forms.set(head.kind, seen)
  }
  expect(groups.size).toBeLessThan(colonies.length)
  expect([...forms.values()].filter((seen) => seen.size === FORMS).length).toBeGreaterThanOrEqual(2)
  expect(new Set(colonies.map((head) => head.colour)).size).toBeGreaterThan(forms.size)
  expect(Reef.populate(ground, 0, 0)).toEqual(cell)
})
