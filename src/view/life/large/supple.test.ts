import { expect, test } from 'vitest'
import { loft, mirrored, seal, type Ring } from './supple'

const rings: Ring[] = [[0.5, 0, 0.02, 0.02, 0.02], [0.2, 0, 0.1, 0.1, 0.1], [-0.2, 0, 0.1, 0.1, 0.1], [-0.5, 0, 0.02, 0.02, 0.02]]
const still = () => [0, 0, 0, 0] as const

test('skin faces outwards, whichever way a shape is laid out', () => {
  for (const shape of [loft(rings, 12, 2, still), loft([...rings].reverse(), 12, 2, still), mirrored(loft(rings, 12, 2, still))]) {
    const g = seal([shape])
    const p = g.getAttribute('position'), n = g.getAttribute('normal')
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getZ(i)) > 0.3) continue
      expect(p.getX(i) * n.getX(i) + p.getY(i) * n.getY(i)).toBeGreaterThan(0)
    }
  }
})
