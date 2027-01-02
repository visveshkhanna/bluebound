import { Matrix4, Quaternion, Vector3 } from 'three/webgpu'
import type { Limb, Pose } from './pose'
import type { Build, Posture } from './posture'
import { BONE, BONES, type BoneName } from './skeleton'

/** Limb lengths of the 1.8 m body that poses are written for. */
const ARM = 0.545
const LEG = 0.84
/** A limb at full stretch keeps a little give. */
const STRAIGHT = 0.996
/** As far as an elbow or knee closes, in radians from straight. */
const FOLDED = 2.55

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

interface Solved {
  upper: Quaternion
  lower: Quaternion
}

export type Floor = (x: number, z: number) => number

const bx = new Vector3()
const by = new Vector3()
const bz = new Vector3()
const middle = new Vector3()
const basis = new Matrix4()

/**
 * Two-bone reach from the origin to `target`, bending towards `pole`. Writes each bone's rotation
 * in the parent's space, for bones that hang along -Y and hinge about X.
 */
export function reach(
  target: Vector3,
  pole: Vector3,
  [a, b]: readonly [number, number],
  knee: boolean,
  out: Solved,
): void {
  const d = Math.min((a + b) * STRAIGHT, Math.max(Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(FOLDED)), target.length()))
  const along = by.copy(target).normalize()
  const side = bz.copy(pole).addScaledVector(along, -pole.dot(along))
  if (side.lengthSq() < 1e-6) side.set(0, 0, knee ? -1 : 1)
  side.normalize()
  const hinge = bx.crossVectors(along, side)
  if (!knee) hinge.negate()
  const open = (a * a + d * d - b * b) / (2 * a * d)
  middle.copy(along).multiplyScalar(open * a)
  middle.addScaledVector(side, Math.sqrt(Math.max(0, 1 - open * open)) * a)
  const end = target.copy(along).multiplyScalar(d)
  face(hinge, side.copy(middle).negate().normalize(), out.upper)
  face(hinge, side.copy(middle).sub(end).normalize(), out.lower)
}

const third = new Vector3()
function face(x: Vector3, y: Vector3, out: Quaternion): void {
  third.crossVectors(x, y)
  out.setFromRotationMatrix(basis.makeBasis(x, y, third))
}

const mirror = (q: Quaternion) => q.set(q.x, -q.y, -q.z, q.w)

interface Side {
  sign: 1 | -1
  clav: number
  arm: number
  fore: number
  hand: number
  thumb: number
  fingers: number
  tips: number
  thigh: number
  shin: number
  foot: number
  toes: number
  /** Undo the way each limb is modelled: inverse of its rotation as `reach` would give it. */
  upperArm: Quaternion
  foreArm: Quaternion
  upperLeg: Quaternion
  lowerLeg: Quaternion
}

/** Turns poses into postures of one kind of body. */
export class Rig {
  private readonly solved: Solved = { upper: new Quaternion(), lower: new Quaternion() }
  private readonly target = new Vector3()
  private readonly pole = new Vector3()
  private readonly a = new Quaternion()
  private readonly b = new Quaternion()
  private readonly c = new Quaternion()
  private readonly joint = new Vector3()
  private readonly root = new Matrix4()
  private readonly inverse = new Matrix4()
  private readonly sides: readonly [Side, Side]
  private readonly rests: readonly Vector3[]
  private readonly held = [0, 1].map(() => ({ at: new Vector3(), sole: new Quaternion() }))

  constructor(private readonly build: Build) {
    this.rests = BONES.map((_, i) => new Vector3().fromArray(build.at, i * 3))
    this.sides = [this.side('R', 1), this.side('L', -1)]
  }

  /** Where a joint was modelled. Shared, so never written to. */
  private rest(bone: number): Vector3 {
    return this.rests[bone]!
  }

  private side(s: 'R' | 'L', sign: 1 | -1): Side {
    const n = (name: string) => BONE[(name + s) as BoneName]
    const { solved, build } = this
    const limb = (top: number, mid: number, end: number, knee: boolean) => {
      const from = this.rest(top)
      const target = this.rest(end).clone().sub(from)
      const pole = knee ? new Vector3(0, 0, -1) : this.rest(mid).clone().sub(from)
      if (!knee) pole.addScaledVector(target, -pole.dot(target) / target.lengthSq())
      target.x *= sign
      pole.x *= sign
      reach(target, pole, knee ? build.leg : build.arm, knee, solved)
      if (sign < 0) (mirror(solved.upper), mirror(solved.lower))
      return [solved.upper.clone().invert(), solved.lower.clone().invert()] as const
    }
    const [upperArm, foreArm] = limb(n('arm'), n('fore'), n('hand'), false)
    const [upperLeg, lowerLeg] = limb(n('thigh'), n('shin'), n('foot'), true)
    return {
      sign, upperArm, foreArm, upperLeg, lowerLeg,
      clav: n('clav'), arm: n('arm'), fore: n('fore'), hand: n('hand'), thumb: n('thumb'), fingers: n('fingers'), tips: n('tips'),
      thigh: n('thigh'), shin: n('shin'), foot: n('foot'), toes: n('toes'),
    }
  }

  /**
   * Writes `pose` into `out` for a body whose middle sits at `root`. `floor` gives the ground height
   * under a point, which hands and feet will not go below.
   */
  apply(pose: Pose, out: Posture, root: Matrix4, floor: Floor, planted: number): void {
    const t = pose.trunk
    const { a, b } = this
    this.root.copy(root)
    out.shift[0] = out.shift[1] = out.shift[2] = 0
    const put = (bone: number, q: Quaternion) => q.toArray(out.local, bone * 4)
    put(BONE.hips, a.setFromAxisAngle(X, t.pike))
    for (const bone of [BONE.spine, BONE.ribs, BONE.chest]) {
      a.setFromAxisAngle(X, (-t.flex - t.pike * 0.7) / 3)
        .multiply(b.setFromAxisAngle(Y, t.twist / 3))
        .multiply(b.setFromAxisAngle(Z, t.bend / 3))
      put(bone, a)
    }
    put(BONE.neck, a.setFromAxisAngle(Y, t.turn * 0.4).multiply(b.setFromAxisAngle(X, -t.nod * 0.5)))
    put(BONE.head, a.setFromAxisAngle(Y, t.turn * 0.6).multiply(b.setFromAxisAngle(X, -t.nod * 0.5)))
    for (let bone = 0; bone <= BONE.head; bone++) out.solveBone(bone)
    this.limbs(pose.right, this.sides[0], out, floor, planted)
    this.limbs(pose.left, this.sides[1], out, floor, planted)
  }

  private limbs(limb: Limb, side: Side, out: Posture, floor: Floor, planted: number): void {
    const { target, pole, solved, a, b, build, joint } = this
    const { sign } = side
    const put = (bone: number, q: Quaternion) => q.toArray(out.local, bone * 4)

    // The collarbone follows a raised or reaching arm, or the shoulder would fold.
    const rest = joint.copy(this.rest(side.arm))
    const scale = (build.arm[0] + build.arm[1]) / ARM
    target.set(limb.handX * sign, limb.handY, limb.handZ).multiplyScalar(scale).add(rest)
    this.clear(target, BONE.chest, out, floor, 0.035, 0)
    const way = pole.copy(target).sub(rest).normalize()
    const up = Math.max(0, way.y + 0.35) / 1.35
    // Overhead, the shoulder comes right up beside the ear.
    const raise = (0.62 + 0.24 * Math.max(0, way.y * 5 - 4)) * up * up * (3 - 2 * up)
    const ahead = -0.34 * way.z * (1 - 0.5 * Math.abs(way.y))
    const clav = a.setFromAxisAngle(Z, raise * sign).multiply(b.setFromAxisAngle(Y, ahead * sign))
    put(side.clav, clav)
    const socket = this.rest(side.clav)
    rest.sub(socket).applyQuaternion(clav).add(socket)
    target.sub(rest)
    target.x *= sign
    reach(target, pole.set(limb.elbowX, limb.elbowY, limb.elbowZ), build.arm, false, solved)
    if (sign < 0) (mirror(solved.upper), mirror(solved.lower))
    const upper = this.b.copy(solved.upper).multiply(side.upperArm)
    const lower = this.c.copy(solved.lower).multiply(side.foreArm)
    put(side.arm, a.invert().multiply(upper))
    put(side.fore, a.copy(upper).invert().multiply(lower))
    a.setFromAxisAngle(Y, limb.palm * sign).multiply(b.setFromAxisAngle(Z, limb.wrist * sign))
    put(side.hand, lower.invert().multiply(solved.lower).multiply(a).multiply(side.foreArm))

    target.set(limb.footX * sign, limb.footY, limb.footZ).multiplyScalar((build.leg[0] + build.leg[1]) / LEG).add(this.rest(side.thigh))
    this.clear(target, BONE.hips, out, floor, build.ankle - 0.02, planted)
    target.sub(this.rest(side.thigh))
    target.x *= sign
    reach(target, pole.set(limb.kneeX, limb.kneeY, -1), build.leg, true, solved)
    if (sign < 0) (mirror(solved.upper), mirror(solved.lower))
    const thigh = this.b.copy(solved.upper).multiply(side.upperLeg)
    const shin = this.c.copy(solved.lower).multiply(side.lowerLeg)
    put(side.thigh, thigh)
    put(side.shin, a.copy(thigh).invert().multiply(shin))
    // A standing foot keeps its sole flat whatever the leg above it does.
    b.copy(solved.lower).invert()
    a.identity().slerp(b, limb.level).multiply(b.setFromAxisAngle(X, -limb.toe))
    put(side.foot, shin.invert().multiply(solved.lower).multiply(a))
    put(side.toes, a.setFromAxisAngle(X, limb.level * Math.max(0, limb.toe) * 0.8))
  }

  /**
   * Keeps a target above the ground. With `follow`, it also moves with the slope underfoot so
   * that each foot finds its own height.
   */
  private clear(target: Vector3, parent: number, out: Posture, floor: Floor, margin: number, follow: number): void {
    const { at } = this.build
    const { a, c } = this
    a.fromArray(out.turn, parent * 4)
    target.x -= at[parent * 3]!
    target.y -= at[parent * 3 + 1]!
    target.z -= at[parent * 3 + 2]!
    target.applyQuaternion(a)
    const shift = middle.fromArray(out.at, parent * 3)
    target.add(shift).applyMatrix4(this.root)
    const e = this.root.elements
    const ground = floor(target.x, target.z)
    if (follow > 0) target.y += (ground - floor(e[12]!, e[14]!)) * follow
    target.y = Math.max(target.y, ground + margin)
    target.applyMatrix4(this.inverse.copy(this.root).invert()).sub(shift)
    target.applyQuaternion(c.copy(a).invert())
    target.x += at[parent * 3]!
    target.y += at[parent * 3 + 1]!
    target.z += at[parent * 3 + 2]!
  }

  /**
   * Bends each leg of a solved posture so that its foot meets the ground below it instead of a level
   * floor. `stride` lengthens or shortens the steps.
   */
  plant(out: Posture, root: Matrix4, floor: Floor, stride = 1): void {
    const { build } = this
    const e = root.elements
    const base = floor(e[12]!, e[14]!)
    const inverse = this.inverse.copy(root).invert()
    const { foot, hip, sole } = scratch
    for (const side of this.sides) {
      hip.fromArray(out.at, side.thigh * 3)
      foot.fromArray(out.at, side.foot * 3)
      foot.z = hip.z + (foot.z - hip.z) * stride
      foot.applyMatrix4(root)
      const ground = floor(foot.x, foot.z)
      foot.y = Math.max(foot.y + ground - base, ground + build.ankle - 0.02)
      this.move(out, side, foot.applyMatrix4(inverse), sole.fromArray(out.turn, side.foot * 4))
    }
  }

  /** Remembers where the feet of a solved posture are. */
  hold(from: Posture): void {
    this.sides.forEach((side, i) => {
      this.held[i]!.at.fromArray(from.at, side.foot * 3)
      this.held[i]!.sole.fromArray(from.turn, side.foot * 4)
    })
  }

  /**
   * Puts the feet of a solved posture back where they were held, whatever the hips have done since.
   * `free` is how far each leg rests, right then left, which sets its foot aside by `away`: out, ahead and turned outwards.
   */
  release(out: Posture, free: readonly [number, number] = [0, 0], away: readonly [number, number, number] = [0, 0, 0]): void {
    this.sides.forEach((side, i) => {
      const { at, sole } = this.held[i]!
      const t = free[i]!
      const foot = scratch.foot.copy(at)
      foot.x += away[0] * t * side.sign
      // Lifted on its way there, since bare feet do not slide over sand.
      foot.y += 0.12 * t * (1 - t)
      foot.z -= away[1] * t
      this.move(out, side, foot, t > 0 ? sole.premultiply(this.a.setFromAxisAngle(Y, -away[2] * t * side.sign)) : sole)
    })
  }

  private move(out: Posture, side: Side, foot: Vector3, sole: Quaternion): void {
    const { a, b, c, build, solved } = this
    const { hip, old, bend, line, before, thigh, shin } = scratch
    old.fromArray(out.at, side.foot * 3)
    if (foot.distanceToSquared(old) < 1e-6) return
    hip.fromArray(out.at, side.thigh * 3)
    old.sub(hip)
    line.copy(old).normalize()
    bend.fromArray(out.at, side.shin * 3).sub(hip)
    bend.addScaledVector(line, -bend.dot(line))
    if (bend.lengthSq() < 1e-4) bend.set(0, 0, -1)
    thigh.fromArray(out.turn, side.thigh * 4)
    shin.fromArray(out.turn, side.shin * 4)
    reach(old, bend, build.leg, true, before)
    reach(foot.sub(hip), bend, build.leg, true, solved)
    thigh.premultiply(a.copy(solved.upper).multiply(before.upper.invert()))
    shin.premultiply(b.copy(solved.lower).multiply(before.lower.invert()))
    c.fromArray(out.turn, BONE.hips * 4).invert().multiply(thigh).toArray(out.local, side.thigh * 4)
    thigh.invert().multiply(shin).toArray(out.local, side.shin * 4)
    shin.invert().multiply(sole).toArray(out.local, side.foot * 4)
    for (let n = side.thigh; n <= side.toes; n++) out.solveBone(n)
  }
}

const scratch = {
  foot: new Vector3(), hip: new Vector3(), old: new Vector3(), bend: new Vector3(), line: new Vector3(),
  before: { upper: new Quaternion(), lower: new Quaternion() },
  thigh: new Quaternion(), shin: new Quaternion(), sole: new Quaternion(),
}
