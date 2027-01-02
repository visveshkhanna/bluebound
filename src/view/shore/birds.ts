import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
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
import { mannerOf, perch, WAYS, type Perch } from '../../life/birds'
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
  /** Dark top of the head, pale patch near the wing tips, and how deep the tail is forked. */
  cap?: number
  flash?: number
  fork?: number
  legs?: number
  /** Width of the wings as a share of the usual. */
  slim?: number
}

const PLUMAGE: Record<Flight['kind'], Plumage> = {
  pelican: { bill: 0.34, body: 0.5, back: 0x6f6355, tips: 0x2e2a28, belly: 0x5a5048, head: 0xd9cdb0, beak: 0x8d7f63, beat: 1.3 },
  gull: { bill: 0.1, body: 0.42, back: 0x8f979d, tips: 0x26282b, belly: 0xe9e8e3, head: 0xe9e8e3, beak: 0xd6a53a, beat: 2.2 },
  osprey: { bill: 0.07, body: 0.36, back: 0x3d2f26, tips: 0x1f1a17, belly: 0xe6e1d6, head: 0xe8e4da, beak: 0x23211f, beat: 1.5 },
  merganser: { bill: 0.16, body: 0.9, back: 0x6f757a, tips: 0x3f4347, belly: 0x9c9d99, head: 0x5e2f1c, beak: 0x9a4325, beat: 0 },
  skua: { bill: 0.09, body: 0.42, back: 0x453a30, tips: 0x2a2420, belly: 0x5f5346, head: 0x4c4136, beak: 0x1c1a18, beat: 2, flash: 0xe4ddd0, legs: 0x1e1b19 },
  sheathbill: { bill: 0.1, body: 0.52, back: 0xf1f0ec, tips: 0xe8e7e2, belly: 0xf1f0ec, head: 0xf4f2ee, beak: 0xb59a72, beat: 3, legs: 0x5d6068 },
  giantPetrel: { bill: 0.12, body: 0.42, back: 0x5f574f, tips: 0x403a35, belly: 0x7b7268, head: 0xa89f92, beak: 0xcdbd8c, beat: 0.9, slim: 0.72, legs: 0x4a4642 },
  snowPetrel: { bill: 0.06, body: 0.4, back: 0xf6f6f4, tips: 0xefefee, belly: 0xfafaf8, head: 0xf8f8f6, beak: 0x141416, beat: 4.2, slim: 0.82 },
  tern: { bill: 0.15, body: 0.42, back: 0xb9bec3, tips: 0x9aa0a6, belly: 0xc9ccce, head: 0xf0f0ee, beak: 0xb3261d, beat: 3.4, cap: 0x17181a, fork: 1, slim: 0.7 },
}

/** Faces north, with wings of a span of one to each side. */
function bird({ bill, body, back, tips, belly, head, beak, cap, flash, fork = 0, slim = 1 }: Plumage): BufferGeometry {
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
  paint(new SphereGeometry(1, 8, 6).scale(0.05, 0.05, 0.085).translate(0, 0.055, -body * 0.68), (_, y, z) => (cap !== undefined && y > 0.06 && z < 1 ? cap : head))
  paint(new SphereGeometry(1, 8, 6).scale(0.055, 0.055, 0.13).rotateX(0.25).translate(0, 0.035, -body * 0.5), () => head)
  paint(new SphereGeometry(1, 6, 4).scale(0.018, 0.026, bill * 0.55).translate(0, 0.04, -body * 0.66 - bill * 0.5), () => beak)
  for (const side of [-1, 1]) {
    const wing = new BufferGeometry()
    const position: number[] = []
    const edge = (t: number) => {
      // Swept forward to the wrist, and back from there to the tip.
      const lead = t < 0.45 ? -0.13 - t * 0.24 : -0.238 + (t - 0.45) * 0.62
      const wide = 0.27 * slim * (1 - 0.72 * t ** 2.2)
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
    paint(wing, (x) => (flash !== undefined && Math.abs(x) > 0.58 && Math.abs(x) < 0.8 ? flash : Math.abs(x) > 0.72 ? tips : back))
  }
  const tail = new BufferGeometry()
  tail.setAttribute('position', new BufferAttribute(new Float32Array([0, 0.02, body * 0.4, -0.1, 0.01, body * (0.9 + 0.45 * fork), 0, 0.012, body * (0.9 - 0.1 * fork), 0, 0.02, body * 0.4, 0, 0.012, body * (0.9 - 0.1 * fork), 0.1, 0.01, body * (0.9 + 0.45 * fork)]), 3))
  tail.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3))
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

/** On its feet, facing north, one unit from breast to tail. The legs are below a height of 0.24. */
function stander({ bill, back, tips, belly, head, beak, cap, legs = 0x3a3836 }: Plumage): BufferGeometry {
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
  const ball = (x: number, y: number, z: number) => new SphereGeometry(1, 16, 11).scale(x, y, z)
  add(ball(0.185, 0.2, 0.4).rotateX(0.22).translate(0, 0.41, 0), (_, y) => (y > 0.48 ? back : belly))
  add(ball(0.13, 0.16, 0.2).rotateX(-0.5).translate(0, 0.56, -0.27), (_, y) => (y > 0.64 ? head : belly))
  add(ball(0.095, 0.1, 0.12).translate(0, 0.71, -0.37), (_, y) => (cap !== undefined && y > 0.72 ? cap : head))
  add(ball(0.03, 0.036, bill * 0.75).translate(0, 0.695, -0.46 - bill * 0.4), () => beak)
  add(ball(0.09, 0.025, 0.2).rotateX(0.2).translate(0, 0.37, 0.43), () => tips)
  for (const e of [-1, 1]) {
    // Folded wings, whose tips cross over the tail.
    add(ball(0.036, 0.13, 0.36).rotateX(0.2).rotateY(e * -0.07).translate(e * 0.15, 0.455, 0.08), (_, __, z) => (z > 0.28 ? tips : back))
    add(ball(0.013, 0.016, 0.016).translate(e * 0.085, 0.73, -0.41), () => 0x0d0c0b)
    add(new CylinderGeometry(0.014, 0.017, 0.26, 6).translate(e * 0.075, 0.13, 0.02), () => legs)
    for (const a of [-0.5, 0, 0.5]) add(ball(0.012, 0.01, 0.07).translate(0, 0, -0.06).rotateY(a).translate(e * 0.075, 0.008, 0.01), () => legs)
  }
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
  /** Whether a kind is here at this time of year. */
  present: (name: string) => boolean = () => true

  constructor(flights: readonly Flight[], private readonly waterAt: (x: number, z: number) => number, private readonly groundAt: (x: number, z: number) => number) {
    this.flocks = flights.map((flight) => {
      const look = PLUMAGE[flight.kind]
      const { span } = WAYS[flight.kind]
      const manner = mannerOf(flight)
      const geometry = manner === 'walk' ? stander(look) : manner === 'paddle' ? duck(look) : bird(look)
      const wings = new InstancedBufferAttribute(new Float32Array(flight.count * 2), 2)
      geometry.setAttribute('wings', wings)
      const beat = attribute('wings', 'vec2')
      const material = new MeshLambertNodeMaterial({ side: DoubleSide })
      const out = positionGeometry.x.abs()
      const phase = this.time.mul(look.beat * 2 * PI).add(beat.x).sub(out.mul(0.9))
      const lift = sin(phase).mul(beat.y).add(0.1).mul(out.pow(1.3)).mul(0.5)
      if (manner === 'walk') {
        // The legs swing by turns.
        const below = positionGeometry.y.mul(-1).add(0.24).max(0)
        material.positionNode = positionLocal.add(vec3(0, 0, sin(this.time.mul(11).add(beat.x)).mul(positionGeometry.x.sign()).mul(beat.y).mul(below).mul(0.75).mul(WAYS[flight.kind].span)))
      } else if (manner !== 'paddle') material.positionNode = positionLocal.add(vec3(0, lift.mul(span), 0))
      material.colorNode = vertexColor()
      if (manner === 'walk') {
        // Rows of feathers.
        const { x, y, z } = positionGeometry
        material.colorNode = vertexColor().rgb.mul(sin(z.mul(74).add(sin(y.mul(52).add(x.mul(40))).mul(1.8))).mul(0.06).add(0.97))
      }
      const mesh = new InstancedMesh(geometry, material, flight.count)
      mesh.frustumCulled = false
      mesh.castShadow = manner === 'walk'
      this.object.add(mesh)
      return { flight, mesh, wings }
    })
  }

  update({ time, light, camera }: Frame): void {
    this.object.visible = light.night.value < 0.5
    if (!this.object.visible) return
    this.time.value = time % 1000
    for (const { flight, mesh, wings } of this.flocks) {
      const { span, name } = WAYS[flight.kind]
      mesh.visible = !name || this.present(name)
      if (!mesh.visible) continue
      const manner = mannerOf(flight)
      const line = manner === 'string'
      for (let n = 0; n < flight.count; n++) {
        const { x, y, z, yaw, bank } = perch(flight, n, time, spot)
        if (manner === 'paddle') {
          at.position.set(x, this.waterAt(x, z), z)
          at.rotation.set(0.03 * S(time * 2.3 + n), yaw, 0.04 * S(time * 1.9 + n * 2), 'YXZ')
          at.scale.setScalar(n ? span * 0.5 : span)
        } else if (manner === 'walk') {
          // It steps out of the way of whoever comes too close.
          const dx = x - camera.position.x, dz = z - camera.position.z
          const near = Math.hypot(dx, dz) || 1
          const aside = max(0, 1.5 - near) / near
          const u = x + dx * aside, v = z + dz * aside
          const peck = bank ? 0 : max(0, S(time * 0.9 + n * 2.4) - 0.72) * 2.4
          at.position.set(u, this.groundAt(u, v) + 0.015 * span * bank * Math.abs(S(time * 11)), v)
          at.rotation.set(-peck, yaw, 0, 'YXZ')
          at.scale.setScalar(flight.kind === 'sheathbill' ? 0.4 : 0.58)
          wings.setXY(n, n * 1.9, bank)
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
