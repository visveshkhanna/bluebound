import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from 'three/webgpu'
import { expect, test } from 'vitest'
import { Scatter } from './scatter'

test('from anywhere every plant is there once, in its own colour and within the bounds of its mesh', () => {
  const mesh = new InstancedMesh(new BoxGeometry(1, 2, 1), new MeshBasicMaterial(), 500)
  const colour = new Color()
  const all: string[] = []
  const note = (x: number, y: number, z: number, c: Color) => `${Math.fround(x)},${Math.fround(y)},${Math.fround(z)},${c.getHexString()}`
  mesh.count = 0
  for (let i = 0; i < 400; i++) {
    const [x, y, z] = [((i * 37) % 613) - 300, i % 9, ((i * 91) % 477) - 240] as const
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(x, y, z))
    mesh.setColorAt(i, colour.setHex(i * 401))
    mesh.count++
    all.push(note(x, y, z, colour))
  }
  all.sort()
  const group = new Group()
  const inner = new Group().add(mesh)
  group.add(inner)
  const plants = new Scatter(50)
  plants.addAll(group)
  const m = new Matrix4(), p = new Vector3()
  const count = (x: number, z: number) => {
    plants.face(new Vector3(x, 2, z))
    const found: string[] = []
    const shown = (inner.children as InstancedMesh[]).filter((part) => part.visible)
    for (const part of shown) {
      for (let i = 0; i < part.count; i++) {
        part.getMatrixAt(i, m)
        part.getColorAt(i, colour)
        p.setFromMatrixPosition(m)
        found.push(note(p.x, p.y, p.z, colour))
        expect(part.boundingSphere!.containsPoint(p)).toBe(true)
      }
    }
    expect(found.sort()).toEqual(all)
    return shown.length
  }
  const far = count(3000, 0)
  const near = count(-250, -200)
  expect(far).toBeLessThan(near)
  expect(count(3000, 0)).toBe(far)
})
