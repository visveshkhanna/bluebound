import { BONE, BONES, type BoneName } from '../view/character/skeleton'
import type { Shape } from './figures'
import type { Sex } from './manner'

/** Metres that the step towards a heavy body spans. */
export const BUILD_REACH = 0.11
/** What positions in a shape are divided by, and the height they are measured from. */
const SPAN = 1.2
const MIDDLE = 0.95

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** Rises from `a` to `b`, then falls from `c` to `d`. */
const hump = (a: number, b: number, c: number, d: number, v: number) => smooth(a, b, v) * smooth(d, c, v)
const ARM = BONES.map(([name]) => Number(/^(cap|arm|fore|twist|hand|thumb|fing|tips)/.test(name)))
const LEG = BONES.map(([name]) => Number(/^(hip|thigh|shin|foot|toes)[RL]$/.test(name)))

/** Metres that a heavy body stands out beyond the modelled one, by place. The same as in scripts/people/muscle.mjs. */
const FULL = {
  man: { belly: 0.085, flank: 0.034, hip: 0.012, seat: 0.016, back: 0.014, chest: 0.02, thigh: 0.02, calf: 0.006, arm: 0.014, fore: 0.006, middle: -0.02 },
  woman: { belly: 0.052, flank: 0.03, hip: 0.03, seat: 0.03, back: 0.011, chest: 0.016, thigh: 0.032, calf: 0.009, arm: 0.018, fore: 0.006, middle: 0.02 },
} as const

/** Height that a heavier shape ends at, which is well below any part of a smile. The picture of a head reaches down to the chest. */
export const shoulders = (joints: readonly number[]): number => joints[BONE.spine * 3 + 1]! + ((1.425 - 1.015) * (joints[BONE.armR * 3 + 1]! - joints[BONE.spine * 3 + 1]!)) / 0.413

/**
 * Writes the step of each point of a body towards a heavy one into the shape's spare numbers, as the
 * crowd's bodies come with. Points above the shoulders keep the smile they have there.
 */
export function fuller({ attributes, lods }: Shape, joints: readonly number[], sex: Sex): void {
  const { position, normal, bones, weights, marks, morph } = attributes
  const n = position!.count
  const k = FULL[sex]
  const from = position!.array, skin = marks!.array, step = morph!.array
  const rest = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) rest[i * 3 + c] = (from[i * 4 + c]! / 32767) * SPAN + (c === 1 ? MIDDLE : 0)
  const level = (y: number) => 1.015 + ((y - joints[BONE.spine * 3 + 1]!) * 0.413) / (joints[BONE.armR * 3 + 1]! - joints[BONE.spine * 3 + 1]!)
  const heavy = rest.slice()
  const above = shoulders(joints)
  for (let i = 0; i < n; i++) {
    if (rest[i * 3 + 1]! > above) continue
    const x = rest[i * 3]!, z = rest[i * 3 + 2]!, y = level(rest[i * 3 + 1]!)
    const share = (of: readonly number[]) => [0, 1, 2, 3].reduce((sum, b) => sum + of[bones!.array[i * 4 + b]!]! * weights!.array[i * 4 + b]!, 0) / 255
    const arm = smooth(0.1, 0.9, share(ARM)), leg = share(LEG), ax = Math.abs(x)
    const r = Math.hypot(x, z - k.middle) + 1e-6, ahead = -(z - k.middle) / r, aside = ax / r
    const round = (k.belly * hump(0.9, 1.07, 1.1, 1.3, y) * smooth(-0.3, 1, ahead)
      + k.flank * hump(0.9, 1.03, 1.1, 1.3, y) * smooth(0.25, 0.9, aside)
      + k.hip * hump(0.76, 0.87, 0.94, 1.05, y) * smooth(0.25, 0.9, aside)
      + k.seat * hump(0.76, 0.86, 0.91, 1.02, y) * smooth(0.1, 0.9, -ahead)
      + k.back * hump(0.95, 1.08, 1.3, 1.42, y) * smooth(0.1, 0.9, -ahead)
      + k.chest * hump(1.17, 1.27, 1.31, 1.42, y) * smooth(0.2, 0.8, ahead) * hump(0, 0.05, 0.12, 0.18, ax)) * (1 - arm)
    const d = [(x / r) * round, 0, ((z - k.middle) / r) * round]
    const s = x > 0 ? 'R' : 'L'
    for (const [top, end, size, w, a, b, c, e] of [
      ['thigh', 'shin', k.thigh, leg, -0.1, 0.2, 0.5, 1.1], ['shin', 'foot', k.calf, leg, -0.1, 0.25, 0.5, 0.9],
      ['arm', 'fore', k.arm, arm, -0.15, 0.3, 0.6, 1.15], ['fore', 'hand', k.fore, arm, -0.1, 0.2, 0.5, 0.95],
    ] as const) {
      if (!w) continue
      const A = BONE[`${top}${s}` as BoneName] * 3, B = BONE[`${end}${s}` as BoneName] * 3
      const line = [0, 1, 2].map((m) => joints[B + m]! - joints[A + m]!), to = [0, 1, 2].map((m) => rest[i * 3 + m]! - joints[A + m]!)
      const t = (line[0]! * to[0]! + line[1]! * to[1]! + line[2]! * to[2]!) / (line[0]! ** 2 + line[1]! ** 2 + line[2]! ** 2)
      const out = to.map((v, m) => v - line[m]! * t), far = Math.hypot(...out) || 1
      // Thighs already touch on the inside.
      const inward = top === 'thigh' ? 1 - 0.65 * smooth(0, 0.8, (-out[0]! / far) * Math.sign(x)) : 1
      const much = size * w * hump(a, b, c, e, t) * inward
      for (let m = 0; m < 3; m++) d[m]! += (out[m]! / far) * much
    }
    for (let c = 0; c < 3; c++) {
      heavy[i * 3 + c]! += d[c]!
      step[i * 4 + c] = Math.round(Math.max(-1, Math.min(1, d[c]! / BUILD_REACH)) * 127)
    }
  }
  const faces = lods[0]!
  const same = welded(rest)
  const before = normals(rest, faces, same), after = normals(heavy, faces, same)
  const byte = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127)
  for (let i = 0; i < n; i++) {
    if (rest[i * 3 + 1]! > above) continue
    const a = same[i]! * 3
    const [x, y, z] = [0, 1, 2].map((c) => after[a + c]! - before[a + c]!) as [number, number, number]
    skin[i * 4 + 1] = Math.round((x * 0.5 + 0.5) * 255)
    normal!.array[i * 4 + 3] = byte(y)
    step[i * 4 + 3] = byte(z)
  }
  for (const changed of [normal, marks, morph]) changed!.needsUpdate = true
}

/** For each point, the first that lies in the same place, so that seams of the picture do not show. */
function welded(points: Float32Array): Uint16Array {
  const first = new Map<string, number>()
  return Uint16Array.from({ length: points.length / 3 }, (_, i) => {
    const key = `${Math.round(points[i * 3]! * 1e4)},${Math.round(points[i * 3 + 1]! * 1e4)},${Math.round(points[i * 3 + 2]! * 1e4)}`
    if (!first.has(key)) first.set(key, i)
    return first.get(key)!
  })
}

function normals(p: Float32Array, faces: ArrayLike<number>, same: Uint16Array): Float32Array {
  const out = new Float32Array(p.length)
  for (let t = 0; t < faces.length; t += 3) {
    const [a, b, c] = [same[faces[t]!]! * 3, same[faces[t + 1]!]! * 3, same[faces[t + 2]!]! * 3]
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
    for (const at of [a, b, c]) (out[at]! += x, out[at + 1]! += y, out[at + 2]! += z)
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1
    for (let c = 0; c < 3; c++) out[i + c]! /= l
  }
  return out
}
