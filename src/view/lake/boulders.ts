import { Group, InstancedMesh, Object3D, Vector3, type BufferGeometry } from 'three/webgpu'
import { lieOf, SHAPES, STONE, type Lie } from '../../site/stones'
import { CLOSE } from '../shadows'
import type { Frame, Layer, Quality } from '../stage'
import { boulder, granite } from './granite'

/** Detail of each copy of a shape, how many radii away the next takes over, and room for how many. */
const LEVELS = [
  { detail: 9, until: 9, room: 48 },
  { detail: 4, until: 34, room: 320 },
  { detail: 1, until: Infinity, room: 1400 },
] as const
/** How many times its own radius away a boulder is drawn. */
const SIGHT: Record<Quality, number> = { low: 110, medium: 190, high: 320 }
/** Metres the eye goes before they are sorted again. */
const STEP = 1.5

/** The boulders of a lake, each where the survey found it. */
export class Boulders implements Layer {
  readonly object = new Group()
  private readonly lies: Lie[]
  private readonly matrices: Float32Array
  private readonly meshes: InstancedMesh[][]
  private readonly seen = new Vector3(Infinity, 0, 0)
  private sight = SIGHT.high

  constructor(stones: Float32Array, fallback: boolean, cold = false) {
    const count = stones.length / STONE
    this.lies = Array.from({ length: count }, (_, n) => lieOf(stones, n, {} as Lie))
    this.matrices = new Float32Array(count * 16)
    const at = new Object3D()
    this.lies.forEach((l, n) => {
      at.position.set(l.x, l.y, l.z)
      at.rotation.y = l.turn
      at.scale.set(l.r, l.h, l.r)
      at.updateMatrix()
      at.matrix.toArray(this.matrices, n * 16)
    })
    const fine = granite(false, cold)
    const plain = granite(true, cold)
    this.meshes = LEVELS.map(({ detail, room }, level) =>
      Array.from({ length: SHAPES }, (_, shape) => {
        const geometry: BufferGeometry = boulder(fallback && !level ? 6 : detail, shape)
        const mesh = new InstancedMesh(geometry, level === 2 ? plain : fine, room)
        mesh.count = 0
        mesh.frustumCulled = false
        mesh.receiveShadow = true
        mesh.castShadow = level < 2
        mesh.layers.set(CLOSE)
        this.object.add(mesh)
        return mesh
      }),
    )
  }

  setQuality(_: Quality, distance: Quality): void {
    this.sight = SIGHT[distance]
    this.seen.x = Infinity
  }

  update({ camera: { position: eye } }: Frame): void {
    if (eye.distanceToSquared(this.seen) < STEP * STEP) return
    this.seen.copy(eye)
    for (const shapes of this.meshes) for (const mesh of shapes) mesh.count = 0
    for (let n = 0; n < this.lies.length; n++) {
      const l = this.lies[n]!
      const away = Math.hypot(l.x - eye.x, l.y - eye.y, l.z - eye.z) / l.r
      if (away > this.sight) continue
      let level = away < LEVELS[0].until ? 0 : away < LEVELS[1].until ? 1 : 2
      let mesh = this.meshes[level]![l.shape]!
      while (level < 2 && mesh.count >= LEVELS[level]!.room) mesh = this.meshes[++level]![l.shape]!
      if (mesh.count >= LEVELS[level]!.room) continue
      const to = mesh.instanceMatrix.array
      for (let k = 0, a = n * 16, b = mesh.count * 16; k < 16; k++) to[b + k] = this.matrices[a + k]!
      mesh.count++
    }
    for (const shapes of this.meshes) {
      for (const mesh of shapes) {
        mesh.visible = mesh.count > 0
        mesh.instanceMatrix.clearUpdateRanges()
        if (mesh.count) mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16)
        mesh.instanceMatrix.needsUpdate = true
      }
    }
  }
}
