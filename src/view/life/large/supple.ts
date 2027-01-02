import {
  BufferAttribute, BufferGeometry, Euler, Group, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, MeshStandardNodeMaterial,
  Object3D, Quaternion, Vector3, type Node,
} from 'three/webgpu'
import { attribute, cos, cross, float, Fn, mat3, max, mix, normalGeometry, normalize, normalLocal, positionGeometry, sin, varying, vec3 } from 'three/tsl'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Animal } from '../../../life/minds/animal'
import type { Frame } from '../../stage'
import type { Kin } from './kin'

export type F = Node<'float'>
export type V3 = Node<'vec3'>
export type V4 = Node<'vec4'>

/** A cross-section: how far forward, the height of its middle, half its width, and its reach up and down. */
export type Ring = readonly [z: number, y: number, wide: number, up: number, down: number]
/** What moves a part: a flipper (-1 left, 1 right), the head, the tail, and a foot (-1, 1) or the lower jaw (2). Each grows to its full share along the part. */
export type Rig = (x: number, y: number, z: number) => readonly [flipper: number, head: number, tail: number, other: number]

/** Skin over cross-sections, rounded between them. `square` above 2 fills out the corners. */
export function loft(rings: readonly Ring[], around: number, between: number, rig: Rig, square = 2): BufferGeometry {
  const at = (t: number): number[] => {
    const i = Math.min(rings.length - 2, Math.floor(t)), f = t - i
    const p = (k: number) => rings[Math.min(rings.length - 1, Math.max(0, i + k))]!
    return [0, 1, 2, 3, 4].map((k) => {
      const [a, b, c, d] = [p(-1)[k]!, p(0)[k]!, p(1)[k]!, p(2)[k]!]
      const v = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
      return k > 1 ? Math.max(0.0004, v) : v
    })
  }
  const points: number[] = [], rigs: number[] = [], index: number[] = []
  const steps = (rings.length - 1) * between
  for (let j = 0; j <= steps; j++) {
    const [z, y, wide, up, down] = at(j / between) as [number, number, number, number, number]
    for (let i = 0; i < around; i++) {
      const a = (i / around) * 2 * Math.PI
      const s = Math.sin(a), c = Math.cos(a)
      const px = Math.sign(s) * Math.abs(s) ** (2 / square) * wide
      const py = y + Math.sign(c) * Math.abs(c) ** (2 / square) * (c > 0 ? up : down)
      points.push(px, py, z)
      rigs.push(...rig(px, py, z))
      if (j === steps) continue
      const n = j * around, k = (i + 1) % around
      index.push(n + i, n + around + i, n + k, n + k, n + around + i, n + around + k)
    }
  }
  for (const [end, flip] of [[0, false], [steps, true]] as const) {
    const [z, y] = at(end / between) as [number, number]
    const middle = points.length / 3
    points.push(0, y, z)
    rigs.push(...rig(0, y, z))
    for (let i = 0; i < around; i++) {
      const a = end * around + i, b = end * around + ((i + 1) % around)
      index.push(...(flip ? [middle, b, a] : [middle, a, b]))
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  g.setAttribute('rig', new BufferAttribute(new Float32Array(rigs), 4))
  g.setIndex(index)
  return g
}

/** Turns a loft over to the other side. */
export function mirrored(g: BufferGeometry): BufferGeometry {
  const out = g.clone()
  const p = out.getAttribute('position'), r = out.getAttribute('rig'), i = out.getIndex()!
  for (let n = 0; n < p.count; n++) {
    p.setX(n, -p.getX(n))
    r.setXYZW(n, -r.getX(n), r.getY(n), r.getZ(n), Math.abs(r.getW(n)) < 1.5 ? -r.getW(n) : r.getW(n))
  }
  for (let n = 0; n < i.count; n += 3) {
    const a = i.getX(n)
    i.setX(n, i.getX(n + 1))
    i.setX(n + 1, a)
  }
  return out
}

/** Turns the faces of a closed shape outwards, whichever way it was laid out. */
function outward(g: BufferGeometry): void {
  const p = g.getAttribute('position'), index = g.getIndex()!.array
  let volume = 0
  for (let n = 0; n < index.length; n += 3) {
    const [a, b, c] = [index[n]!, index[n + 1]!, index[n + 2]!]
    volume += p.getX(a) * (p.getY(b) * p.getZ(c) - p.getZ(b) * p.getY(c)) + p.getY(a) * (p.getZ(b) * p.getX(c) - p.getX(b) * p.getZ(c)) + p.getZ(a) * (p.getX(b) * p.getY(c) - p.getY(b) * p.getX(c))
  }
  if (volume < 0) for (let n = 0; n < index.length; n += 3) [index[n], index[n + 1]] = [index[n + 1]!, index[n]!]
}

export function seal(parts: readonly BufferGeometry[]): BufferGeometry {
  const done = parts.map((g) => {
    const m = mergeVertices(g, 1e-6)
    outward(m)
    m.computeVertexNormals()
    return m
  })
  const total = done.reduce((n, g) => n + g.getAttribute('position').count, 0)
  const out = new BufferGeometry()
  for (const [name, size] of [['position', 3], ['normal', 3], ['rig', 4]] as const) {
    const array = new Float32Array(total * size)
    let at = 0
    for (const g of done) {
      array.set(g.getAttribute(name).array as Float32Array, at)
      at += g.getAttribute(name).count * size
    }
    out.setAttribute(name, new BufferAttribute(array, size))
  }
  const index: number[] = []
  let first = 0
  for (const g of done) {
    for (const v of g.getIndex()!.array) index.push(v + first)
    first += g.getAttribute('position').count
  }
  out.setIndex(index)
  return out
}

/** How one body is bent this moment. Angles in radians. */
export interface Bend {
  /** Flippers up, and back along the body. */
  flap: number
  sweep: number
  /** Head up and to the left. */
  nod: number
  turn: number
  /** The hind part to the left and up, in lengths. */
  swayX: number
  swayY: number
  /** -1 to 1, which foot is ahead, and how far down the jaw is. */
  step: number
  jaw: number
  /** 0 to 1: feet turned to stand on. */
  stand: number
  /** Numbers for its looks. */
  tone: number
  seed: number
  kind: number
  /** Fuller or thinner than modelled, for breath and for lying down. */
  full: number
  flat: number
}

export interface Joints {
  /** Shoulder of the right flipper, and the height and reach of the neck and the hinge of the jaw. */
  shoulder: readonly [number, number, number]
  neck: readonly [number, number]
  hinge: readonly [number, number]
  hip: readonly [number, number, number]
}

const STRIDE = 32

const turned = (p: V3, axis: 'x' | 'y' | 'z', a: F): V3 => {
  const c = cos(a), s = sin(a)
  if (axis === 'x') return vec3(p.x, p.y.mul(c).sub(p.z.mul(s)), p.y.mul(s).add(p.z.mul(c)))
  if (axis === 'y') return vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)))
  return vec3(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)), p.z)
}

/** Many bodies of one shape, each bent in its own way, in one draw for each level of detail. */
export class Supple {
  readonly object = new Group()
  private readonly sheets: { mesh: Mesh<InstancedBufferGeometry>; data: InstancedInterleavedBuffer; count: number; until: number }[]
  /** Numbers for the looks of each body, for the shader of its skin: tone, seed, kind and how far the jaw is open. */
  static readonly looks = () => varying(attribute<'vec4'>('bendC', 'vec4')) as unknown as V4

  /** Which part a point belongs to, as its `Rig` gives it. */
  static readonly parts = () => varying(attribute<'vec4'>('rig', 'vec4')) as unknown as V4

  constructor(levels: readonly { shape: BufferGeometry; until: number }[], room: number, joints: Joints, private readonly material: MeshStandardNodeMaterial) {
    const { shoulder, neck, hinge, hip } = joints
    const row = (k: number) => attribute<'vec4'>(`place${k}`, 'vec4')
    const shape = Fn(() => {
      const rig = attribute<'vec4'>('rig', 'vec4').toVar()
      const a = attribute<'vec4'>('bendA', 'vec4').toVar(), b = attribute<'vec4'>('bendB', 'vec4').toVar(), d = attribute<'vec4'>('bendD', 'vec4').toVar()
      const p = positionGeometry.toVar(), n = normalGeometry.toVar()
      // Fuller in the trunk. Lying down, the underside gives.
      const trunk = float(1).sub(rig.x.abs()).mul(float(1).sub(rig.w.abs().min(1)))
      p.x.mulAssign(mix(float(1), d.x, trunk))
      p.y.mulAssign(mix(float(1), mix(d.x, d.x.mul(float(1).sub(d.y.mul(0.42))), p.y.lessThan(0).select(float(1), float(0))), trunk))
      const both = (pivot: V3, axis: 'x' | 'y' | 'z', angle: F) => {
        p.assign(turned(p.sub(pivot), axis, angle).add(pivot))
        n.assign(turned(n, axis, angle))
      }
      const side = rig.x.sign()
      const wing = rig.x.abs()
      const joint = vec3(side.mul(shoulder[0]), shoulder[1], shoulder[2])
      both(joint, 'y', side.mul(a.y).mul(wing.min(0.25).mul(4)))
      both(joint, 'z', side.mul(a.x).mul(wing.mul(0.45).add(wing.min(0.25).mul(2.2))))
      const jaw = rig.w.greaterThan(1.5).select(float(1), float(0))
      both(vec3(0, hinge[0], hinge[1]), 'x', jaw.mul(b.w))
      const foot = rig.w.mul(float(1).sub(jaw))
      const leg = foot.abs()
      both(vec3(foot.sign().mul(hip[0]), hip[1], hip[2]), 'x', leg.mul(d.z.mul(-1.5).add(foot.sign().mul(b.z).mul(0.5))))
      both(vec3(0, neck[0], neck[1]), 'x', rig.y.mul(a.z).negate())
      both(vec3(0, neck[0], neck[1]), 'y', rig.y.mul(a.w))
      const hind = rig.z.mul(rig.z)
      p.addAssign(vec3(b.x, b.y, 0).mul(hind))
      n.addAssign(vec3(0, 0, n.x.mul(b.x).add(n.y.mul(b.y)).mul(rig.z).mul(2)))
      normalLocal.assign(normalize(mat3(row(0).xyz, row(1).xyz, row(2).xyz).mul(n)))
      return row(0).xyz.mul(p.x).add(row(1).xyz.mul(p.y)).add(row(2).xyz.mul(p.z)).add(row(3).xyz)
    })
    material.positionNode = shape()
    this.sheets = levels.map(({ shape: from, until }, k) => {
      const g = new InstancedBufferGeometry()
      for (const name of ['position', 'normal', 'rig']) g.setAttribute(name, from.getAttribute(name))
      g.setIndex(from.getIndex())
      const data = new InstancedInterleavedBuffer(new Float32Array(room * STRIDE), STRIDE)
      const names = ['place0', 'place1', 'place2', 'place3', 'bendA', 'bendB', 'bendC', 'bendD']
      names.forEach((name, i) => g.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4)))
      g.instanceCount = 0
      const mesh = new Mesh(g, material)
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      mesh.castShadow = k === 0
      this.object.add(mesh)
      return { mesh, data, count: 0, until }
    })
  }

  begin(): void {
    for (const s of this.sheets) s.count = 0
  }

  add(at: Matrix4, away: number, b: Bend): void {
    const sheet = this.sheets.find((s) => away < s.until)
    if (!sheet || sheet.count * STRIDE >= sheet.data.array.length) return
    const to = sheet.data.array, o = sheet.count++ * STRIDE
    for (let k = 0; k < 16; k++) to[o + k] = at.elements[k]!
    const rest = [b.flap, b.sweep, b.nod, b.turn, b.swayX, b.swayY, b.step, b.jaw, b.tone, b.seed, b.kind, b.jaw, b.full, b.flat, b.stand, 0]
    for (let k = 0; k < 16; k++) to[o + 16 + k] = rest[k]!
  }

  end(): void {
    for (const { mesh, data, count } of this.sheets) {
      mesh.geometry.instanceCount = count
      mesh.visible = count > 0
      data.needsUpdate = count > 0
    }
  }

  dispose(): void {
    this.material.dispose()
  }
}

const euler = new Euler()
const turn = new Quaternion()
const size = new Vector3()
const place = new Matrix4()
const middle = new Vector3()
/** What `pose` fills in, so that nothing is made anew for each body. */
const bend: Bend = { flap: 0, sweep: 0, nod: 0, turn: 0, swayX: 0, swayY: 0, step: 0, jaw: 0, stand: 0, tone: 1, seed: 0, kind: 0, full: 1, flat: 0 }

/** Draws a species from one supple shape. `pose` bends it, and may move and tip it. Returns false for what cannot be seen. */
export function herdOf(supple: Supple, pose: (a: Animal, b: Bend, at: Vector3, turn: Euler, frame: Frame) => void): Kin {
  return {
    object: supple.object,
    begin: () => supple.begin(),
    end: () => supple.end(),
    body(a) {
      const seed = ((Number(a.id.split('-').at(-1)) || 0) * 0.618034) % 1
      return {
        object: new Object3D(),
        sharedMaterials: true,
        update(p, frame) {
          middle.set(p.position.x, p.position.y, p.position.z)
          const away = frame.camera.position.distanceTo(middle)
          if (away > 700) return
          Object.assign(bend, { flap: 0, sweep: 0, nod: 0, turn: 0, swayX: 0, swayY: 0, step: 0, jaw: 0, stand: 0, tone: p.tone, seed, kind: 0, full: 1, flat: 0 })
          euler.set(-p.pitch, p.yaw, p.roll, 'YXZ')
          pose(p, bend, middle, euler, frame)
          place.compose(middle, turn.setFromEuler(euler), size.setScalar(p.length))
          supple.add(place, away / Math.max(0.6, p.length), bend)
        },
      }
    },
  }
}

/** A normal that leans with fine relief, without pictures of its own. */
export const ruffled = (normal: V3, by: V3, much: F): V3 => normalize(normal.add(by.sub(0.5).mul(much)))
export const across = (a: V3, b: V3): V3 => normalize(cross(a, b))
export const atLeast = (a: F, b: number): F => max(a, b)
