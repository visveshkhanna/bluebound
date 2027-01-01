import { BONE, BONE_COUNT, PARENT } from './skeleton'

type Numbers = Float32Array | number[]

/** q = a * b, quaternions at offsets. Safe when `out` is `a` or `b`. */
export function mul(a: Numbers, i: number, b: Numbers, j: number, out: Numbers, k: number): void {
  const ax = a[i]!, ay = a[i + 1]!, az = a[i + 2]!, aw = a[i + 3]!
  const bx = b[j]!, by = b[j + 1]!, bz = b[j + 2]!, bw = b[j + 3]!
  out[k] = aw * bx + ax * bw + ay * bz - az * by
  out[k + 1] = aw * by - ax * bz + ay * bw + az * bx
  out[k + 2] = aw * bz + ax * by - ay * bx + az * bw
  out[k + 3] = aw * bw - ax * bx - ay * by - az * bz
}

/** Moves quaternion `a` towards `b` by `t`, the short way round. */
export function blend(a: Numbers, i: number, b: Numbers, j: number, t: number): void {
  const dot = a[i]! * b[j]! + a[i + 1]! * b[j + 1]! + a[i + 2]! * b[j + 2]! + a[i + 3]! * b[j + 3]!
  const u = dot < 0 ? -t : t
  const s = 1 - t
  const x = a[i]! * s + b[j]! * u
  const y = a[i + 1]! * s + b[j + 1]! * u
  const z = a[i + 2]! * s + b[j + 2]! * u
  const w = a[i + 3]! * s + b[j + 3]! * u
  const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w || 1)
  a[i] = x * l
  a[i + 1] = y * l
  a[i + 2] = z * l
  a[i + 3] = w * l
}

/** Turns the vector x, y, z by the quaternion at `i`, adding the result into `out`. */
export function turnAdd(q: Numbers, i: number, x: number, y: number, z: number, out: Numbers, o: number): void {
  const qx = q[i]!, qy = q[i + 1]!, qz = q[i + 2]!, qw = q[i + 3]!
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  out[o] = out[o]! + x + qw * tx + qy * tz - qz * ty
  out[o + 1] = out[o + 1]! + y + qw * ty + qz * tx - qx * tz
  out[o + 2] = out[o + 2]! + z + qw * tz + qx * ty - qy * tx
}

export const identity = (q: Numbers): void => {
  for (let i = 0; i < q.length; i++) q[i] = i % 4 === 3 ? 1 : 0
}

/** Share of a limb's roll taken by the bone that spreads it, and the limb bone it copies. */
const SPREAD = [
  ['capR', 'armR', 'clavR', 0.35], ['capL', 'armL', 'clavL', 0.35],
  ['twistR', 'handR', 'foreR', 0.6], ['twistL', 'handL', 'foreL', 0.6],
  ['hipR', 'thighR', 'hips', 0.3], ['hipL', 'thighL', 'hips', 0.3],
] as const

/** Joint positions of one kind of body, as modelled, measured from the middle of the torso. */
export class Build {
  readonly at: Float32Array
  /** From the soles to the middle of the torso, standing. */
  readonly pivot: number
  readonly arm: readonly [number, number]
  readonly leg: readonly [number, number]
  readonly ankle: number

  constructor(
    joints: readonly number[],
    /** Standing height in metres. */
    readonly height: number,
  ) {
    this.pivot = joints[BONE.hips * 3 + 1]! + 0.205
    this.at = Float32Array.from(joints, (v, i) => (i % 3 === 1 ? v - this.pivot : v))
    const far = (a: number, b: number) =>
      Math.hypot(...[0, 1, 2].map((k) => this.at[a * 3 + k]! - this.at[b * 3 + k]!))
    this.arm = [far(BONE.armR, BONE.foreR), far(BONE.foreR, BONE.handR)]
    this.leg = [far(BONE.thighR, BONE.shinR), far(BONE.shinR, BONE.footR)]
    this.ankle = joints[BONE.footR * 3 + 1]!
  }
}

/** How a body is held right now, and where that puts each bone. */
export class Posture {
  /** Turn of each bone from its parent. */
  readonly local = new Float32Array(BONE_COUNT * 4)
  /** Turn of each bone within the body. */
  readonly turn = new Float32Array(BONE_COUNT * 4)
  /** Position of each joint within the body. */
  readonly at = new Float32Array(BONE_COUNT * 3)
  /** Movement of the hips from where they stand. */
  readonly shift = [0, 0, 0]

  constructor(readonly build: Build) {
    identity(this.local)
  }

  copy(from: Posture): void {
    this.local.set(from.local)
    for (let k = 0; k < 3; k++) this.shift[k] = from.shift[k]!
  }

  /** Moves towards another posture. `from` and `to` limit it to a run of bones. */
  mix(other: Posture, t: number, from = 0, to: number = BONE_COUNT): void {
    if (t <= 0) return
    for (let b = from; b < to; b++) blend(this.local, b * 4, other.local, b * 4, t)
    if (from === 0) for (let k = 0; k < 3; k++) this.shift[k]! += (other.shift[k]! - this.shift[k]!) * t
  }

  /** Lets no bone from `from` to `to` turn more than `most` away from `last`, which then follows. */
  pace(last: Float32Array, most: number, from: number, to: number): void {
    const { local } = this
    for (let b = from; b < to; b++) {
      const i = b * 4
      const dot = Math.abs(local[i]! * last[i]! + local[i + 1]! * last[i + 1]! + local[i + 2]! * last[i + 2]! + local[i + 3]! * last[i + 3]!)
      const angle = 2 * Math.acos(Math.min(1, dot))
      if (angle > most) blend(local, i, last, i, 1 - most / angle)
    }
    last.set(local)
  }

  solve(from = 0): void {
    for (let b = from; b < BONE_COUNT; b++) this.solveBone(b)
  }

  solveBone(b: number): void {
    const { local, turn, at, build, shift } = this
    const p = PARENT[b]!
    if (p < 0) {
      for (let k = 0; k < 4; k++) turn[k] = local[k]!
      for (let k = 0; k < 3; k++) at[k] = build.at[k]! + shift[k]!
      return
    }
    mul(turn, p * 4, local, b * 4, turn, b * 4)
    const rest = build.at
    for (let k = 0; k < 3; k++) at[b * 3 + k] = at[p * 3 + k]!
    turnAdd(turn, p * 4, rest[b * 3]! - rest[p * 3]!, rest[b * 3 + 1]! - rest[p * 3 + 1]!, rest[b * 3 + 2]! - rest[p * 3 + 2]!, at, b * 3)
  }

  /** Shares the roll of each limb along its length, so that skin does not wring at a joint. */
  spread(): void {
    const { local, build } = this
    for (const [bone, limb, parent, share] of SPREAD) {
      const from = BONE[bone] * 4
      const l = BONE[limb] * 4
      const wrist = limb.startsWith('hand')
      const a = (wrist ? BONE[parent] : BONE[limb]) * 3
      const b = (wrist ? BONE[limb] : a / 3 + 1) * 3
      let x = build.at[b]! - build.at[a]!, y = build.at[b + 1]! - build.at[a + 1]!, z = build.at[b + 2]! - build.at[a + 2]!
      const length = Math.hypot(x, y, z)
      x /= length
      y /= length
      z /= length
      const along = local[l]! * x + local[l + 1]! * y + local[l + 2]! * z
      let angle = 2 * Math.atan2(along, local[l + 3]!)
      if (angle > Math.PI) angle -= 2 * Math.PI
      if (angle < -Math.PI) angle += 2 * Math.PI
      // At the shoulder and hip part of the roll is taken away; at the wrist part of it is added.
      const roll = (wrist ? share : share - 1) * angle * 0.5
      const s = Math.sin(roll)
      local[from] = x * s
      local[from + 1] = y * s
      local[from + 2] = z * s
      local[from + 3] = Math.cos(roll)
      if (!wrist) mul(local, l, local, from, local, from)
    }
  }
}
