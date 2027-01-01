import { BufferAttribute, MeshBasicMaterial } from 'three/webgpu'
import { expect, test } from 'vitest'
import { Patchwork, type Shape } from './figures'

/** Ten corners, and triangles that are fewer further off. */
const shape = (): Shape => ({
  attributes: { position: new BufferAttribute(new Float32Array(30), 3) },
  lods: [12, 6, 3].map((n) => Uint32Array.from({ length: n }, (_, i) => 1 + (i % 9))),
}) as unknown as Shape

const PARTS = 5
const make = () => new Patchwork(Array.from({ length: PARTS }, (_, row) => ({ row, shape: shape() })), new MeshBasicMaterial())

test('whoever comes, goes or comes closer, everyone is drawn whole and only once', () => {
  const work = make()
  const { geometry } = work.mesh
  const wanted = new Array<number>(PARTS).fill(-1)
  const card = new Uint32Array(geometry.index!.count)
  let sent = 0
  let seed = 3
  const random = (n: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n
  for (let round = 0; round < 400; round++) {
    const part = random(PARTS)
    wanted[part] = random(4) - 1
    work.want(part, wanted[part]!)
    work.commit()
    for (const { start, count } of geometry.index!.updateRanges) {
      card.set(geometry.index!.array.subarray(start, start + count), start)
      sent += count
    }
    geometry.index!.clearUpdateRanges()
    const drawn = new Array<number>(PARTS).fill(0)
    for (const corner of card.subarray(0, geometry.drawRange.count)) if (corner) drawn[Math.floor(corner / 10)]!++
    expect(drawn).toEqual(wanted.map((lod) => (lod < 0 ? 0 : [12, 6, 3][lod])))
    expect(work.mesh.visible).toBe(wanted.some((lod) => lod >= 0))
  }
  expect(sent / 400).toBeLessThan(15)
})
