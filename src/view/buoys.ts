import { Color, Float32BufferAttribute, InstancedMesh, LatheGeometry, MeshStandardNodeMaterial, Object3D, Vector2 } from 'three/webgpu'
import type { Course, Mark } from '../game/races'
import type { Frame } from './stage'

function buoy() {
  const rings = [[0, -0.5], [0.14, -0.45], [0.36, -0.13], [0.36, 0.13], [0.31, 0.23],
    [0.3, 0.24], [0.2, 0.52], [0.2, 0.53], [0.16, 0.67], [0.08, 0.71], [0.06, 1.08], [0, 1.11]]
  const geometry = new LatheGeometry(rings.map(([r, h]) => new Vector2(r, h)), 20)
  const colours: number[] = []
  const p = geometry.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const stripe = y > 0.235 && y < 0.525
    colours.push(...new Color(y < -0.15 ? 0x282e33 : stripe ? 0xfff9e8 : 0xff5608).toArray())
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3))
  return geometry
}

export class Buoys {
  readonly object: InstancedMesh
  private transform = new Object3D()
  private marks: Mark[]
  private next = 0

  constructor(private courses: Course[], private water: (x: number, z: number) => number) {
    this.marks = courses[0]!.walls ? [] : [courses[0]!.marks[0]!]
    this.object = new InstancedMesh(buoy(), new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.48 }),
      Math.max(...courses.map(c => c.marks.length)))
    this.object.frustumCulled = false
  }

  show(course?: Course, next = 0) {
    if (this.courses[0]!.walls) return
    const route = course ?? this.courses[0]!
    this.marks = course ? [...new Set(route.marks)] : [route.marks[0]!]
    this.next = this.marks.indexOf(route.marks[next]!)
  }

  update({ time }: Frame) {
    const { object, transform: t, marks } = this
    object.count = marks.length
    for (let i = 0; i < marks.length; i++) {
      const { x, z } = marks[i]!
      t.position.set(x, this.water(x, z) + 0.035 * Math.sin(time * 2.4 + x), z)
      t.rotation.set(0.1 * Math.sin(time + x), 0, 0.12 * Math.sin(1.8 * time + z))
      t.scale.setScalar(i === this.next ? 1.25 : 1)
      t.updateMatrix()
      object.setMatrixAt(i, t.matrix)
    }
    object.instanceMatrix.needsUpdate = true
  }
}
