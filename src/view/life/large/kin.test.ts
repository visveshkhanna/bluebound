import { Bone, BufferGeometry, Group, Mesh, MeshBasicMaterial, Skeleton, SkinnedMesh } from 'three/webgpu'
import { expect, test, vi } from 'vitest'
import { release } from './kin'

test('retiring a visitor releases the rig once and leaves shared assets usable', () => {
  const object = new Group()
  const geometry = new BufferGeometry()
  const skeleton = new Skeleton([new Bone()])
  const dispose = vi.spyOn(skeleton, 'dispose')
  const shared = vi.spyOn(geometry, 'dispose')
  const removed = vi.fn(), discarded = vi.fn()
  for (let i = 0; i < 2; i++) {
    const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial())
    mesh.bind(skeleton)
    mesh.addEventListener('dispose', removed)
    mesh.material.addEventListener('dispose', discarded)
    object.add(mesh)
  }
  release({ object, update() {} })
  expect(removed).toHaveBeenCalledTimes(2)
  expect(discarded).toHaveBeenCalledTimes(2)
  expect(dispose).toHaveBeenCalledTimes(1)
  expect(shared).not.toHaveBeenCalled()

  const disc = new Mesh(geometry, new MeshBasicMaterial())
  const material = vi.spyOn(disc.material, 'dispose')
  release({ object: disc, sharedMaterials: true, update() {} })
  expect(material).not.toHaveBeenCalled()
})
