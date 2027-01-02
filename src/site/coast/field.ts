const { floor, min, max } = Math

/** A square of numbers about the middle of the map, read in between. */
export class Field {
  readonly data: Float32Array
  constructor(readonly half: number, readonly cell: number, data?: Float32Array) {
    this.size = Math.round((2 * half) / cell) + 1
    this.data = data ?? new Float32Array(this.size ** 2)
  }
  readonly size: number

  static of(half: number, cell: number, value: (x: number, z: number) => number): Field {
    const f = new Field(half, cell)
    for (let j = 0, a = 0; j < f.size; j++) for (let i = 0; i < f.size; i++, a++) f.data[a] = value(i * cell - half, j * cell - half)
    return f
  }

  map(value: (v: number, a: number) => number): Field {
    return new Field(this.half, this.cell, this.data.map(value))
  }

  at(x: number, z: number): number {
    const { size: n, data, half, cell } = this
    const u = min(n - 1.001, max(0, (x + half) / cell))
    const v = min(n - 1.001, max(0, (z + half) / cell))
    const i = floor(u), j = floor(v), a = j * n + i, s = u - i
    const top = data[a]! + (data[a + 1]! - data[a]!) * s
    return top + (data[a + n]! + (data[a + n + 1]! - data[a + n]!) * s - top) * (v - j)
  }

  /** Averages over squares, a few times over, which comes close to a round blur. */
  blur(radius: number, times = 2): Field {
    let from = this.data
    for (let t = 0; t < times; t++) from = across(across(from, this.size, radius), this.size, radius)
    return new Field(this.half, this.cell, from)
  }
}

/** One pass along the rows, with rows and columns changed over on the way out. */
function across(source: Float32Array, n: number, radius: number): Float32Array {
  const out = new Float32Array(source.length)
  const count = 2 * radius + 1
  for (let j = 0; j < n; j++) {
    const row = j * n
    let sum = 0
    for (let i = -radius; i <= radius; i++) sum += source[row + min(n - 1, max(0, i))]!
    for (let i = 0; i < n; i++) {
      out[i * n + j] = sum / count
      sum += source[row + min(n - 1, i + radius + 1)]! - source[row + max(0, i - radius)]!
    }
  }
  return out
}

/** Numbers that look random and are always the same for the same seed. */
export function dice(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function seedOf(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Smooth hills and hollows, one about every `1` across, from -1 to 1. */
export function bumps(seed: number): (x: number, z: number) => number {
  const random = dice(seed)
  const table = Float32Array.from({ length: 4096 }, () => random() * 2 - 1)
  return (x, z) => {
    const i = floor(x), j = floor(z)
    const s = x - i, t = z - j
    const u = s * s * (3 - 2 * s), v = t * t * (3 - 2 * t)
    // Rows lie 1663 apart in the table, so that no two near ones line up.
    const a = i + j * 1663
    const top = table[a & 4095]! + (table[(a + 1) & 4095]! - table[a & 4095]!) * u
    const b = a + 1663
    return top + (table[b & 4095]! + (table[(b + 1) & 4095]! - table[b & 4095]!) * u - top) * v
  }
}

export const smooth = (a: number, b: number, v: number) => {
  const t = min(1, max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (v: number, a: number, b: number) => min(b, max(a, v))
