import {
  CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardNodeMaterial, Object3D, Quaternion, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3,
  type BufferGeometry, type Node,
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { materialColor, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, vec3 } from 'three/tsl'
import type { Basker, Trunk } from '../../life/baskers'
import { cooterParts, HIPS } from '../life/large/cooters'
import { randomAt } from '../reef/reef'
import { CLOSE, STILL } from '../shadows'
import type { Frame, Layer } from '../stage'

const { sin, cos, PI, hypot, min } = Math
const UP = new Vector3(0, 1, 0)

function bough(from: Vector3, to: Vector3, thick: number, thin: number, sides: number, wander = 0, rand = () => 0.5): BufferGeometry {
  const way = to.clone().sub(from)
  const long = way.length()
  const g = new CylinderGeometry(thin, thick, long, sides, Math.max(1, Math.round(long * 2.2))).translate(0, long / 2, 0)
  const p = g.getAttribute('position'), map = g.getAttribute('uv')
  const a = rand() * 6, b = rand() * 6
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const turn = Math.atan2(p.getZ(i), p.getX(i))
    const swell = 1 + 0.09 * sin(turn * 3 + y * 0.8 + a) + 0.07 * sin(y * 2.3 + b)
    const off = wander * sin((y / long) * PI)
    p.setXYZ(i, p.getX(i) * swell + off * cos(a), y, p.getZ(i) * swell + off * sin(a))
    map.setXY(i, map.getX(i) * 2, y * 0.75)
  }
  g.applyMatrix4(new Matrix4().compose(from, new Quaternion().setFromUnitVectors(UP, way.normalize()), new Vector3(1, 1, 1)))
  g.computeVertexNormals()
  return g
}

/** Trees that fell into the river, with the stubs of their boughs. */
export class Logs implements Layer {
  readonly object: Mesh

  constructor(trunks: readonly Trunk[]) {
    const parts: BufferGeometry[] = []
    trunks.forEach((t, n) => {
      const rand = randomAt(n + 31, 7)
      const a = new Vector3(t.ax, t.ay, t.az), b = new Vector3(t.bx, t.by, t.bz)
      // The thick end is the one on the bank.
      const [foot, tip] = t.ay > t.by ? [a, b] : [b, a]
      const way = tip.clone().sub(foot)
      const on = (k: number) => foot.clone().addScaledVector(way, k)
      parts.push(bough(on(-0.06), on(1.04), t.thick * 1.08, t.thick * 0.66, 14, 0.12, rand))
      const side = new Vector3(-way.z, 0, way.x).normalize()
      for (let k = 0; k < 5; k++) {
        const from = on(0.35 + 0.15 * k + rand() * 0.06)
        const out = side.clone().multiplyScalar(k % 2 ? 1 : -1).multiplyScalar(0.6 + rand() * 0.6).add(new Vector3(0, rand() * 1.3 - 0.35, 0)).addScaledVector(way, 0.4 / way.length())
        parts.push(bough(from, from.clone().addScaledVector(out, 0.6 + rand() * 1.5), t.thick * 0.3, t.thick * (0.06 + rand() * 0.08), 7, 0.1, rand))
      }
      for (let k = 0; k < 7; k++) {
        const turn = (k / 7) * 2 * PI + rand()
        const from = on(-0.05)
        const out = side.clone().multiplyScalar(cos(turn)).add(new Vector3(0, sin(turn), 0)).addScaledVector(way, (-0.35 - rand() * 0.4) / way.length())
        parts.push(bough(from, from.clone().addScaledVector(out, t.thick * (1.7 + rand() * 1.6)), t.thick * 0.34, 0.025, 6, 0.06, rand))
      }
    })
    const map = new TextureLoader().load(`${import.meta.env.BASE_URL}ground/cypress_bark.webp`)
    map.colorSpace = SRGBColorSpace
    map.wrapS = map.wrapT = RepeatWrapping
    map.anisotropy = 4
    const wood = new MeshStandardNodeMaterial({ map, roughness: 0.9 })
    const { y } = positionWorld
    const old = materialColor.rgb.mul(vec3(0.92, 0.9, 0.86))
    const moss = smoothstep(0.35, 0.9, normalWorld.y.add(mx_noise_float(positionWorld.mul(2.1)).mul(0.9))).mul(smoothstep(0.1, 0.35, y)).mul(0.6)
    // Dark where the water wets it, and furred with algae below.
    const wet = smoothstep(0.16, 0.03, y)
    const fur = smoothstep(-0.05, -0.3, y)
    wood.colorNode = mix(mix(mix(old, vec3(0.1, 0.13, 0.035), moss), old.mul(0.45), wet), vec3(0.085, 0.085, 0.035), fur.mul(0.75)) as Node<'vec3'>
    wood.roughnessNode = wet.mul(0.5).oneMinus().mul(0.92)
    this.object = new Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), wood)
    this.object.castShadow = this.object.receiveShadow = true
    this.object.layers.enable(STILL)
  }
}

/** Turtles in the sun, with their necks out and their legs spread. */
export class Sunners implements Layer {
  readonly object = new Group()
  private readonly shells: InstancedMesh
  private readonly heads: InstancedMesh
  private readonly legs: InstancedMesh[]
  private readonly body = new Object3D()
  private readonly piece = new Object3D()

  constructor(private readonly all: readonly Basker[]) {
    const parts = cooterParts()
    const make = (g: BufferGeometry, m: MeshStandardNodeMaterial) => {
      const mesh = new InstancedMesh(g, m, all.length)
      mesh.frustumCulled = false
      mesh.castShadow = mesh.receiveShadow = true
      mesh.layers.set(CLOSE)
      this.object.add(mesh)
      return mesh
    }
    this.shells = make(parts.shell, parts.hard)
    this.heads = make(parts.head, parts.soft)
    this.legs = parts.legs.map((g) => make(g, parts.soft))
    this.body.rotation.order = this.piece.rotation.order = 'YXZ'
  }

  update({ time, camera }: Frame): void {
    const { body, piece } = this
    let n = 0
    for (const b of this.all) {
      if (b.up <= 0 || hypot(b.x - camera.position.x, b.z - camera.position.z) > 90) continue
      const gone = 1 - b.up
      // Over the edge nose first, and under.
      const off = gone * (0.45 + b.length)
      body.position.set(b.x + sin(b.yaw) * off, b.y + b.length * 0.09 - gone ** 2 * (b.y + 0.45), b.z + cos(b.yaw) * off)
      body.rotation.set(0.1 + 1.1 * min(1, gone * 1.6) * (b.state === 'climb' ? -0.6 : 1), b.yaw, 0.05 * sin(b.turn))
      body.scale.setScalar(b.length)
      body.updateMatrix()
      this.shells.setMatrixAt(n, body.matrix)
      const put = (mesh: InstancedMesh, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
        piece.position.set(x, y, z)
        piece.rotation.set(rx, ry, rz)
        piece.updateMatrix()
        piece.matrix.premultiply(body.matrix)
        mesh.setMatrixAt(n, piece.matrix)
      }
      const glance = 0.5 * sin(time * 0.13 + b.turn) * sin(time * 0.05 + b.turn * 3)
      put(this.heads, 0, 0.015, 0.25 + 0.13 * b.ease, -0.42 * b.ease, glance * b.ease, 0)
      this.legs.forEach((mesh, i) => {
        const [x, y, z] = HIPS[i]!
        const side = i % 2 ? -1 : 1
        const stretch = i > 1 ? 1.15 : -0.75
        const paddle = gone > 0 ? 0.6 * sin(time * 14 + i * 1.6) : 0
        put(mesh, x, y - 0.03, z, 0, side * (stretch * (0.5 + 0.5 * b.ease) + paddle), -side * 0.22)
      })
      n++
    }
    for (const mesh of [this.shells, this.heads, ...this.legs]) {
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}
