import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from 'three/webgpu'
import { expect, test } from 'vitest'
import { scatter } from './scatter'

test('every plant is still there after the split, in its own colour and within the bounds of its square', () => {
  const mesh = new InstancedMesh(new BoxGeometry(1, 2, 1), new MeshBasicMaterial(), 500)
  const colour = new Color()
  const whole: string[] = []
  const note = (x: number, y: number, z: number, c: Color) => `${Math.fround(x)},${Math.fround(y)},${Math.fround(z)},${c.getHexString()}`
  mesh.count = 0
  for (let i = 0; i < 400; i++) {
    const [x, y, z] = [((i * 37) % 613) - 300, i % 9, ((i * 91) % 477) - 240] as const
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(x, y, z))
    mesh.setColorAt(i, colour.setHex(i * 401))
    mesh.count++
    whole.push(note(x, y, z, colour))
  }
  const parts = scatter(mesh, 150)
  const found: string[] = []
  const m = new Matrix4(), p = new Vector3()
  for (const part of parts) {
    for (let i = 0; i < part.count; i++) {
      part.getMatrixAt(i, m)
      part.getColorAt(i, colour)
      p.setFromMatrixPosition(m)
      found.push(note(p.x, p.y, p.z, colour))
      expect(part.boundingSphere!.containsPoint(p)).toBe(true)
    }
    expect(part.boundingSphere!.radius).toBeLessThan(120)
  }
  expect(found.sort()).toEqual(whole.sort())
})
