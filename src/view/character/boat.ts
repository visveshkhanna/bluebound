import type { Build } from './posture'
import { BONE } from './skeleton'
import type { Passage } from '../../sim/boat'
import { facing, glide, idle, walk } from './clips'
import { mixPose, type Pose } from './pose'

const ramp = (x: number) => Math.min(1, Math.max(0, x))

export function boatPose(
  p: Pose,
  work: Pose,
  a: Pick<Passage, 'phase' | 'elapsed' | 'steer' | 'roll' | 'pitch' | 'dive'>,
  time: number,
  build: Build,
  /** How much larger than modelled the body is, which the wheel is not. */
  size = 1,
) {
  const t = a.elapsed
  const climb = a.phase === 'climb'
  const helm = a.phase === 'helm'
  const launch = a.phase === 'launch'
  const air = a.phase === 'flight'
  const weight = climb ? ramp(t * 3) : a.phase === 'glide' ? ramp((0.85 - t) * 3) : 1
  idle(work, time)
  const grip = helm ? 1 : climb ? ramp((t - 2.25) * 2.4) : launch ? ramp(1 - t * 4) : 0
  if (climb && t < 1.62) {
    const reach = ramp((1.62 - t) * 3)
    work.trunk.lean = 0.22 * reach
    work.trunk.nod = 0.24 * reach
    for (const [limb, sign] of [
      [work.left, -1],
      [work.right, 1],
    ] as const) {
      const lift = 0.5 + 0.5 * sign * Math.sin(9 * t)
      limb.handX = 0.085
      limb.handZ = -0.36 * reach
      limb.handY = Math.max(-0.43, 0.03 - t * 0.38 + lift * 0.12)
      limb.elbowX = 0.5
      limb.elbowY = -1
      limb.elbowZ = 0.3
      // Closed round a rung, as far as the hand has one to hold.
      limb.curl = 0.35 + 0.75 * reach
      limb.wrist = 0.25 * reach
      facing(limb, 0, -0.55, -0.8)
      limb.footY += lift * 0.35 * reach
      limb.footZ = -0.23 * lift
      limb.level = 0
    }
  } else if (climb || launch) {
    walk(work, climb ? (t - 1.62) * 1.02 : t * 1.3, 0.97)
    if (launch) {
      const bend = Math.sin(Math.PI * ramp((t - 0.38) / 0.4))
      work.trunk.rise -= 0.15 * bend
      work.trunk.lean += 0.25 * bend
      for (const limb of [work.left, work.right]) {
        limb.footY += 0.15 * bend
        limb.handZ += 0.23 * bend
        if (a.dive) {
          const reach = ramp((t - 0.51) / 0.27)
          limb.handY += (0.56 - limb.handY) * reach
          limb.handZ -= 0.48 * Math.sin(Math.PI * reach)
          limb.handX -= 0.15 * reach
          limb.elbowX = 1
        }
      }
    }
  } else if (!helm) {
    if (a.dive) glide(work)
    else
      for (const [limb, lead] of [
        [work.left, 1],
        [work.right, 0.6],
      ] as const) {
        // Arms fly up for balance and the knees give, then both straighten for the water.
        const up = air ? Math.sin(Math.PI * ramp(t / 0.75)) : 0
        limb.handX = 0.1 + 0.26 * up
        limb.handY = -0.45 + 0.36 * up * (0.7 + 0.3 * lead)
        limb.handZ = -0.06 - 0.14 * up
        limb.elbowX = 0.5
        limb.elbowY = -0.6
        facing(limb, -0.3, -1, 0)
        limb.footY += 0.17 * up * lead
        limb.footZ = (0.14 - 0.3 * lead) * up
        limb.footX = 0.02
        limb.toe = 0.68
        limb.level = 0
        work.trunk.flex = 0.1 * up
      }
  }
  if (grip) {
    const scale = 0.545 / (build.arm[0] + build.arm[1])
    const arm = BONE.armR * 3
    work.trunk.bend = a.roll * 0.46
    // The taller stand back from the wheel a little.
    const more = size - 1
    work.trunk.lean = 0.055 - 0.8 * more - a.pitch
    work.trunk.rise = -0.035
    for (const [limb, sign] of [
      [work.left, -1],
      [work.right, 1],
    ] as const) {
      const turn = sign * a.steer * 0.85
      const x = 0.19 * Math.cos(turn)
      const y = 1.43 - 0.166 * Math.sin(turn) + x * sign * a.roll
      const z = 0.19 + 0.093 * Math.sin(turn)
      limb.handX += ((x / size + 0.018 - build.at[arm]!) * scale - limb.handX) * grip
      limb.handY += (((y - 0.34 - 0.1 * more) / size + 0.062 - build.pivot - build.at[arm + 1]!) * scale - limb.handY) * grip
      limb.handZ += (((z - 0.59 - 0.1 * more) / size + 0.072 - build.at[arm + 2]!) * scale - limb.handZ) * grip
      limb.elbowX = 0.6
      limb.elbowY = -1
      limb.footX = 0.12
      limb.footY = -0.807 + sign * a.roll * 0.19
      limb.footZ = sign * 0.075
    }
  }
  mixPose(p, work, weight)
  return weight
}
