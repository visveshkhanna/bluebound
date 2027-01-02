import type { Grid } from '../site'
import { bumps, clamp, mix, seedOf, smooth } from './field'
import type { Nature } from './nature'
import type { Shore } from './shore'

const { abs, max, min, PI } = Math

/** The fine grid is 1600 m by 1500 m, and the wide one four times that. */
const WIDE = 1600
const TALL = 1500
const near = { width: WIDE, height: TALL, cell: 1, x: -799.5, z: -749.5 }
const far = { width: WIDE, height: TALL, cell: 4, x: -3198, z: -2998 }

export interface Lay {
  grid: Grid
  far: Grid
  heights: Float32Array
  wide: Float32Array
  /** Ground as it would be without small rocks on it, anywhere on the map. */
  bare(x: number, z: number): number
  /** How much of the ground is rock or reef, 0 to 1. */
  hard(x: number, z: number): number
  /** Metres from the shore to the edge of the reef, if it has one. */
  crest: number
  /** Height of the back of the beach. */
  berm: number
}

/** Depth over clean sand so far out. Waves shape a beach to about this curve everywhere. */
const dean = (s: number, a: number) => a * s ** (2 / 3)

/** The ground above and below the water. The line of the shore, the hills and far depths are real, and the rest is made up. */
export function layLand(shore: Shore, nature: Nature, report: (share: number) => void = () => {}): Lay {
  const { out, sand, steep, land, depth, body, middle, widest, beach } = shore
  const seed = seedOf(`ground ${middle.latitude.toFixed(4)},${middle.longitude.toFixed(4)}`)
  const [wide, mid, small, fine, tiny] = [1, 2, 3, 4, 5].map((n) => bumps(seed ^ (n * 0x9e37))) as [Noise, Noise, Noise, Noise, Noise]
  const { coral, tide, swell } = nature
  const lake = body === 'lake'
  const berm = lake ? 1.5 : 1.5 + tide * 0.85 + swell.amplitude * 1.9
  const grade = lake ? 0.13 : mix(0.13, 0.085, smooth(0.1, 0.5, swell.amplitude))
  const grain = lake ? 0.16 : mix(0.13, 0.105, smooth(0.1, 0.6, swell.amplitude))
  const crest = coral > 0.45 ? mix(190, 145, smooth(0.2, 0.5, swell.amplitude)) : 0
  const bar = lake ? 0 : clamp(swell.amplitude * 1.1, 0, 0.55)
  // A valley drowned by the sea is deep for how wide it is.
  const trough = min(260, widest * 0.36)
  const real = depth.blur(2, 2)
  const { kelp } = nature

  /** Ground without rocks, and how hard it is. Writes to `at`. */
  const at = { h: 0, hard: 0 }
  const shape = (x: number, z: number) => {
    const d = out.at(x, z)
    // Even under cliffs there is one small bay to land in.
    const bay = smooth(190, 50, Math.hypot(x - beach.x, z - beach.z))
    const b = max(sand.at(x, z), bay)
    if (d > 0) {
      const hill = land.at(x, z)
      const roll = d > 25 ? 0.45 * mid(x / 31, z / 31) + 0.9 * wide(x / 83, z / 83) : 0
      const wander = 1 + 0.22 * wide(x / 70 + 50, z / 70)
      const face = berm * smooth(0, 1, min(1, (d * grade * wander) / (berm * 1.5))) ** 0.8
      const back = berm + 1.5 * smooth(28, 95, d) + 0.25 * mid(x / 17, z / 17) * smooth(18, 40, d)
      const low = d * grade < berm * 1.5 ? min(face, back) : back
      const beach = mix(low, max(back, hill + roll), smooth(45, 150 + min(hill, 250), d))
      const cliff = max(0.15 + min(d, 12) * 0.16, mix(0, max(berm + 1.2, hill + roll), smooth(-3, mix(38, 24, smooth(5, 30, hill)), d)))
      at.h = mix(cliff, beach, b)
      at.hard = (1 - b) * smooth(55, 20, d)
      return
    }
    const s = -d
    // The coarse depths know nothing of the last mile, where they are often a mean of sea and land.
    const given = real.at(x, z)
    const open = max(given, min(9, 3 + s * 0.005))
    const known = smooth(0.5, 5, given)
    const slope = steep.at(x, z)
    const fall = smooth(0.14, 0.4, slope)
    const cap = mix(max(7, mix(min(26, 9 + widest * 0.012), trough, fall)), max(open, 8), known)
    let sandy = min(s * grade, dean(s, grain)) + 0.16 * wide(x / 60, z / 60) * smooth(20, 90, s)
    if (bar) {
      const gap = smooth(-0.15, 0.2, wide(x / 95 + 7, z / 95))
      sandy -= bar * gap * Math.exp(-(((s - 62 - 14 * wide(x / 140, z / 140)) / 17) ** 2)) - 0.35 * bar * Math.exp(-(((s - 34) / 11) ** 2))
    }
    // Rocks fall away faster than sand, down to where sand covers their feet.
    const rocky = min(0.3 + s * 0.2, 2.2 + s * 0.055)
    let deep = mix(max(rocky, sandy), sandy, smooth(0.1, 0.9, b))
    deep = max(deep, fall * (1 - 0.6 * b * smooth(120, 30, s)) * (1 - bay * smooth(75, 30, s)) * min(trough, s * slope * 0.95))
    let hard = (1 - b) * smooth(150, 60, s) * smooth(17, 9, deep)
    // Single reefs of rock on the sand.
    const patch = wide(x / 92 + 31, z / 92) + 0.5 * mid(x / 39, z / 39)
    hard = max(hard, smooth(0.58, 0.8, patch + 0.2 * (1 - b)) * smooth(45, 90, s) * smooth(24, 14, deep))
    if (kelp) hard = max(hard, smooth(-0.1, 0.25, patch) * smooth(75, 120, s) * smooth(430, 330, s) * smooth(19, 14, deep))
    if (crest) {
      const edge = crest * (1 + 0.3 * wide(x / 210 + 3, z / 210) + 0.08 * mid(x / 44, z / 44))
      const inner = edge * 0.58
      // Sand runs out to sea through breaks in the reef.
      const pass = smooth(0.3, 0.55, wide(x / 150 + 90, z / 150 + 11))
      const lagoon = min(s * grade, 1.3 + 1.5 * smooth(20, inner * 0.7, s) + 0.5 * wide(x / 75, z / 75))
      const flat = 1.15 + 0.35 * mid(x / 25, z / 25)
      const past = max(0, s - edge)
      const fore = 1.3 + past * mix(0.1, 0.24, fall) + 9 * smooth(0, 190, past)
      const reef = s < edge ? mix(lagoon, flat, smooth(inner * 0.85, inner, s)) : fore
      const sandy = s < edge ? lagoon + 1.2 * smooth(inner * 0.5, edge, s) : max(lagoon + 1.2, fore + 1.2)
      deep = mix(reef, sandy, pass)
      const heads = smooth(0.3, 0.55, patch) * smooth(35, 70, s)
      hard = max(mix(heads * 0.9, 1, smooth(inner * 0.85, inner, s)) * (1 - pass) * smooth(34, 20, deep), heads * 0.6 * smooth(20, 12, deep))
    }
    // Far out the real depths take over.
    const begin = crest ? crest * 1.3 : 380
    const t = known * smooth(begin, begin + 1500, s)
    deep = mix(min(deep, max(cap, 4)), max(open, 3), t)
    at.h = -deep
    at.hard = hard * smooth(30, 18, deep)
  }

  /** Rocks and heads of coral, in metres over the ground. */
  const rocks = (x: number, z: number, hard: number, h: number) => {
    const ridge = 1 - abs(small(x / 9.3, z / 9.3)) * 1.7
    const knobs = 0.55 * max(0, ridge) + 0.42 * fine(x / 3.7, z / 3.7) + 0.3 * tiny(x / 1.9, z / 1.9)
    const up = hard * (h < 0 ? 1.15 : 0.75) * knobs
    // Nothing that stands in the water breaks the surface away from the shore.
    return h < -0.4 ? min(up, max(0, -h - 0.55 - tide * 0.35)) : up
  }

  const wideHeights = new Float32Array(WIDE * TALL)
  for (let j = 0, a = 0; j < TALL; j++) {
    for (let i = 0; i < WIDE; i++, a++) {
      const x = far.x + i * 4, z = far.z + j * 4
      shape(x, z)
      const rough = at.hard > 0.02 && abs(x) < 2200 ? 0.5 * rocks(x, z, at.hard, at.h) : 0
      wideHeights[a] = at.h + rough
    }
    if (j % 300 === 299) report((0.4 * (j + 1)) / TALL)
  }
  const around = (x: number, z: number) => {
    const u = (x - far.x) / 4, v = (z - far.z) / 4
    const i = Math.floor(u), j = Math.floor(v), a = j * WIDE + i, s = u - i
    const top = wideHeights[a]! + (wideHeights[a + 1]! - wideHeights[a]!) * s
    return top + (wideHeights[a + WIDE]! + (wideHeights[a + WIDE + 1]! - wideHeights[a + WIDE]!) * s - top) * (v - j)
  }
  const heights = new Float32Array(WIDE * TALL)
  for (let j = 0, a = 0; j < TALL; j++) {
    for (let i = 0; i < WIDE; i++, a++) {
      const x = near.x + i, z = near.z + j
      shape(x, z)
      const h = at.h + (at.hard > 0.02 ? rocks(x, z, at.hard, at.h) : 0)
      const rim = min(i, j, WIDE - 1 - i, TALL - 1 - j)
      heights[a] = rim < 40 ? mix(around(x, z), h, smooth(1.5, 40, rim)) : h
    }
    if (j % 300 === 299) report(0.4 + (0.6 * (j + 1)) / TALL)
  }
  return {
    grid: { ...near, base: 0 }, far: { ...far, base: wideHeights.reduce((m, h) => min(m, h), 0) }, heights, wide: wideHeights, crest, berm,
    bare: (x, z) => (shape(x, z), at.h), hard: (x, z) => (shape(x, z), at.hard),
  }
}
type Noise = (x: number, z: number) => number

/** The outline of the land past the far grid: for 720 bearings, at four distances, how high it stands. Radians times 20000. */
export function outline(shore: Shore): Int16Array {
  const { around } = shore
  const line = new Int16Array(4 * 720)
  const bands = [[3100, 9000], [9000, 16000], [16000, 26000], [26000, 41000]] as const
  bands.forEach(([from, to], b) => {
    for (let n = 0; n < 720; n++) {
      const a = (n * PI) / 360
      let high = -1
      for (let d = from; d < to; d += 110) {
        const x = Math.sin(a) * d, z = -Math.cos(a) * d
        let h = around.at(x, z)
        // Faults in the maps are lone peaks with pits beside them. Mountains have high ground around them.
        if (h > 60) {
          let ground = 0
          let pit = 0
          for (let k = 0; k < 8; k++) {
            const [u, v] = [Math.sin((k * PI) / 4), Math.cos((k * PI) / 4)]
            ground += around.at(x + 650 * u, z + 650 * v) / 8
            pit = min(pit, around.at(x + 300 * u, z + 300 * v), around.at(x + 450 * u, z + 450 * v))
          }
          if (pit < -25 && ground < h * 0.2) h = min(h, max(10, ground))
        }
        h -= shore.altitude
        high = max(high, Math.atan2(h - 2 - (d * d) / 2 / 7.4e6, d))
      }
      line[b * 720 + n] = Math.round(high * 20000)
    }
  })
  return line
}
