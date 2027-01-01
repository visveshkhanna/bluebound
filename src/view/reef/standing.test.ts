import { expect, test } from 'vitest'
import { BoxGeometry, Group, MeshLambertNodeMaterial, Vector3, type InstancedBufferGeometry } from 'three/webgpu'
import { uniform, vec3 } from 'three/tsl'
import type { Head } from './reef'
import { Standing } from './standing'

const rock = (r: number): Head => ({ x: 0, y: 0, z: 0, r, h: r, angle: 0, aspect: 1, kind: 8, colour: 0xffffff })

test('only the rocks large enough to see from there are drawn, and one going away leaves the others their shape', () => {
  const look = new MeshLambertNodeMaterial()
  look.colorNode = vec3(1)
  const group = new Group()
  const shape = new BoxGeometry()
  const standing = new Standing(group, shape, look, { eye: uniform(new Vector3()), from: uniform(0), to: uniform(0), time: uniform(0) })
  standing.sight.value = 100
  const mesh = standing.make([rock(1), rock(0.5), rock(0.1)], 0, () => ({ r: 1, g: 1, b: 1 }))
  const drawn = (near: number) => {
    standing.show(mesh, near)
    return mesh.visible ? (mesh.geometry as InstancedBufferGeometry).instanceCount : 0
  }
  expect([0, 9, 11, 51, 101, Infinity].map(drawn)).toEqual([3, 3, 2, 1, 0, 0])
  let lost = false
  shape.addEventListener('dispose', () => (lost = true))
  standing.drop(mesh)
  expect(lost).toBe(false)
  expect(mesh.parent).toBeNull()
  expect(shape.index).not.toBeNull()
})
