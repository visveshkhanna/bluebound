import { CylinderGeometry, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3 } from 'three/webgpu'
import { BONE } from './character/skeleton'
import { CLOSE } from './shadows'
import type { Figure } from './water/limbs'

const segments = 16
const up = new Vector3(0, 1, 0)

export class Spare {
  readonly hose = new InstancedMesh(new CylinderGeometry(0.009, 0.009, 1, 6), new MeshStandardNodeMaterial({ color: 0xf3bc18 }), segments)
  private readonly from = new Vector3()
  private readonly to = new Vector3()
  private readonly joint = new Vector3()
  private readonly start = new Vector3()
  private readonly end = new Vector3()
  private readonly direction = new Vector3()
  private readonly turn = new Quaternion()
  private readonly size = new Vector3()
  private readonly place = new Matrix4()

  constructor() {
    this.hose.layers.set(CLOSE)
    this.hose.frustumCulled = false
    this.hose.visible = false
  }

  connect(buddy: Figure, diver: Figure) {
    const { from, to, joint, start, end, direction, turn, size, place, hose } = this
    const tank = buddy.posture
    const face = diver.posture
    if (!tank.turn || !face.turn) return
    from.set(0.04, 0.21, 0.205).applyQuaternion(turn.fromArray(tank.turn, BONE.chest * 4))
      .add(joint.fromArray(tank.at, BONE.chest * 3)).applyMatrix4(buddy.root)
    to.set(0.03, -0.067, -0.082).applyQuaternion(turn.fromArray(face.turn, BONE.head * 4))
      .add(joint.fromArray(face.at, BONE.lids * 3)).applyMatrix4(diver.root)
    hose.visible = true
    start.copy(from)
    for (let i = 0; i < segments; i++) {
      const t = (i + 1) / segments
      end.lerpVectors(from, to, t)
      end.y -= 0.95 * t * (1 - t)
      direction.subVectors(end, start)
      size.set(1, direction.length() + 0.003, 1)
      turn.setFromUnitVectors(up, direction.normalize())
      hose.setMatrixAt(i, place.compose(joint.lerpVectors(start, end, 0.5), turn, size))
      start.copy(end)
    }
    hose.instanceMatrix.needsUpdate = true
  }
}
