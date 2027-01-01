/**
 * A pose is a flat list of numbers, so any two can be mixed. Hands and feet are targets that the
 * rig reaches with inverse kinematics, which keeps every mixture anatomically valid.
 *
 * Distances are metres on a 1.8 m body. X points to that limb's own side, Y towards the head,
 * Z towards the back. Hands are measured from the shoulder, feet from the hip. `curl` closes the
 * fingers, from 0 for a flat hand.
 */
const LIMB = [
  'handX', 'handY', 'handZ', 'elbowX', 'elbowY', 'elbowZ', 'wrist', 'palm', 'curl',
  'footX', 'footY', 'footZ', 'kneeX', 'kneeY', 'toe', 'level',
] as const
const TRUNK = ['rise', 'lean', 'roll', 'pike', 'flex', 'twist', 'bend', 'nod', 'turn'] as const

export type LimbChannel = (typeof LIMB)[number]
export type TrunkChannel = (typeof TRUNK)[number]
export type Limb = Record<LimbChannel, number>

export interface Pose {
  /**
   * rise: metres the body lifts. lean: forward tilt. roll: about the long axis, right side up is
   * negative. pike: bend at the hips. flex: spine curls forward. twist: chest turns left.
   * nod: head tips down. turn: head turns left.
   */
  trunk: Record<TrunkChannel, number>
  right: Limb
  left: Limb
}

const zeros = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>

const REST: Limb = {
  ...zeros(LIMB),
  handX: 0.05,
  handY: -0.535,
  handZ: -0.05,
  elbowX: 0.25,
  elbowZ: 1,
  curl: 0.35,
  footY: -0.838,
  level: 1,
}

export const createPose = (): Pose => ({ trunk: zeros(TRUNK), right: { ...REST }, left: { ...REST } })

export function rest(pose: Pose): void {
  for (const k of TRUNK) pose.trunk[k] = 0
  Object.assign(pose.right, REST)
  Object.assign(pose.left, REST)
}

/** Moves `pose` towards `other` by `t`. */
export function mixPose(pose: Pose, other: Pose, t: number): void {
  if (t <= 0) return
  for (const k of TRUNK) pose.trunk[k] += (other.trunk[k] - pose.trunk[k]) * t
  for (const k of LIMB) {
    pose.right[k] += (other.right[k] - pose.right[k]) * t
    pose.left[k] += (other.left[k] - pose.left[k]) * t
  }
}

/** Rows of [phase, ...values], phase rising from 0 to below 1. */
export type Track = readonly (readonly number[])[]

/** Samples a looping track with Catmull-Rom through uneven keys. */
export function sample(track: Track, phase: number, out: number[]): number[] {
  const n = track.length
  const p = phase - Math.floor(phase)
  let i = n - 1
  while (i > 0 && track[i]![0]! > p) i--
  if (track[0]![0]! > p) i = -1
  const key = (k: number) => track[((k % n) + n) % n]!
  const time = (k: number) => key(k)[0]! + Math.floor(k / n)
  const [t0, t1, t2, t3] = [time(i - 1), time(i), time(i + 1), time(i + 2)]
  const [a, b, c, d] = [key(i - 1), key(i), key(i + 1), key(i + 2)]
  const span = t2 - t1
  const u = (p - t1) / span
  const u2 = u * u
  const u3 = u2 * u
  for (let v = 1; v < b.length; v++) {
    const m1 = ((c[v]! - a[v]!) / (t2 - t0)) * span
    const m2 = ((d[v]! - b[v]!) / (t3 - t1)) * span
    out[v - 1] =
      (2 * u3 - 3 * u2 + 1) * b[v]! + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * c[v]! + (u3 - u2) * m2
  }
  return out
}
