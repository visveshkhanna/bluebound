import {
  Bone,
  Group,
  Matrix4,
  MeshLambertNodeMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three/webgpu'
import { buildBody, JOINT, JOINTS, type JointName } from './body'
import type { Limb, Pose } from './pose'

const ARM = [0.29, 0.255] as const
const LEG = [0.425, 0.415] as const
export const HEIGHT = 1.8
/** From the soles to the centre of the torso, standing. */
export const PIVOT = JOINTS[0].at[1]

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

interface Solved {
  upper: Quaternion
  lower: Quaternion
}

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
  const d = Math.min(a + b - 1e-3, Math.max(Math.abs(a - b) + 0.05, target.length()))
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

export class Rig {
  readonly object = new Group()
  readonly mesh: SkinnedMesh
  private readonly bones: Bone[]
  private readonly solved: Solved = { upper: new Quaternion(), lower: new Quaternion() }
  private readonly target = new Vector3()
  private readonly pole = new Vector3()
  private readonly turn = new Quaternion()
  private readonly inverse = new Matrix4()
  private readonly upright = new Quaternion()

  constructor() {
    this.bones = JOINTS.map(({ name, parent, at }) => {
      const bone = new Bone()
      bone.name = name
      const from = JOINTS[parent as number]?.at ?? [0, 0, 0]
      bone.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2])
      return bone
    })
    JOINTS.forEach(({ parent }, i) => parent >= 0 && this.bones[parent]!.add(this.bones[i]!))
    const root = this.bones[0]!
    root.updateMatrixWorld(true)
    const material = new MeshLambertNodeMaterial({ vertexColors: true })
    this.mesh = new SkinnedMesh(buildBody(), material)
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.mesh.add(root)
    this.mesh.bind(new Skeleton(this.bones))
    root.position.set(0, 0, 0)
    this.object.add(this.mesh)
  }

  bone(name: JointName): Bone {
    return this.bones[JOINT[name]]!
  }

  /**
   * Poses the body inside `object`, whose transform is already set. `floor` gives the ground height
   * under a point, which hands and feet will not go below.
   */
  apply(pose: Pose, floor: (x: number, z: number) => number, planted: number): void {
    const t = pose.trunk
    this.bone('hips').quaternion.setFromAxisAngle(X, t.pike)
    this.bone('spine')
      .quaternion.setFromAxisAngle(X, -t.flex * 0.5 - t.pike * 0.4)
      .multiply(this.turn.setFromAxisAngle(Y, t.twist * 0.4))
      .multiply(this.turn.setFromAxisAngle(Z, t.bend * 0.5))
    this.bone('chest')
      .quaternion.setFromAxisAngle(X, -t.flex * 0.5 - t.pike * 0.3)
      .multiply(this.turn.setFromAxisAngle(Y, t.twist * 0.6))
      .multiply(this.turn.setFromAxisAngle(Z, t.bend * 0.5))
    this.bone('neck')
      .quaternion.setFromAxisAngle(Y, t.turn * 0.4)
      .multiply(this.turn.setFromAxisAngle(X, -t.nod * 0.5))
    this.bone('head')
      .quaternion.setFromAxisAngle(Y, t.turn * 0.6)
      .multiply(this.turn.setFromAxisAngle(X, -t.nod * 0.5))
    this.object.updateWorldMatrix(true, true)
    this.limbs(pose.right, 1, floor, planted)
    this.limbs(pose.left, -1, floor, planted)
  }

  private limbs(limb: Limb, side: 1 | -1, floor: (x: number, z: number) => number, planted: number): void {
    const { target, pole, solved, turn } = this
    const [arm, fore, hand, thigh, shin, foot] = (
      side === 1
        ? ['armR', 'foreR', 'handR', 'thighR', 'shinR', 'footR']
        : ['armL', 'foreL', 'handL', 'thighL', 'shinL', 'footL']
    ).map((n) => this.bone(n as JointName)) as [Bone, Bone, Bone, Bone, Bone, Bone]

    target.set(limb.handX * side, limb.handY, limb.handZ)
    this.clear(target, arm, floor, 0.06, 0)
    target.x *= side
    reach(target, pole.set(limb.elbowX, limb.elbowY, limb.elbowZ), ARM, false, solved)
    if (side < 0) (mirror(solved.upper), mirror(solved.lower))
    arm.quaternion.copy(solved.upper)
    fore.quaternion.copy(solved.upper).invert().multiply(solved.lower)
    hand.quaternion
      .setFromAxisAngle(Y, limb.palm * side)
      .multiply(turn.setFromAxisAngle(Z, limb.wrist * side))

    target.set(limb.footX * side, limb.footY, limb.footZ)
    this.clear(target, thigh, floor, 0.08, planted)
    target.x *= side
    reach(target, pole.set(limb.kneeX, 0, -1), LEG, true, solved)
    if (side < 0) (mirror(solved.upper), mirror(solved.lower))
    thigh.quaternion.copy(solved.upper)
    shin.quaternion.copy(solved.upper).invert().multiply(solved.lower)
    foot.quaternion.setFromAxisAngle(X, -limb.toe)
    if (limb.level > 0) {
      // A standing foot keeps its sole flat whatever the leg above it does.
      this.upright.copy(solved.lower).invert()
      turn.identity().slerp(this.upright, limb.level)
      foot.quaternion.premultiply(turn)
    }
  }

  /**
   * Keeps a target above the ground. With `follow`, it also moves with the slope underfoot so
   * that each foot finds its own height.
   */
  private clear(
    target: Vector3,
    joint: Bone,
    floor: (x: number, z: number) => number,
    margin: number,
    follow: number,
  ): void {
    const parent = joint.parent!
    target.add(joint.position).applyMatrix4(parent.matrixWorld)
    const ground = floor(target.x, target.z)
    if (follow > 0) target.y += (ground - floor(this.object.position.x, this.object.position.z)) * follow
    target.y = Math.max(target.y, ground + margin)
    target.applyMatrix4(this.inverse.copy(parent.matrixWorld).invert()).sub(joint.position)
  }
}
