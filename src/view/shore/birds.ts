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
import type { Flight } from '../../site/site'
import type { Frame, Layer } from '../stage'

const { sin: S, cos: C, PI, hypot, max } = Math

interface Plumage {
  /** Half the wing span in metres, and the length of bill and body as a share of it. */
  span: number
  bill: number
  body: number
  back: number
  tips: number
  belly: number
  head: number
  beak: number
  /** Metres a second, and wing beats a second. */
  speed: number
  beat: number
}

const PLUMAGE: Record<Flight['kind'], Plumage> = {
  pelican: { span: 1.05, bill: 0.34, body: 0.5, back: 0x6f6355, tips: 0x2e2a28, belly: 0x5a5048, head: 0xd9cdb0, beak: 0x8d7f63, speed: 9, beat: 1.3 },
  gull: { span: 0.66, bill: 0.1, body: 0.42, back: 0x8f979d, tips: 0x26282b, belly: 0xe9e8e3, head: 0xe9e8e3, beak: 0xd6a53a, speed: 7.5, beat: 2.2 },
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

export function gullGeometry() {
  return bird(PLUMAGE.gull).scale(0.66, 0.66, 0.66)
}

interface Flock {
  flight: Flight
  look: Plumage
  mesh: InstancedMesh
  wings: InstancedBufferAttribute
}

const at = new Object3D()

/** Sea birds that follow the same rounds day after day, and are gone at night. */
export class Birds implements Layer {
  readonly object = new Group()
  private readonly flocks: Flock[]
  private readonly time = uniform(0)

  constructor(flights: readonly Flight[]) {
    this.flocks = flights.map((flight) => {
      const look = PLUMAGE[flight.kind]
      const geometry = bird(look)
      const wings = new InstancedBufferAttribute(new Float32Array(flight.count * 2), 2)
      geometry.setAttribute('wings', wings)
      const beat = attribute('wings', 'vec2')
      const material = new MeshLambertNodeMaterial({ side: DoubleSide })
      const out = positionGeometry.x.abs()
      const phase = this.time.mul(look.beat * 2 * PI).add(beat.x).sub(out.mul(0.9))
      const lift = sin(phase).mul(beat.y).add(0.1).mul(out.pow(1.3)).mul(0.5)
      material.positionNode = positionLocal.add(vec3(0, lift.mul(look.span), 0))
      material.colorNode = vertexColor()
      const mesh = new InstancedMesh(geometry, material, flight.count)
      mesh.frustumCulled = false
      this.object.add(mesh)
      return { flight, look, mesh, wings }
    })
  }

  update({ time, light }: Frame): void {
    this.object.visible = light.night.value < 0.5
    if (!this.object.visible) return
    this.time.value = time % 1000
    for (const { flight, look, mesh, wings } of this.flocks) {
      const { x, z, radius, height, count, kind } = flight
      const line = kind === 'pelican'
      for (let n = 0; n < count; n++) {
        // Pelicans fly in a string. Gulls circle each in their own way.
        const wide = radius * (line ? 1 : 0.45 + 0.55 * ((n * 0.618) % 1))
        const way = line || n % 3 ? 1 : -1
        const along = (time * look.speed) / wide + (line ? (-n * 2.3) / wide : n * 2.4)
        const spot = (a: number) => {
          const r = wide * (1 + 0.22 * S(2 * a + n * Number(!line)))
          return [x + C(a * way) * r, z + S(a * way) * r * 0.62] as const
        }
        const [px, pz] = spot(along)
        const [qx, qz] = spot(along + 0.02)
        const yaw = Math.atan2(px - qx, pz - qz)
        const rise = line ? 0.6 * S(along * 5) : 3.5 * S(along * 1.7 + n * 1.3)
        at.position.set(px, max(1, height + rise + (line ? 0 : (n % 4) * 1.6)), pz)
        const bank = (way * look.speed ** 2) / (9.8 * hypot(wide, 12))
        at.rotation.set(0, yaw, bank, 'YXZ')
        at.scale.setScalar(look.span)
        at.updateMatrix()
        mesh.setMatrixAt(n, at.matrix)
        // A few beats, then a long glide, passed down the line.
        const work = S(time * 0.9 - n * (line ? 0.5 : 2.1))
        wings.setXY(n, n * (line ? -0.5 : 1.9), Math.min(1, max(0.04, work * 2.2)))
      }
      mesh.instanceMatrix.needsUpdate = wings.needsUpdate = true
    }
  }
}
