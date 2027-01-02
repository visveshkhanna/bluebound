import type { BufferAttribute } from 'three/webgpu'

/** Has row `i` sent to the graphics card with the next frame, and not the rows that stayed as they were. */
export function sendRow(a: BufferAttribute, i: number): void {
  const n = a.itemSize
  const at = i * n
  const last = a.updateRanges[a.updateRanges.length - 1]
  if (last && at === last.start + last.count) last.count += n
  else if (!last || at < last.start || at > last.start + last.count) a.addUpdateRange(at, n)
  // While something is out of sight nothing is sent, so its rows add up.
  if (a.updateRanges.length > 4) sendAll(a)
  a.needsUpdate = true
}

export function sendAll(a: BufferAttribute): void {
  a.clearUpdateRanges()
  a.addUpdateRange(0, a.array.length)
  a.needsUpdate = true
}
