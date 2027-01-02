import { InstancedBufferAttribute, InstancedMesh, Matrix4, type BufferGeometry, type Object3D, type Vector3 } from 'three/webgpu'

const matrix = new Matrix4()
/** Squares along the side of a block. */
const SIDE = 4

interface Block {
  whole: InstancedMesh
  squares: InstancedMesh[]
}

/**
 * Things that stand still, split into squares of ground, each a mesh of its own, so that those out
 * of sight are not drawn. Far off, where many squares are in view at once, whole blocks of them are
 * drawn instead. `stir` is how far the wind may carry any of them, in metres. `sorted` draws the nearest
 * first, which saves the work of painting what they hide.
 */
export class Scatter {
  private readonly blocks: Block[] = []

  constructor(private readonly square: number, private readonly stir = 0.5, private readonly sorted = false) {}

  /** Puts what is in `mesh` into `group`, with a plainer shape for far off if given. The mesh itself is no longer needed then. */
  add(group: Object3D, mesh: InstancedMesh, plain?: BufferGeometry): void {
    const all = Array.from({ length: mesh.count }, (_, i) => i)
    for (const list of split(mesh, all, this.square * SIDE)) {
      const parts = split(mesh, list, this.square)
      const squares = parts.map((part) => this.pick(mesh, part))
      const whole = parts.length > 1 || plain ? this.pick(mesh, list, plain) : squares.pop()!
      for (const s of squares) s.visible = false
      this.blocks.push({ whole, squares })
      group.add(whole, ...squares)
    }
    mesh.dispose()
  }

  /** Does the same with everything already within a group. */
  addAll(group: Object3D): void {
    for (const child of [...group.children]) {
      if (!(child instanceof InstancedMesh)) this.addAll(child)
      else {
        child.removeFromParent()
        this.add(group, child)
      }
    }
  }

  /** Call when the eye has moved. */
  face(eye: Vector3): void {
    for (const { whole, squares } of this.blocks) {
      if (this.sorted) {
        whole.renderOrder = order(whole, eye)
        for (const s of squares) s.renderOrder = order(s, eye)
      }
      const close = squares.length > 0 && whole.boundingSphere!.distanceToPoint(eye) < this.square
      if (whole.visible !== close) continue
      whole.visible = !close
      for (const s of squares) s.visible = close
    }
  }

  private pick(mesh: InstancedMesh, list: readonly number[], shape = mesh.geometry): InstancedMesh {
    const colours = mesh.instanceColor
    const part = new InstancedMesh(shape, mesh.material, list.length)
    if (colours) part.instanceColor = new InstancedBufferAttribute(new Float32Array(list.length * 3), 3)
    list.forEach((from, to) => {
      part.instanceMatrix.array.set(mesh.instanceMatrix.array.subarray(from * 16, from * 16 + 16), to * 16)
      if (colours) part.instanceColor!.array.set(colours.array.subarray(from * 3, from * 3 + 3), to * 3)
    })
    part.castShadow = mesh.castShadow
    part.receiveShadow = mesh.receiveShadow
    part.computeBoundingSphere()
    part.boundingSphere!.radius += this.stir
    return part
  }
}

/** Before everything else, and the nearest before the rest. */
const order = (m: InstancedMesh, eye: Vector3) => Math.min(999, m.boundingSphere!.distanceToPoint(eye)) - 1000

function split(mesh: InstancedMesh, list: readonly number[], size: number): number[][] {
  const places = new Map<string, number[]>()
  for (const i of list) {
    mesh.getMatrixAt(i, matrix)
    const e = matrix.elements
    const key = `${Math.floor(e[12]! / size)},${Math.floor(e[14]! / size)}`
    const there = places.get(key)
    if (there) there.push(i)
    else places.set(key, [i])
  }
  return [...places.values()]
}
