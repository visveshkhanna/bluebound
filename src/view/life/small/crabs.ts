import { BufferAttribute, BufferGeometry, DoubleSide, Group, MeshStandardNodeMaterial, Object3D, type Node } from 'three/webgpu'
import { attribute, float, max, mix, positionGeometry, sin, vec3, vertexColor } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Crab } from '../../../life/crabs'
import { CLOSE } from '../../shadows'
import type { Layer } from '../../stage'
import { ball, limb, paint, sheet, Flock } from './parts'

const ROOM = 60
const { sin: S, cos: C, PI, abs, atan2 } = Math

const LOOKS = {
  shore: { top: 0x4b5232, spot: 0x2c3120, under: 0xa9a06c, leg: 0x5d6238, claw: 0x6b6a3c, tip: 0x2c2a22 },
  dungeness: { top: 0x7c4a34, spot: 0x5c3426, under: 0xc9b184, leg: 0x8d5d40, claw: 0x94634a, tip: 0xd8cdb4 },
} as const

/** One unit across the shell, facing north, standing on the ground. `limb` tells which leg a corner is part of, and how far out. */
function crab({ top, spot, under, leg, claw, tip }: (typeof LOOKS)[keyof typeof LOOKS]): BufferGeometry {
  const list: BufferGeometry[] = []
  const add = (g: BufferGeometry, colour: Parameters<typeof paint>[2], number = -1, grow: (x: number, y: number, z: number) => number = () => 0) => {
    const done = paint(list, g, colour)
    const p = done.getAttribute('position'), data = new Float32Array(p.count * 2)
    for (let i = 0; i < p.count; i++) data.set([number, grow(p.getX(i), p.getY(i), p.getZ(i))], i * 2)
    done.setAttribute('limb', new BufferAttribute(data, 2))
  }
  // A fan-shaped shell, widest ahead of its middle, with five teeth on each side.
  add(sheet(40, 10, (u, v) => {
    const a = u * 2 * PI, s = S(a), c = C(a)
    const teeth = c > -0.1 && abs(s) > 0.55 ? 0.018 * abs(S(a * 17)) : 0
    const r = v
    const x = s * (0.5 + teeth) * (1 - 0.16 * Math.max(0, -c)) * r, z = -c * (c > 0 ? 0.27 : 0.4) * r + 0.03
    return [x, 0.2 + 0.13 * Math.sqrt(Math.max(0, 1 - r * r)) + 0.012 * S(x * 24) * S(z * 21) * (1 - r), z]
  }), (x, _, z) => (S(x * 31 + z * 11) * S(z * 37 - x * 9) > 0.45 ? spot : top))
  add(ball(0.44, 0.085, 0.29, 16, 8).translate(0, 0.19, 0.03), under)
  for (const s of [-1, 1]) {
    add(ball(0.022, 0.03, 0.022, 8, 6).translate(s * 0.13, 0.26, -0.25), 0x0d0c0a)
    for (let k = 0; k < 4; k++) {
      const z = -0.08 + k * 0.105, out = [0.86, 0.96, 0.92, 0.76][k]!, lean = (k - 1.3) * 0.17
      const number = s > 0 ? k : 4 + k
      const grow = (x: number) => Math.max(0, abs(x) - 0.36)
      const knee: [number, number, number] = [s * (0.4 + (out - 0.4) * 0.52), 0.33, z + lean * 0.5], ankle: [number, number, number] = [s * (0.4 + (out - 0.4) * 0.84), 0.17, z + lean * 0.9]
      add(limb([s * 0.36, 0.18, z], knee, 0.042, 0.034), leg, number, grow)
      add(limb(knee, ankle, 0.034, 0.025), leg, number, grow)
      add(limb(ankle, [s * out, 0, z + lean], 0.024, 0.006), tip, number, grow)
    }
    // Arm, palm and the two fingers of each claw.
    const big = s > 0 ? 1.12 : 0.95
    add(limb([s * 0.3, 0.18, -0.17], [s * 0.47, 0.2, -0.33], 0.05, 0.055), claw, 9)
    add(ball(0.075 * big, 0.085 * big, 0.14 * big, 12, 8).rotateY(s * 0.75).translate(s * 0.37, 0.19, -0.42), claw, 9)
    add(limb([s * 0.3, 0.215, -0.5], [s * 0.15, 0.2, -0.57], 0.036 * big, 0.008, 6), tip, 9)
    add(limb([s * 0.29, 0.16, -0.49], [s * 0.15, 0.17, -0.565], 0.034 * big, 0.008, 6), tip, 9)
    for (const u of [0.05, 0.085]) add(limb([s * u, 0.24, -0.25], [s * (u + 0.05), 0.28, -0.36], 0.007, 0.002, 4), leg)
  }
  return mergeGeometries(list)
}

const at = new Object3D()

/** Draws the crabs near by. Legs on either side step in turn, and the claws go up as a threat. */
export class CrabView implements Layer {
  readonly object = new Group()
  private readonly flock: Flock

  constructor(kind: 'shore' | 'dungeness', private readonly near: readonly Crab[], private readonly groundAt: (x: number, z: number) => number) {
    const geometry = crab(LOOKS[kind])
    const material = new MeshStandardNodeMaterial({ roughness: 0.5, side: DoubleSide })
    const part = attribute('limb', 'vec2') as unknown as Node<'vec2'>, pose = Flock.pose()
    const p = positionGeometry
    const leg = part.x.greaterThan(-0.5).and(part.x.lessThan(8.5)).select(part.y, float(0))
    const phase = pose.x.add(part.x.mul(2.3))
    const arm = part.x.greaterThan(8.5).select(float(1), float(0)).mul(pose.y)
    const bent = vec3(
      p.x.add(sin(phase).mul(leg).mul(0.16)).add(p.x.sign().mul(arm).mul(0.12)),
      p.y.add(max(sin(phase.add(1.57)), 0).mul(leg).mul(0.2)).add(arm.mul(p.z.negate().sub(0.14)).mul(0.75)),
      p.z.add(arm.mul(0.1)),
    )
    material.colorNode = vertexColor().mul(mix(float(0.85), float(1.1), p.y.mul(3)))
    this.flock = new Flock(geometry, ROOM, material, bent)
    const mesh = this.flock.object
    mesh.castShadow = mesh.receiveShadow = true
    mesh.layers.enable(CLOSE)
    this.object.add(mesh)
  }

  update(): void {
    this.flock.begin()
    for (const c of this.near) {
      const y = this.groundAt(c.x, c.z), e = 0.12
      at.position.set(c.x, y - c.size * 0.26 * c.dug, c.z)
      at.rotation.set(atan2(y - this.groundAt(c.x, c.z + e), e), c.yaw + PI, atan2(this.groundAt(c.x + e, c.z) - y, e), 'XZY')
      at.scale.setScalar(c.size)
      this.flock.add(at, c.step, c.guard)
    }
    this.flock.end()
  }
}
