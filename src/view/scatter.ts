import { InstancedBufferAttribute, InstancedMesh, Matrix4, type Object3D } from 'three/webgpu'

const matrix = new Matrix4()

/**
 * Splits things that stand still into squares of ground, each a mesh of its own, so that those out
 * of sight are not drawn. `stir` is how far the wind may carry any of them, in metres.
 */
export function scatter(mesh: InstancedMesh, square: number, stir = 0.5): InstancedMesh[] {
  const squares = new Map<string, number[]>()
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix)
    const e = matrix.elements
    const key = `${Math.floor(e[12]! / square)},${Math.floor(e[14]! / square)}`
    const list = squares.get(key)
    if (list) list.push(i)
    else squares.set(key, [i])
  }
  const colours = mesh.instanceColor
  return [...squares.values()].map((list) => {
    const part = new InstancedMesh(mesh.geometry, mesh.material, list.length)
    if (colours) part.instanceColor = new InstancedBufferAttribute(new Float32Array(list.length * 3), 3)
    list.forEach((from, to) => {
      part.instanceMatrix.array.set(mesh.instanceMatrix.array.subarray(from * 16, from * 16 + 16), to * 16)
      if (colours) part.instanceColor!.array.set(colours.array.subarray(from * 3, from * 3 + 3), to * 3)
    })
    part.castShadow = mesh.castShadow
    part.receiveShadow = mesh.receiveShadow
    part.computeBoundingSphere()
    part.boundingSphere!.radius += stir
    return part
  })
}

/** Does the same to everything scattered within a group. */
export function scatterAll(group: Object3D, square: number, stir?: number): void {
  for (const child of [...group.children]) {
    if (!(child instanceof InstancedMesh)) scatterAll(child, square, stir)
    else {
      child.removeFromParent()
      for (const part of scatter(child, square, stir)) group.add(part)
      child.dispose()
    }
  }
}
