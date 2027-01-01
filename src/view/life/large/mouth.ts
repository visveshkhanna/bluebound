import { BufferAttribute, type BufferGeometry } from 'three/webgpu'

export interface Mouth {
  /** How far a point of the skin lies inside the lower jaw, negative outside it. */
  lower(x: number, y: number, z: number): number
  /** Share with which the jaw carries a point of it, 0 at the hinge. */
  held(z: number): number
  /** The back of the mouth under the palate, and over the tongue. */
  palate: readonly [number, number, number]
  tongue: readonly [number, number, number]
  /** Numbers of the bones that carry the head and the jaw. */
  head: number
  jaw: number
  lining: readonly [number, number, number]
}

/** Cuts a mouth into a closed skin, so that the lower jaw can open on a lined hollow. The geometry needs its skin weights already. */
export function cutMouth(geometry: BufferGeometry, m: Mouth): void {
  const names = ['position', ...Object.keys(geometry.attributes).filter((n) => n !== 'position')]
  const from = names.map((n) => geometry.getAttribute(n) as BufferAttribute)
  const p = from[0]!
  const index = geometry.index!
  /** What is added to each attribute, row by row. */
  const added: number[][] = names.map(() => [])
  let count = p.count
  const read = (n: number, i: number, k: number) => (i < p.count ? from[n]!.getComponent(i, k) : added[n]![(i - p.count) * from[n]!.itemSize + k]!)
  const copy = (i: number, change: Record<string, readonly number[]>) => {
    names.forEach((name, n) => {
      for (let k = 0; k < from[n]!.itemSize; k++) added[n]!.push(change[name]?.[k] ?? read(n, i, k))
    })
    return count++
  }
  const faces: number[] = []
  const inner = Array.from({ length: p.count }, (_, i) => m.lower(p.getX(i), p.getY(i), p.getZ(i)))
  const halves = new Map<number, number>()
  /** The point where an edge crosses the lip. Both its faces share it. */
  const cross = (a: number, b: number) => {
    const [i, j] = a < b ? [a, b] : [b, a]
    const key = i * p.count + j
    let at = halves.get(key)
    if (at === undefined) {
      const t = inner[i]! / (inner[i]! - inner[j]!)
      const near = t < 0.5 ? i : j
      const blend: Record<string, number[]> = {}
      names.forEach((name, n) => {
        if (!name.startsWith('skin')) blend[name] = Array.from({ length: from[n]!.itemSize }, (_, k) => read(n, i, k) * (1 - t) + read(n, j, k) * t)
      })
      halves.set(key, (at = copy(near, blend)))
    }
    return at
  }
  for (let f = 0; f < index.count; f += 3) {
    const [a, b, c] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)]
    const ins = [a, b, c].map((i) => inner[i]! > 0)
    const odd = ins[0] === ins[1] ? (ins[1] === ins[2] ? -1 : 2) : ins[0] === ins[2] ? 1 : 0
    if (odd < 0) {
      faces.push(a, b, c)
      continue
    }
    const [tip, s, t] = [[a, b, c], [b, c, a], [c, a, b]][odd]!
    const u = cross(tip!, s!)
    const v = cross(tip!, t!)
    faces.push(tip!, u, v, u, s!, t!, u, t!, v)
  }
  const mid = (f: number, k: number) => (read(0, faces[f]!, k) + read(0, faces[f + 1]!, k) + read(0, faces[f + 2]!, k)) / 3
  const low: number[] = []
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let f = 0; f < faces.length; f += 3) {
    if (m.lower(mid(f, 0), mid(f, 1), mid(f, 2)) <= 0) continue
    low.push(f)
    for (let c = 0; c < 9; c++) {
      const k = c % 3
      const v = read(0, faces[f + Math.floor(c / 3)]!, k)
      box[k] = Math.min(box[k]!, v)
      box[k + 3] = Math.max(box[k + 3]!, v)
    }
  }
  if (!low.length) return
  const fine = 1e4 / (box[5]! - box[2]!)
  /** Points that differ only in their shading count as one along the cut. */
  const spot = (i: number) => `${Math.round(read(0, i, 0) * fine)},${Math.round(read(0, i, 1) * fine)},${Math.round(read(0, i, 2) * fine)}`
  const among = new Set(low)
  const edges = new Map<string, [number, number]>()
  const note = (f: number, to: Map<string, [number, number]>) => {
    for (let k = 0; k < 3; k++) {
      const a = faces[f + k]!
      const b = faces[f + ((k + 1) % 3)]!
      to.set(`${spot(a)}|${spot(b)}`, [a, b])
    }
  }
  for (let f = 0; f < faces.length; f += 3) {
    if (among.has(f)) continue
    let near = true
    for (let k = 0; k < 3 && near; k++) {
      const pad = 0.1 * (box[5]! - box[2]!)
      near = mid(f, k) > box[k]! - pad && mid(f, k) < box[k + 3]! + pad
    }
    if (near) note(f, edges)
  }
  const moved = new Map<number, number>()
  const jaws = new Map<string, [number, number]>()
  for (const f of low) {
    for (let k = f; k < f + 3; k++) {
      const i = faces[k]!
      if (!moved.has(i)) {
        const held = m.held(read(0, i, 2))
        moved.set(i, copy(i, { skinIndex: [m.head, m.jaw, 0, 0], skinWeight: [1 - held, held, 0, 0] }))
      }
      faces[k] = moved.get(i)!
    }
    note(f, jaws)
  }
  const color = [...m.lining, 1]
  const down = [0, -1, 0]
  const up = [0, 1, 0]
  const palate = copy(0, { color, position: m.palate, normal: down, skinIndex: [m.head, 0, 0, 0], skinWeight: [1, 0, 0, 0] })
  const tongue = copy(0, { color, position: m.tongue, normal: up, skinIndex: [m.head, m.jaw, 0, 0], skinWeight: [0.5, 0.5, 0, 0] })
  // Where the two parts met, each now gets a wall that runs back into the throat.
  for (const [key, [a, b]] of jaws) {
    const [s, t] = key.split('|')
    const other = edges.get(`${t}|${s}`)
    if (!other) continue
    faces.push(copy(b, { color, normal: up }), copy(a, { color, normal: up }), tongue)
    faces.push(copy(other[1], { color, normal: down }), copy(other[0], { color, normal: down }), palate)
  }
  names.forEach((name, n) => {
    const { itemSize } = from[n]!
    const array = new (name === 'skinIndex' ? Uint16Array : Float32Array)(count * itemSize)
    for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) array[i * itemSize + k] = read(n, i, k)
    geometry.setAttribute(name, new BufferAttribute(array, itemSize))
  })
  geometry.setIndex(faces)
}
