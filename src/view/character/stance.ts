import { Quaternion, Vector3 } from 'three/webgpu'
import type { Act } from '../../people/manner'
import { facing } from './clips'
import { rest, type Limb, type Pose } from './pose'
import type { Build, Posture } from './posture'
import { BONE } from './skeleton'

/** What somebody who just stands does with their arms. */
export type Arms = 'hang' | 'hip' | 'hips' | 'hold' | 'behind' | 'fold'

const { floor, sin } = Math
const CHANCES: readonly (readonly [Arms, number])[] = [['hang', 0.4], ['hip', 0.2], ['hips', 0.08], ['hold', 0.12], ['behind', 0.1], ['fold', 0.1]]
/** Metres that poses are written for, against the arm of this body. */
const ARM = 0.545

/** The same number from 0 to 1 for the same person and turn. */
export const dice = (seed: number, turn: number, which = 0): number => {
  const v = sin(seed * 127.1 + turn * 311.7 + which * 74.7) * 43758.5453
  return v - floor(v)
}

export function armsFor(seed: number, turn: number): Arms {
  let left = dice(seed, turn)
  for (const [way, share] of CHANCES) if ((left -= share) < 0) return way
  return 'hang'
}

/** Nobody puts their hands on their hips while their arms have something to say. */
export const atRest = (act: Act): boolean => act === 'stand' || act === 'listen'

const point = new Vector3()
const turn = new Quaternion()

/** Writes arms that rest against the body of a solved posture. `lead` is the side that acts first, and `girth` the flesh to clear. */
export function stance(pose: Pose, way: Arms, lead: 'right' | 'left', from: Posture, build: Build, girth: number, time: number): void {
  rest(pose)
  const scale = ARM / (build.arm[0] + build.arm[1])
  const { at, turn: turns } = from
  /** How much narrower than the man's the shoulders are, and so how much less far arms reach across. */
  const slim = 0.21 - build.at[BONE.armR * 3]!
  const shift = 0.004 * sin(time * 0.9)
  const low = at[BONE.chest * 3 + 1]! - at[BONE.hips * 3 + 1]!
  /** Puts a wrist `out` from the middle, `up` from the hip joints as a share of the way to the chest, and `ahead` of the spine, in metres. */
  const put = (limb: Limb, out: number, up: number, ahead: number, elbow: readonly [number, number, number], palm: readonly [number, number, number], curl: number, wrist: number) => {
    const sign = limb === pose.right ? 1 : -1
    const arm = (sign > 0 ? BONE.armR : BONE.armL) * 3
    const chest = BONE.chest * 3
    const near = up > 0.55 ? BONE.chest : BONE.hips
    point.set(out * sign, up * low + shift, -ahead).applyQuaternion(turn.fromArray(turns, near * 4))
    point.x += at[BONE.hips * 3]! - at[chest]!
    point.y += at[BONE.hips * 3 + 1]! - at[chest + 1]!
    point.z += at[BONE.hips * 3 + 2]! - at[chest + 2]!
    point.applyQuaternion(turn.fromArray(turns, BONE.chest * 4).invert())
    limb.handX = (point.x - (build.at[arm]! - build.at[chest]!)) * sign * scale
    limb.handY = (point.y - (build.at[arm + 1]! - build.at[chest + 1]!)) * scale
    limb.handZ = (point.z - (build.at[arm + 2]! - build.at[chest + 2]!)) * scale
    ;[limb.elbowX, limb.elbowY, limb.elbowZ] = elbow
    limb.curl = curl
    limb.wrist = wrist
    facing(limb, ...palm)
  }
  const near = pose[lead]
  const far = pose[lead === 'right' ? 'left' : 'right']
  const onHip = (limb: Limb) => put(limb, 0.2 + 0.4 * slim + girth, 0.33, -0.02, [1, -0.1, 0.55], [-0.5, -0.2, 0.9], 0.35, 1)
  if (way === 'hip') onHip(near)
  else if (way === 'hips') (onHip(near), onHip(far))
  else if (way === 'hold') {
    put(far, 0.07, 0.3, 0.2 + girth, [1, -0.3, 0.1], [-0.3, 0, 1], 0.5, 0)
    put(near, 0.04, 0.4, 0.225 + girth, [1, -0.3, 0], [-0.2, -0.5, 1], 0.75, 0)
  } else if (way === 'behind') {
    put(far, 0.0, 0.22, -0.12 - girth, [1, 0, 0.15], [0, 0.2, 1], 0.45, 0.1)
    put(near, 0.03, 0.36, -0.13 - girth, [1, 0, 0.15], [0, 0.2, 1], 0.7, 0.1)
  } else if (way === 'fold') {
    put(far, slim - 0.02, 0.6, 0.175 + girth, [1, -1, -0.9], [0, 0, 1], 0.3, 0)
    put(near, slim - 0.06, 0.72, 0.215 + girth, [1, -1, -0.9], [0, 0, 1], 0.45, 0)
  }
}
