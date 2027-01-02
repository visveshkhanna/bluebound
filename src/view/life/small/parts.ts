import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, Object3D, SphereGeometry, type Node, type NodeMaterial,
} from 'three/webgpu'
import { attribute, Fn, mat3, normalGeometry, normalize, normalLocal } from 'three/tsl'

export type Paint = (x: number, y: number, z: number) => number

const a = new Color()

/** Colours every corner of a shape and adds it to a list, ready to be joined with others. */
export function paint(list: BufferGeometry[], g: BufferGeometry, pick: number | Paint): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g
  flat.deleteAttribute('uv')
  if (!flat.getAttribute('normal')) flat.computeVertexNormals()
  const p = flat.getAttribute('position')
  const colours = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) a.setHex(typeof pick === 'number' ? pick : pick(p.getX(i), p.getY(i), p.getZ(i))).toArray(colours, i * 3)
  flat.setAttribute('color', new BufferAttribute(colours, 3))
  list.push(flat)
  return flat
}

export const ball = (x: number, y: number, z: number, wide = 12, high = 8) => new SphereGeometry(1, wide, high).scale(x, y, z)

/** A thin limb from one point to another. */
export function limb(from: readonly [number, number, number], to: readonly [number, number, number], r: number, end = r * 0.5, sides = 5): BufferGeometry {
  const at = new Object3D()
  const long = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
  at.position.set(...from)
  at.lookAt(...to)
  at.updateMatrix()
  return new CylinderGeometry(end, r, long, sides, 1).translate(0, long / 2, 0).rotateX(Math.PI / 2).applyMatrix4(at.matrix)
}

/** A surface from a grid of points, `across` by `along`. */
export function sheet(across: number, along: number, at: (u: number, v: number) => readonly [number, number, number]): BufferGeometry {
  const position: number[] = [], index: number[] = []
  for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) {
    position.push(...at(i / across, j / along))
    if (!i || !j) continue
    const q = j * (across + 1) + i, p = q - across - 1
    index.push(p - 1, p, q - 1, p, q, q - 1)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

const row = (k: number) => attribute<'vec4'>(`place${k}`, 'vec4')

/** Many small bodies of one shape in one draw, each bent by two numbers of its own. */
export class Flock {
  readonly object: Mesh<InstancedBufferGeometry>
  private readonly data: InstancedInterleavedBuffer
  private count = 0

  /** The two numbers of a body, for the shader that bends it. */
  static readonly pose = () => ({ x: row(0).w, y: row(1).w })

  constructor(shape: BufferGeometry, private readonly room: number, material: NodeMaterial, bent: Node<'vec3'>) {
    material.positionNode = Fn(() => {
      const turn = mat3(row(0).xyz, row(1).xyz, row(2).xyz)
      normalLocal.assign(normalize(turn.mul(normalGeometry)))
      return turn.mul(bent).add(row(3).xyz)
    })()
    const geometry = new InstancedBufferGeometry()
    for (const name of Object.keys(shape.attributes)) geometry.setAttribute(name, shape.getAttribute(name))
    geometry.setIndex(shape.getIndex())
    this.data = new InstancedInterleavedBuffer(new Float32Array(room * 16), 16)
    for (let k = 0; k < 4; k++) geometry.setAttribute(`place${k}`, new InterleavedBufferAttribute(this.data, 4, k * 4))
    geometry.instanceCount = 0
    this.object = new Mesh(geometry, material)
    this.object.frustumCulled = false
  }

  begin(): void {
    this.count = 0
  }

  /** Adds one where `spot` stands. */
  add(spot: Object3D, a: number, b: number): void {
    if (this.count === this.room) return
    spot.updateMatrix()
    const to = this.data.array, o = this.count++ * 16
    for (let k = 0; k < 16; k++) to[o + k] = spot.matrix.elements[k]!
    to[o + 3] = a
    to[o + 7] = b
  }

  end(): void {
    this.object.geometry.instanceCount = this.count
    this.object.visible = this.count > 0
    this.data.needsUpdate = this.count > 0
  }
}
