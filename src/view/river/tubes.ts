import { Color, InstancedMesh, MeshStandardNodeMaterial, Object3D, TorusGeometry } from 'three/webgpu'
import type { Swimmer } from '../../sim/types'
import { RING } from '../../sim/tube'
import type { Layer } from '../stage'

const THICK = 0.155
const ROOM = 24
const COLOURS = [0x1e7f8c, 0xe0b020, 0x1f2a30, 0xd8502e, 0x3f8f3a, 0x2b5fb0, 0xcf4a7a].map((c) => new Color(c))
const at = new Object3D()

/** Places of tubes that wait on the bank: x, height, z. */
export type Stack = readonly [number, number, number][]

/** Inflated rings, under those who float in them and in a heap on the bank. */
export class Tubes implements Layer {
  readonly object: InstancedMesh

  constructor(private readonly stack: Stack) {
    const ring = new TorusGeometry(RING - THICK, THICK, 12, 32).rotateX(Math.PI / 2)
    this.object = new InstancedMesh(ring, new MeshStandardNodeMaterial({ roughness: 0.32 }), ROOM)
    this.object.castShadow = this.object.receiveShadow = true
    this.object.frustumCulled = false
    for (let i = 0; i < ROOM; i++) this.object.setColorAt(i, COLOURS[i % COLOURS.length]!)
  }

  /** `who` are the people as drawn this frame. */
  show(who: Iterable<Readonly<Swimmer>>, waterAt: (x: number, z: number) => number, time: number): void {
    const { object } = this
    let n = 0
    const put = (x: number, y: number, z: number, yaw: number, look: number, tilt = 0) => {
      if (n >= ROOM) return
      at.position.set(x, y, z)
      at.rotation.set(tilt, yaw, 0.4 * tilt)
      at.updateMatrix()
      object.setMatrixAt(n, at.matrix)
      object.setColorAt(n++, COLOURS[look % COLOURS.length]!)
    }
    this.stack.forEach(([x, y, z], i) => put(x, y + THICK, z, i, i, 0.05 * (i % 3)))
    for (const s of who) {
      if (!s.tube) continue
      const { x, z } = s.position
      put(x, waterAt(x, z) + 0.05, z, s.yaw, s.tube.look, 0.03 * Math.sin(time * 1.1 + s.tube.look))
    }
    object.count = n
    object.instanceMatrix.needsUpdate = object.instanceColor!.needsUpdate = true
  }
}
