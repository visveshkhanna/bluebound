import {
  type BufferGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type MeshLambertNodeMaterial, type Node, type Sphere,
  type UniformNode, type Vector3,
} from 'three/webgpu'
import { attribute, float, Fn, normalGeometry, normalLocal, positionGeometry, select, uniform, varying, vec3 } from 'three/tsl'
import { CLOSE } from '../shadows'
import type { Head } from './reef'

/** Seconds for what was made late to rise. */
export const RISE = 1.5
/** Share of the way in over which a thing grows to its full size. */
export const GROWTH = 0.4
const row = (name: string) => attribute(name, 'vec4') as unknown as Node<'vec4'>

/** Shared by everything that stands on the bottom far off. */
export interface View {
  readonly eye: UniformNode<'vec3', Vector3>
  readonly from: UniformNode<'float', number>
  readonly to: UniformNode<'float', number>
  readonly time: UniformNode<'float', number>
}

/** Things of one shape that stay on the graphics card, which works out by itself how large each is from where the eye is. */
export class Standing {
  private readonly material: MeshLambertNodeMaterial
  /** How many times its own radius away one of them can be seen. */
  readonly sight = uniform(1)

  constructor(private readonly group: Group, private readonly shape: BufferGeometry, look: MeshLambertNodeMaterial, view: View) {
    const material = (this.material = look.clone())
    const place = row('place')
    const size = row('size')
    const tint = row('tint')
    const away = place.xyz.distance(view.eye).toVar()
    const limit = place.w.mul(this.sight)
    const grown = limit.sub(away).div(limit.mul(GROWTH)).clamp(0, 1)
    const risen = view.time.sub(tint.w).div(RISE).clamp(0, 1)
    const scale = select(away.lessThan(view.from).or(away.greaterThan(view.to)), float(0), grown.mul(risen))
    const turned = (v: Node<'vec3'>) =>
      vec3(v.x.mul(size.x).add(v.z.mul(size.y)), v.y, v.z.mul(size.x).sub(v.x.mul(size.y)))
    const stretch = vec3(place.w, size.z, size.w)
    material.positionNode = Fn(() => {
      normalLocal.assign(turned(normalGeometry.div(stretch)).normalize())
      return turned(positionGeometry.mul(stretch)).mul(scale).add(place.xyz)
    })()
    material.colorNode = (look.colorNode as Node<'vec3'>).mul(varying(tint.xyz))
    // Its shader is then ready before the first of them.
    this.make([], 0)
  }

  /** `heads` are from large to small. `born` is when they started to rise. */
  make(heads: readonly Head[], born: number, colour?: (hex: number) => { r: number; g: number; b: number }, around?: Sphere): Mesh {
    const geometry = new InstancedBufferGeometry()
    geometry.setIndex(this.shape.index)
    for (const [name, values] of Object.entries(this.shape.attributes)) geometry.setAttribute(name, values)
    const rows = { place: [] as number[], size: [] as number[], tint: [] as number[] }
    for (const h of heads) {
      const { r, g, b } = colour!(h.colour)
      rows.place.push(h.x, h.y, h.z, h.r)
      rows.size.push(Math.cos(h.angle), Math.sin(h.angle), h.h, h.r * h.aspect)
      rows.tint.push(r, g, b, born)
    }
    for (const [name, values] of Object.entries(rows)) {
      geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(values.length ? values : [0, 0, 0, 0]), 4))
    }
    geometry.instanceCount = heads.length
    const mesh = new Mesh(geometry, this.material)
    if (around) geometry.boundingSphere = around.clone()
    else mesh.frustumCulled = false
    mesh.receiveShadow = true
    mesh.layers.set(CLOSE)
    this.group.add(mesh)
    return mesh
  }

  /** Leaves out what is too small to see from `near` metres away or more. */
  show(mesh: Mesh, near: number): void {
    const { array } = mesh.geometry.attributes.place!
    let few = 0
    let many = array.length / 4
    while (few < many) {
      const middle = (few + many) >> 1
      if (array[middle * 4 + 3]! * this.sight.value > near) few = middle + 1
      else many = middle
    }
    ;(mesh.geometry as InstancedBufferGeometry).instanceCount = few
    mesh.visible = few > 0
  }

  drop(mesh: Mesh): void {
    mesh.removeFromParent()
    // The shape itself is shared with the others.
    for (const name of Object.keys(this.shape.attributes)) mesh.geometry.deleteAttribute(name)
    mesh.geometry.setIndex(null)
    mesh.geometry.dispose()
  }
}
