import type { Ground } from '../../people/manner'
import { mixPose, rest, type Limb, type Pose } from './pose'

const { sin, PI } = Math

const both = (pose: Pose, set: Partial<Limb>) => {
  Object.assign(pose.right, set)
  Object.assign(pose.left, set)
}

/** Height of the hips above the sand when sitting. */
const SEAT = 0.1
const PIVOT_ABOVE_HIPS = 0.205

/** Turns feet between the body's axes and level ones, `way` 1 to level and -1 back. */
function level(pose: Pose, way: 1 | -1, hips: number): void {
  const { lean, rise } = pose.trunk
  const c = Math.cos(lean)
  const s = Math.sin(lean) * way
  for (const limb of [pose.right, pose.left]) {
    const down = way > 0 ? 0 : hips + PIVOT_ABOVE_HIPS + rise
    const y = limb.footY - (way > 0 ? PIVOT_ABOVE_HIPS : down)
    const z = limb.footZ
    limb.footY = y * c + z * s + (way > 0 ? hips + PIVOT_ABOVE_HIPS + rise : PIVOT_ABOVE_HIPS)
    limb.footZ = z * c - y * s
  }
}

/** Mixes as `mixPose` does, but moves the feet over the ground, so that they stay on it while the body tilts. */
export function mixGrounded(pose: Pose, other: Pose, t: number, hips: number, bow = 0): void {
  if (t <= 0) return
  level(pose, 1, hips)
  level(other, 1, hips)
  mixPose(pose, other, t)
  level(other, -1, hips)
  pose.trunk.lean += bow
  level(pose, -1, hips)
}

/** Poses on the sand. `hips` is how high they are modelled above the soles, in metres. */
export function onGround(pose: Pose, way: Ground | 'fours', hips: number, time: number, seed: number): void {
  rest(pose)
  const t = pose.trunk
  const breath = sin(time * 1.3 + seed * 20)
  const sway = sin(time * (0.21 + 0.1 * seed) + seed * 40)
  t.flex = 0.01 * breath
  const sit = (lean: number) => {
    t.lean = lean
    t.rise = SEAT - hips - PIVOT_ABOVE_HIPS * (1 - Math.cos(lean))
  }
  if (way === 'knees') {
    // Arms round the shins.
    sit(0.12)
    t.flex += 0.42
    t.nod = -0.12 + 0.05 * sway
    t.turn = 0.25 * sway
    both(pose, { footX: 0.03, footY: -0.1, footZ: -0.44, kneeX: 0.3, kneeY: 2, toe: 0, level: 1, handX: -0.16, handY: -0.3, handZ: -0.4, elbowX: 1, elbowY: -0.6, elbowZ: 0.3, palm: -0.6, wrist: -0.2 })
    pose.left.footZ -= 0.05
  } else if (way === 'back') {
    // Leaning on the hands, legs out.
    sit(-0.38)
    t.flex += 0.14
    t.nod = 0.2 + 0.05 * sway
    t.turn = 0.35 * sway
    both(pose, { handX: 0.13, handY: -0.5, handZ: 0.17, elbowX: 0.6, elbowZ: 1, palm: 1.9, wrist: 0, level: 0, toe: 0.45 })
    Object.assign(pose.right, { footX: 0.02, footY: -0.36, footZ: -0.74, kneeX: 0.1 })
    Object.assign(pose.left, { footX: 0.03, footY: -0.3, footZ: -0.42, kneeX: 0.18, level: 0.7, toe: 0 })
  } else if (way === 'fours') {
    // Hands and knees, on the way down to lying or up from it.
    t.lean = 1.15
    t.rise = 0.5 - hips - PIVOT_ABOVE_HIPS * (1 - Math.cos(t.lean))
    t.nod = -0.1
    both(pose, { footX: 0.03, footY: -0.5, footZ: -0.24, toe: 1.1, level: 0, handX: 0.02, handY: -0.14, handZ: -0.52, elbowX: 1, elbowZ: 0.4, palm: 1.2 })
  } else if (way === 'cross') {
    sit(0.02)
    t.flex += 0.3
    t.nod = 0.1 + 0.12 * sway
    t.turn = 0.3 * sin(time * 0.17 + seed * 9)
    both(pose, { footX: -0.2, footY: 0.02, footZ: -0.3, kneeX: 2.6, toe: 0.6, level: 0, handX: 0.08, handY: -0.42, handZ: -0.27, elbowX: 1, elbowZ: 0.5, palm: -0.7 })
    pose.left.footZ = -0.4
  } else if (way === 'supine') {
    t.lean = -PI / 2 + 0.03
    t.rise = 0.115 - hips - PIVOT_ABOVE_HIPS
    t.nod = 0.12
    t.turn = 0.3 * sway
    both(pose, { handX: 0.16, handY: -0.5, handZ: 0.06, elbowX: 1, elbowZ: 0.2, palm: -0.5, footX: 0.05, level: 0, toe: 0.55 })
    // One knee up, and sometimes an arm behind the head.
    if (seed > 0.35) Object.assign(pose.left, { footY: -0.53, footZ: 0.02, kneeX: 0.12, level: 0, toe: 0.55 })
    if (seed > 0.6) Object.assign(pose.right, { handX: 0.0, handY: 0.2, handZ: 0.06, elbowX: 1, elbowY: 0.3, elbowZ: 0, palm: 0.6, wrist: 0.5 })
  } else {
    // On the front, propped on the elbows.
    t.lean = PI / 2 - 0.1
    t.rise = 0.13 - hips - PIVOT_ABOVE_HIPS
    t.flex = -0.62 + 0.01 * breath
    t.nod = 0.1 + 0.1 * sway
    t.turn = 0.25 * sway
    both(pose, { handX: -0.06, handY: -0.02, handZ: -0.46, elbowX: 0.5, elbowY: -1.4, elbowZ: -0.1, palm: 1.2, footX: 0.02, level: 0, toe: 1.3 })
    if (seed > 0.5) {
      const kick = 0.5 + 0.5 * sin(time * 0.9 + seed * 30)
      Object.assign(pose.right, { footY: -0.55 - 0.12 * kick, footZ: 0.38 - 0.1 * kick, toe: 0.9 })
    }
  }
}
