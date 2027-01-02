import {
  BufferAttribute, Color, CylinderGeometry, Group, InstancedMesh, MeshStandardNodeMaterial, Object3D, SphereGeometry, type BufferGeometry,
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Crayfish } from '../../life/crayfish'
import { CLOSE } from '../shadows'
import type { Layer } from '../stage'

const ROOM = 40
/** Joints of the tail. */
const JOINTS = 6

const SHELL = 0x5a4630, DARK = 0x33261a, LIMB = 0x6b4f33, CLAW = 0x6a4a31, RED = 0x8c3a22, PALE = 0xbfd0c4

function part(list: BufferGeometry[], g: BufferGeometry, hex: number, under = hex): void {
  const p = g.getAttribute('position')
  const n = g.getAttribute('normal')
  const a = new Color(hex), b = new Color(under), c = new Color()
  const colours = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const mottle = 0.86 + 0.28 * Math.abs(Math.sin(p.getX(i) * 91 + p.getZ(i) * 67 + p.getY(i) * 43))
    c.copy(a).lerp(b, Math.max(0, -n.getY(i))).multiplyScalar(mottle).toArray(colours, i * 3)
  }
  g.setAttribute('color', new BufferAttribute(colours, 3))
  g.deleteAttribute('uv')
  list.push(g.index ? g.toNonIndexed() : g)
}
const ball = (x: number, y: number, z: number, wide = 10, high = 7) => new SphereGeometry(1, wide, high).scale(x, y, z)
/** A thin limb from one point to another. */
function limb(from: [number, number, number], to: [number, number, number], r: number, end = r * 0.5): BufferGeometry {
  const at = new Object3D()
  const long = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
  at.position.set(...from)
  at.lookAt(...to)
  at.updateMatrix()
  return new CylinderGeometry(end, r, long, 5, 1).translate(0, long / 2, 0).rotateX(Math.PI / 2).applyMatrix4(at.matrix)
}

/** One unit from the tip of the snout to the end of the tail, facing north, standing on the ground. */
function front(): BufferGeometry {
  const list: BufferGeometry[] = []
  part(list, ball(0.088, 0.078, 0.225, 14, 10).translate(0, 0.1, -0.24), SHELL, LIMB)
  part(list, ball(0.068, 0.06, 0.13, 12, 8).translate(0, 0.105, -0.37), SHELL, LIMB)
  part(list, new CylinderGeometry(0.002, 0.034, 0.13, 6).scale(1, 1, 0.5).rotateX(-Math.PI / 2).translate(0, 0.125, -0.52), DARK)
  for (const s of [-1, 1]) {
    part(list, ball(0.014, 0.014, 0.014, 8, 6).translate(s * 0.045, 0.14, -0.475), 0x0c0a08)
    part(list, limb([s * 0.03, 0.105, -0.5], [s * 0.2, 0.2, -0.78], 0.006, 0.003), LIMB)
    part(list, limb([s * 0.2, 0.2, -0.78], [s * 0.44, 0.16, -0.92], 0.003, 0.0012), LIMB)
    part(list, limb([s * 0.02, 0.11, -0.52], [s * 0.05, 0.14, -0.66], 0.004, 0.0015), LIMB)
    for (let k = 0; k < 4; k++) {
      const z = -0.33 + k * 0.07
      const reach = z + (k - 1.4) * 0.07
      part(list, limb([s * 0.06, 0.07, z], [s * 0.17, 0.125, (z + reach) / 2], 0.0125, 0.009), LIMB)
      part(list, limb([s * 0.17, 0.125, (z + reach) / 2], [s * 0.245, 0.002, reach], 0.009, 0.0035), CLAW)
    }
  }
  return mergeGeometries(list)
}

/** Both claws, about the shoulder. */
function claws(): BufferGeometry {
  const list: BufferGeometry[] = []
  for (const s of [-1, 1]) {
    part(list, limb([s * 0.05, 0, 0], [s * 0.14, 0.02, -0.09], 0.02, 0.022), LIMB)
    part(list, limb([s * 0.14, 0.02, -0.09], [s * 0.12, 0.015, -0.19], 0.024, 0.028), LIMB)
    part(list, ball(0.05, 0.03, 0.098, 12, 8).rotateY(s * 0.12).translate(s * 0.125, 0.012, -0.275), CLAW, RED)
    // The two fingers, with the pale signal at their hinge.
    part(list, ball(0.023, 0.018, 0.088, 8, 6).rotateY(s * 0.2).translate(s * 0.148, 0.012, -0.405), CLAW, RED)
    part(list, ball(0.018, 0.016, 0.08, 8, 6).rotateY(s * -0.24).translate(s * 0.092, 0.012, -0.4), CLAW, RED)
    part(list, ball(0.017, 0.012, 0.017, 8, 6).translate(s * 0.116, 0.034, -0.335), PALE)
  }
  return mergeGeometries(list)
}

function joint(): BufferGeometry {
  const list: BufferGeometry[] = []
  part(list, ball(0.074, 0.056, 0.047, 12, 8), SHELL, LIMB)
  for (const s of [-1, 1]) part(list, ball(0.012, 0.03, 0.022, 6, 5).translate(s * 0.066, -0.03, 0.008), DARK)
  return mergeGeometries(list)
}

function fan(): BufferGeometry {
  const list: BufferGeometry[] = []
  for (const a of [-0.85, -0.42, 0, 0.42, 0.85]) part(list, ball(0.032, 0.008, 0.07, 8, 5).translate(0, 0, 0.065).rotateY(a), a ? LIMB : SHELL, RED)
  return mergeGeometries(list)
}

/** Draws those crayfish that are near. */
export class Crayfishes implements Layer {
  readonly object = new Group()
  private readonly front: InstancedMesh
  private readonly claws: InstancedMesh
  private readonly joints: InstancedMesh
  private readonly fans: InstancedMesh
  private readonly body = new Object3D()
  private readonly piece = new Object3D()

  constructor(private readonly near: readonly Crayfish[], private readonly groundAt: (x: number, z: number) => number) {
    const material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55 })
    const make = (g: BufferGeometry, room: number) => {
      const mesh = new InstancedMesh(g, material, room)
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.castShadow = mesh.receiveShadow = true
      mesh.layers.set(CLOSE)
      this.object.add(mesh)
      return mesh
    }
    this.front = make(front(), ROOM)
    this.claws = make(claws(), ROOM)
    this.joints = make(joint(), ROOM * JOINTS)
    this.fans = make(fan(), ROOM)
    this.piece.rotation.order = 'YXZ'
  }

  update(): void {
    const { body, piece } = this
    let n = 0
    for (const c of this.near) {
      if (c.out <= 0.02 || n === ROOM) continue
      const x = c.underX + (c.x - c.underX) * c.out, z = c.underZ + (c.z - c.underZ) * c.out
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw), d = c.length * 0.4
      const ahead = this.groundAt(x - s * d, z - k * d), behind = this.groundAt(x + s * d, z + k * d)
      const swim = c.flight > 0 ? 0.25 * Math.min(1, c.flight * 2) : 0
      body.position.set(x, (ahead + behind) / 2 + swim * 0.5, z)
      body.rotation.set(Math.atan2(ahead - behind, 2 * d), c.yaw, 0.03 * Math.sin(c.step * 6), 'YXZ')
      body.scale.setScalar(c.length)
      body.updateMatrix()
      this.front.setMatrixAt(n, body.matrix)
      const put = (mesh: InstancedMesh, i: number) => {
        piece.updateMatrix()
        piece.matrix.premultiply(body.matrix)
        mesh.setMatrixAt(i, piece.matrix)
      }
      piece.scale.setScalar(1)
      piece.position.set(0, 0.085, -0.4)
      piece.rotation.set(c.guard * 0.75 - 0.06 + 0.03 * Math.sin(c.step * 3), 0, 0)
      put(this.claws, n)
      // Each joint turns a little further under than the one before.
      let y = 0.1, along = -0.045, a = 0.04
      for (let j = 0; j < JOINTS; j++) {
        a += c.curl * 0.5 + 0.035
        y -= Math.sin(a) * 0.066
        along += Math.cos(a) * 0.066
        piece.position.set(0, y, along)
        piece.rotation.set(a, 0, 0)
        piece.scale.set(1 - j * 0.07, 1 - j * 0.08, 1)
        put(this.joints, n * JOINTS + j)
      }
      piece.scale.setScalar(1)
      piece.position.set(0, y - Math.sin(a) * 0.03, along + Math.cos(a) * 0.03)
      put(this.fans, n)
      n++
    }
    this.show(this.front, n)
    this.show(this.claws, n)
    this.show(this.joints, n * JOINTS)
    this.show(this.fans, n)
  }

  private show(mesh: InstancedMesh, count: number): void {
    mesh.count = count
    mesh.visible = count > 0
    mesh.instanceMatrix.needsUpdate = count > 0
  }
}
