import { CatmullRomCurve3, Group, MathUtils, Matrix4, Mesh, MeshStandardNodeMaterial, TubeGeometry, Vector3 } from 'three/webgpu'
import type { Swimmer } from '../../sim/types'
import { swell } from '../../people/builds'
import type { Girth } from '../../people/table'
import { CLOSE, SHADE } from '../shadows'
import * as shapes from './gearShapes'
import type { Posture } from './posture'
import { BONE } from './skeleton'

const across = new Vector3(1, 0, 0)
const y = new Vector3(0, 1, 0)

/** End of the hose follows the mouth while the first stage stays on the tank. */
function hose(woman: boolean) {
  const end = new Vector3(0.034, 0.29, -0.176)
  const curve = new CatmullRomCurve3([
    new Vector3(0.032, 0.21, shapes.tankCentre(woman)), new Vector3(0.14, 0.19, 0.13),
    new Vector3(woman ? 0.171 : 0.185, woman ? 0.171 : 0.19, -0.041), new Vector3(0.145, 0.187, -0.158), end,
  ])
  const geometry = new TubeGeometry(curve, 24, 0.0085, 7)
  const mesh = new Mesh(geometry, new MeshStandardNodeMaterial({ color: 0x171b20 }))
  mesh.layers.set(CLOSE)
  const position = geometry.getAttribute('position')
  const base = position.array.slice()
  const delta = new Vector3()
  const inverse = new Matrix4()
  return {
    mesh,
    connect(head: Matrix4, chest: Matrix4) {
      delta.set(0.03, -0.067, -0.082).applyMatrix4(head).applyMatrix4(inverse.copy(chest).invert()).sub(end)
      for (let i = 0; i < position.count; i++) {
        const t = (Math.floor(i / 8) / 24) ** 3
        position.setXYZ(i, base[3 * i]! + t * delta.x, base[3 * i + 1]! + t * delta.y, base[3 * i + 2]! + t * delta.z)
      }
      position.needsUpdate = true
    },
  }
}

export class Equipment {
  readonly object = new Group()
  private readonly head = new Group()
  private readonly chest = new Group()
  private readonly waist = new Group()
  private readonly scooter = shapes.scooter()
  private readonly wrist = new Group()
  private readonly computer = shapes.computer()
  private surfaced = 0
  private within = false
  private readonly ahead = { chest: 0, waist: 0 }
  private readonly mask
  private readonly jacket: Mesh
  /** The jacket as cut, and how far a heavy belly pushes its lower front out, in metres. */
  private cut: Float32Array | undefined
  private readonly belly: number
  private readonly tube = shapes.snorkel()
  private readonly mouth = shapes.regulator()
  private readonly hose
  private readonly feet = [new Group(), new Group()]
  private readonly short = [shapes.flipper(1, false), shapes.flipper(-1, false)]
  private readonly long = [shapes.flipper(1, true), shapes.flipper(-1, true)]
  private readonly along = new Vector3()
  private readonly hand = new Vector3()

  constructor(woman: boolean) {
    this.mask = shapes.mask(woman)
    this.jacket = shapes.jacket(woman)
    this.hose = hose(woman)
    this.head.add(this.mask, this.tube, this.mouth)
    if (woman) this.head.scale.set(0.95, 0.96, 0.86)
    this.chest.add(this.jacket, this.hose.mesh)
    this.belly = woman ? 0.05 : 0.082
    this.waist.add(shapes.belt(woman))
    this.wrist.add(this.computer.watch)
    this.feet.forEach((foot, i) => foot.add(this.short[i]!.sole, this.long[i]!.sole))
    this.object.add(this.scooter, this.head, this.chest, this.waist, this.wrist, ...this.feet)
    this.object.matrixAutoUpdate = false
    this.object.visible = false
  }

  /** Lets straps out, or takes them in, as the body under them grows. */
  fit({ upper, waist }: Girth, full = 0): void {
    for (const [at, g, [wide, thick, on]] of [['chest', upper, [0.1, 0.1, 0.02]], ['waist', waist, [0.3, 0.42, 0.034]]] as const) {
      const { across, deep, ahead } = swell(g)
      this[at].scale.set(across * (1 + wide * full), 1, deep * (1 + thick * full))
      this.ahead[at] = ahead - on * full
    }
    this.wrist.scale.set(upper, 1, upper)
    const points = this.jacket.geometry.getAttribute('position')
    this.cut ??= Float32Array.from(points.array)
    const ease = (from: number, to: number, v: number) => MathUtils.smoothstep((v - from) / (to - from), 0, 1)
    for (let i = 0; i < points.count; i++) {
      const [x, y, z] = [this.cut[i * 3]!, this.cut[i * 3 + 1]!, this.cut[i * 3 + 2]!]
      const low = ease(0.07, -0.16, y) * full
      // The cylinder on the back stays where it is.
      points.setXYZ(i, x * (1 + 0.16 * low * ease(0.06, 0, z)), y, z - this.belly * low * ease(0.04, -0.09, z))
    }
    points.needsUpdate = true
  }

  inside(on: boolean) {
    if (on === this.within) return
    this.within = on
    // Out of the eyes' sight, and still in the shadow.
    for (const part of [this.head, this.chest]) part.traverse((o) => o.layers.set(on ? SHADE : CLOSE))
  }

  pose(s: Readonly<Swimmer>, root: Matrix4, { at, turn }: Posture, time: number) {
    if (s.mode !== 'underwater' || this.surfaced > time) this.surfaced = time
    const { gear } = s
    this.object.visible = !!gear
    if (!gear) return
    this.object.matrix.copy(root)
    this.object.matrixWorldNeedsUpdate = true
    this.head.position.fromArray(at, BONE.lids * 3)
    this.head.quaternion.fromArray(turn, BONE.head * 4)
    this.mask.visible = !!gear.mask
    this.tube.visible = gear.mask === 'snorkel'
    this.chest.visible = this.mouth.visible = gear.tank === 'tank'
    this.hose.mesh.visible = !s.vitals?.sharing
    if (this.chest.visible) {
      this.chest.position.fromArray(at, BONE.chest * 3)
      this.chest.quaternion.fromArray(turn, BONE.chest * 4)
      this.chest.translateZ(this.ahead.chest)
      this.head.updateMatrix()
      this.chest.updateMatrix()
      this.hose.connect(this.head.matrix, this.chest.matrix)
    }
    this.waist.visible = gear.belt === 'belt'
    this.waist.position.fromArray(at, BONE.hips * 3)
    this.waist.quaternion.fromArray(turn, BONE.hips * 4)
    this.waist.translateZ(this.ahead.waist)
    const scooter = this.scooter
    scooter.visible = !!gear.scooter && !s.passage && !s.ride && s.prone > 0.9
    if (scooter.visible) {
      this.hand.fromArray(at, BONE.handL * 3).lerp(this.along.fromArray(at, BONE.fingersL * 3), 0.72)
      scooter.position.fromArray(at, BONE.handR * 3).lerp(this.along.fromArray(at, BONE.fingersR * 3), 0.72)
      this.along.subVectors(scooter.position, this.hand)
      scooter.scale.x = this.along.length() / 0.348
      scooter.quaternion.setFromUnitVectors(across, this.along.normalize())
      scooter.position.lerp(this.hand, 0.5)
    }
    this.wrist.visible = gear.wrist === 'computer'
    if (this.wrist.visible) {
      this.computer.display(s.mode === 'underwater' ? Math.max(0, -s.position.y) : 0, time - this.surfaced, 60 * s.velocity.y)
      this.hand.fromArray(at, BONE.handL * 3)
      this.along.fromArray(at, BONE.foreL * 3).sub(this.hand).normalize()
      this.wrist.position.copy(this.hand).addScaledVector(this.along, 0.049)
      this.wrist.quaternion.setFromUnitVectors(y, this.along)
    }
    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i]!
      foot.visible = !!gear.fins && (s.prone > 0.45 || s.passage?.phase === 'flight')
      if (!foot.visible) continue
      const bone = i ? BONE.footL : BONE.footR
      foot.position.fromArray(at, bone * 3)
      foot.quaternion.fromArray(turn, bone * 4)
      const long = gear.fins === 'long-fins'
      this.long[i]!.sole.visible = long
      this.short[i]!.sole.visible = !long
      const frog = s.stroke === 'breaststroke' && s.activity !== 'snorkel'
      const frequency = s.activity === 'freedive' || s.activity === 'swim' ? 2 : 1
      const force = Math.cos(2 * Math.PI * s.phase * (frog ? 1 : frequency)) * (frog || i ? 1 : -1)
      const blade = (long ? this.long : this.short)[i]!
      blade.flex(s.effort * force)
    }
  }
}
