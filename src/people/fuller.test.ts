import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { loadShape, type MeshInfo } from './figures'
import { BUILD_REACH, fuller, shoulders } from './fuller'
import { openPack } from './pack'

test.each(['man', 'woman'] as const)('the %s grows at the belly and keeps the smile', async (sex) => {
  const pack = await openPack<{ joints: number[]; mesh: MeshInfo }>(`data:application/octet-stream;base64,${readFileSync(`public/people/${sex}.bin`).toString('base64')}`)
  const shape = await loadShape(pack, pack.head.mesh)
  const { position, morph } = shape.attributes
  const before = morph!.array.slice()
  fuller(shape, pack.head.joints, sex)
  const top = shoulders(pack.head.joints)
  let belly = 0
  let smile = 0
  for (let i = 0; i < position!.count; i++) {
    const y = (position!.array[i * 4 + 1]! / 32767) * 1.2 + 0.95
    if (y > top) {
      for (let c = 0; c < 4; c++) expect(morph!.array[i * 4 + c]).toBe(before[i * 4 + c])
      smile = Math.max(smile, Math.abs(before[i * 4 + 1]!))
      continue
    }
    // Nothing of a smile may be lost below.
    expect(Math.hypot(before[i * 4]!, before[i * 4 + 1]!, before[i * 4 + 2]!)).toBeLessThan(4)
    belly = Math.max(belly, (-morph!.array[i * 4 + 2]! / 127) * BUILD_REACH)
  }
  expect(smile).toBeGreaterThan(20)
  expect(belly).toBeGreaterThan(sex === 'man' ? 0.06 : 0.035)
})
