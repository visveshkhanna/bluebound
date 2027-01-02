import { BoxGeometry, Group, Mesh, MeshStandardNodeMaterial, SphereGeometry } from 'three/webgpu'
import { expect, test } from 'vitest'
import { markSkin } from './marks'

test('turtle markings follow the shell even with a more detailed head', () => {
  const body = new Group()
  const shell = new Mesh(new BoxGeometry(1, 0.3, 1), new MeshStandardNodeMaterial())
  const head = new Mesh(new SphereGeometry(0.14), new MeshStandardNodeMaterial())
  body.add(head, shell)
  markSkin(body, 'green-turtle-2')
  expect(shell.material.colorNode).toBeTruthy()
  expect(head.material.colorNode).toBeNull()
})
