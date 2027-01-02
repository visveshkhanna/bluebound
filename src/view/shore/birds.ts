import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshLambertNodeMaterial,
  Object3D,
  SphereGeometry,
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { attribute, positionGeometry, positionLocal, sin, uniform, vec3, vertexColor } from 'three/tsl'
import { perch, WAYS, type Perch } from '../../life/birds'
import type { Flight } from '../../site/site'
import type { Frame, Layer } from '../stage'

const { sin: S, PI, max } = Math

interface Plumage {
  /** Length of bill and body as a share of half the wing span. */
  bill: number
  body: number
  back: number
  tips: number
  belly: number
  head: number
  beak: number
  /** Wing beats a second. */
  beat: number
}

const PLUMAGE: Record<Flight['kind'], Plumage> = {
  pelican: { bill: 0.34, body: 0.5, back: 0x6f6355, tips: 0x2e2a28, belly: 0x5a5048, head: 0xd9cdb0, beak: 0x8d7f63, beat: 1.3 },
  gull: { bill: 0.1, body: 0.42, back: 0x8f979d, tips: 0x26282b, belly: 0xe9e8e3, head: 0xe9e8e3, beak: 0xd6a53a, beat: 2.2 },
  osprey: { bill: 0.07, body: 0.36, back: 0x3d2f26, tips: 0x1f1a17, belly: 0xe6e1d6, head: 0xe8e4da, beak: 0x23211f, beat: 1.5 },
  merganser: { bill: 0.16, body: 0.9, back: 0x6f757a, tips: 0x3f4347, belly: 0x9c9d99, head: 0x5e2f1c, beak: 0x9a4325, beat: 0 },
}

/** Faces north, with wings of a span of one to each side. */
function bird({ bill, body, back, tips, belly, head, beak }: Plumage): BufferGeometry {
  const parts: BufferGeometry[] = []
  const paint = (g: BufferGeometry, pick: (x: number, y: number, z: number) => number) => {
    const p = g.getAttribute('position')
    const rgb = new Color()
    const colours = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) rgb.setHex(pick(p.getX(i), p.getY(i), p.getZ(i))).toArray(colours, i * 3)
    g.setAttribute('color', new BufferAttribute(colours, 3))
    g.deleteAttribute('uv')
    parts.push(g.index ? g.toNonIndexed() : g)
  }
  paint(new SphereGeometry(1, 10, 7).scale(0.1, 0.085, body * 0.62), (_, y) => (y > 0.02 ? back : belly))
  paint(new SphereGeometry(1, 8, 6).scale(0.05, 0.05, 0.085).translate(0, 0.055, -body * 0.68), () => head)
  paint(new SphereGeometry(1, 8, 6).scale(0.055, 0.055, 0.13).rotateX(0.25).translate(0, 0.035, -body * 0.5), () => head)
  paint(new SphereGeometry(1, 6, 4).scale(0.018, 0.026, bill * 0.55).translate(0, 0.04, -body * 0.66 - bill * 0.5), () => beak)
  for (const side of [-1, 1]) {
    const wing = new BufferGeometry()
    const position: number[] = []
    const edge = (t: number) => {
      // Swept forward to the wrist, and back from there to the tip.
      const lead = t < 0.45 ? -0.13 - t * 0.24 : -0.238 + (t - 0.45) * 0.62
      const wide = 0.27 * (1 - 0.72 * t ** 2.2)
      return [lead, lead + wide] as const
    }
    for (let i = 0; i < 8; i++) {
      const [a, b] = [i / 8, (i + 1) / 8]
      const [p, q] = edge(a)
      const [r, s] = edge(b)
      position.push(side * a, 0.03, p, side * a, 0.02, q, side * b, 0.03, r, side * b, 0.03, r, side * a, 0.02, q, side * b, 0.02, s)
    }
    wing.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    wing.setAttribute('normal', new BufferAttribute(new Float32Array(position.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3))
    paint(wing, (x) => (Math.abs(x) > 0.72 ? tips : back))
  }
  const tail = new BufferGeometry()
  tail.setAttribute('position', new BufferAttribute(new Float32Array([0, 0.02, body * 0.4, -0.1, 0.01, body * 0.9, 0.1, 0.01, body * 0.9]), 3))
  tail.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3))
  paint(tail, () => belly)
  return mergeGeometries(parts)
}

/** Afloat, facing north, one unit from breast to tail's root. */
function duck({ bill, back, tips, belly, head, beak }: Plumage): BufferGeometry {
  const parts: BufferGeometry[] = []
  const rgb = new Color()
  const add = (g: BufferGeometry, pick: (x: number, y: number, z: number) => number) => {
    const p = g.getAttribute('position')
    const colours = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) rgb.setHex(pick(p.getX(i), p.getY(i), p.getZ(i))).toArray(colours, i * 3)
    g.setAttribute('color', new BufferAttribute(colours, 3))
    g.deleteAttribute('uv')
    parts.push(g.index ? g.toNonIndexed() : g)
  }
  add(new SphereGeometry(1, 16, 10).scale(0.3, 0.24, 0.92).translate(0, 0.08, 0.05), (_, y, z) => (y < 0.1 || z < -0.62 ? belly : y > 0.24 ? back : z > 0.3 ? tips : back))
  for (const side of [-1, 1]) {
    add(new SphereGeometry(1, 12, 8).scale(0.09, 0.15, 0.62).rotateX(-0.06).translate(side * 0.22, 0.17, 0.25), (_, y, z) => (y < 0.12 ? belly : z > 0.55 ? tips : back))
  }
  add(new SphereGeometry(1, 8, 5).scale(0.17, 0.035, 0.34).rotateX(0.1).translate(0, 0.16, 1.02), () => tips)
  add(new SphereGeometry(1, 10, 8).scale(0.105, 0.27, 0.12).rotateX(-0.25).translate(0, 0.36, -0.68), (_, y) => (y < 0.3 ? belly : head))
  add(new SphereGeometry(1, 12, 9).scale(0.115, 0.115, 0.2).translate(0, 0.6, -0.78), (_, y, z) => (y < 0.55 && z < -0.72 ? belly : head))
  // A ragged crest at the back of the head.
  for (const [y, z] of [[0.64, -0.56], [0.58, -0.54], [0.52, -0.57]] as const) add(new SphereGeometry(1, 6, 4).scale(0.03, 0.026, 0.13).rotateX(-0.3).translate(0, y, z), () => head)
  add(new SphereGeometry(1, 8, 5).scale(0.028, 0.03, bill).translate(0, 0.575, -0.96 - bill * 0.55), () => beak)
  for (const side of [-1, 1]) add(new SphereGeometry(1, 6, 5).scale(0.016, 0.02, 0.02).translate(side * 0.1, 0.63, -0.86), () => 0x1a1210)
  return mergeGeometries(parts)
}

export function gullGeometry() {
  return bird(PLUMAGE.gull).scale(0.66, 0.66, 0.66)
}

interface Flock {
  flight: Flight
  mesh: InstancedMesh
  wings: InstancedBufferAttribute
}

const at = new Object3D()
const spot: Perch = { x: 0, y: 0, z: 0, yaw: 0, bank: 0 }

/** Birds that follow the same rounds day after day, and are gone at night. */
export class Birds implements Layer {
  readonly object = new Group()
  private readonly flocks: Flock[]
  private readonly time = uniform(0)

  constructor(flights: readonly Flight[], private readonly waterAt: (x: number, z: number) => number) {
    this.flocks = flights.map((flight) => {
      const look = PLUMAGE[flight.kind]
      const { span, manner } = WAYS[flight.kind]
      const geometry = manner === 'paddle' ? duck(look) : bird(look)
      const wings = new InstancedBufferAttribute(new Float32Array(flight.count * 2), 2)
      geometry.setAttribute('wings', wings)
      const beat = attribute('wings', 'vec2')
      const material = new MeshLambertNodeMaterial({ side: DoubleSide })
      const out = positionGeometry.x.abs()
      const phase = this.time.mul(look.beat * 2 * PI).add(beat.x).sub(out.mul(0.9))
      const lift = sin(phase).mul(beat.y).add(0.1).mul(out.pow(1.3)).mul(0.5)
      if (manner !== 'paddle') material.positionNode = positionLocal.add(vec3(0, lift.mul(span), 0))
      material.colorNode = vertexColor()
      const mesh = new InstancedMesh(geometry, material, flight.count)
      mesh.frustumCulled = false
      this.object.add(mesh)
      return { flight, mesh, wings }
    })
  }

  update({ time, light }: Frame): void {
    this.object.visible = light.night.value < 0.5
    if (!this.object.visible) return
    this.time.value = time % 1000
    for (const { flight, mesh, wings } of this.flocks) {
      const { manner, span } = WAYS[flight.kind]
      const line = manner === 'string'
      for (let n = 0; n < flight.count; n++) {
        const { x, y, z, yaw, bank } = perch(flight, n, time, spot)
        if (manner === 'paddle') {
          at.position.set(x, this.waterAt(x, z), z)
          at.rotation.set(0.03 * S(time * 2.3 + n), yaw, 0.04 * S(time * 1.9 + n * 2), 'YXZ')
          at.scale.setScalar(n ? span * 0.5 : span)
        } else {
          at.position.set(x, y, z)
          at.rotation.set(0, yaw, bank, 'YXZ')
          at.scale.setScalar(span)
          // A few beats, then a long glide, passed down the line.
          const work = S(time * (manner === 'soar' ? 0.35 : 0.9) - n * (line ? 0.5 : 2.1)) - (manner === 'soar' ? 0.55 : 0)
          wings.setXY(n, n * (line ? -0.5 : 1.9), Math.min(1, max(0.04, work * 2.2)))
        }
        at.updateMatrix()
        mesh.setMatrixAt(n, at.matrix)
      }
      mesh.instanceMatrix.needsUpdate = wings.needsUpdate = true
    }
  }
}
