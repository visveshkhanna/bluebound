import type { Swimmer } from '../../sim/types'
import { facing, glide, trail } from './clips'
import type { Pose } from './pose'

export function finKick(pose: Pose, s: Readonly<Swimmer>, effort: number, time: number): void {
  glide(pose)
  trail(pose, 1)
  const scuba = s.activity === 'scuba'
  const frog = scuba && s.stroke === 'breaststroke'
  const cycle = 2 * Math.PI * (s.legs ?? s.phase)
  const draw = (1 - Math.cos(cycle)) / 2
  const sweep = Math.max(0, -Math.sin(cycle)) * effort
  pose.trunk.nod = scuba ? -0.89 : s.mode === 'surface' ? -0.16 : -0.55
  pose.trunk.rise = s.mode === 'surface' ? 0.085 : 0
  for (const sign of [-1, 1]) {
    const limb = sign > 0 ? pose.right : pose.left
    const kick = sign * (0.14 * effort * Math.sin(cycle) + 0.023 * Math.sin(time * 2.3))
    limb.footX = 0.035 + (frog ? 0.215 * sweep : 0)
    limb.footY = -0.825 + (frog ? 0.176 * draw * effort : 0.038 * (1 + kick * 4))
    limb.footZ = (scuba ? 0.115 : 0.02) + (frog ? 0.214 * draw * effort : kick)
    limb.kneeX = frog ? 0.68 : 0.22
    limb.toe = frog ? 1.13 - 0.52 * draw * effort : 1.14 - 0.155 * sign * Math.cos(cycle) * effort
    limb.handX = 0.045
    if (scuba) {
      limb.handX = -0.1
      limb.handY = -0.19 + 0.02 * sign
      limb.handZ = -0.32
      limb.elbowY = -1
      limb.elbowX = 0.52
      limb.elbowZ = -0.18
      limb.curl = 0.42
      facing(limb, -0.5, 0, -0.8)
    }
  }
}

export function giantStride(pose: Pose): void {
  pose.right.footZ = -0.36
  pose.left.footZ = 0.29
  pose.right.footY = pose.left.footY = -0.69
  pose.right.handX = -0.155
  pose.right.handY = 0.15
  pose.right.handZ = -0.225
  pose.right.elbowY = -1
  pose.left.handX = -0.09
  pose.left.handY = -0.32
  pose.left.handZ = -0.19
}

export function gripScooter(pose: Pose) {
  for (const limb of [pose.left, pose.right]) {
    limb.handX = 0.022
    limb.handY = 0.47
    limb.handZ = -0.225
    limb.elbowX = 1
    limb.elbowY = 0
    limb.elbowZ = 0.2
    limb.curl = 0.93
    facing(limb, -1, 0, 0)
  }
}
