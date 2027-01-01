import { BufferAttribute } from 'three/webgpu'
import { expect, test } from 'vitest'
import { sendAll, sendRow } from './sent'

const rows = () => new BufferAttribute(new Float32Array(40), 4)
const sent = (a: BufferAttribute) => {
  const all = new Set<number>()
  for (const { start, count } of a.updateRanges) for (let k = start; k < start + count; k++) all.add(k / 4 | 0)
  return [...all].sort((x, y) => x - y)
}

test('only the rows that changed are sent, also where the count starts again', () => {
  const a = rows()
  for (const i of [8, 9, 0, 1, 1]) sendRow(a, i)
  expect(sent(a)).toEqual([0, 1, 8, 9])
  expect(a.updateRanges).toHaveLength(2)
  expect(a.version).toBeGreaterThan(0)
})

test('rows that are never sent do not pile up, and none is forgotten', () => {
  const a = rows()
  for (let k = 0; k < 500; k++) sendRow(a, (k * 3) % 10)
  expect(a.updateRanges.length).toBeLessThan(6)
  expect(sent(a)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  a.clearUpdateRanges()
  sendAll(a)
  expect(sent(a)).toHaveLength(10)
})
