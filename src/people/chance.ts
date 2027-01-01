/** Repeatable random numbers. `state` is all there is to save. */
export class Chance {
  constructor(public state: number) {}

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  between(a: number, b: number): number {
    return a + (b - a) * this.next()
  }

  pick<T>(from: readonly T[]): T {
    return from[Math.floor(this.next() * from.length)]!
  }

  /** Picks a key in proportion to its weight. */
  weigh<K extends string>(weights: Readonly<Record<K, number>>): K {
    const keys = Object.keys(weights) as K[]
    let left = this.next() * keys.reduce((sum, k) => sum + Math.max(0, weights[k]), 0)
    for (const k of keys) {
      left -= Math.max(0, weights[k])
      if (left < 0) return k
    }
    return keys[0]!
  }
}
