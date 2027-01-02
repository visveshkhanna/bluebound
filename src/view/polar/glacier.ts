import { Group, InstancedMesh, Object3D, type Texture } from 'three/webgpu'
import { latest, type Fall } from '../../sim/calving'
import type { IceShapes, PolarPlan } from '../../site/polar'
import type { Ground } from '../ground'
import type { Frame, Layer } from '../stage'
import type { Daylight } from '../water/sun'
import type { SwellNodes } from '../water/swell'
import { iceMaterial, pieces } from './bergs'
import type { Puffs } from './puffs'

const BLOCKS = 70
const { sin, cos, max, min } = Math
const luck = (n: number) => {
  const s = sin(n * 91.7 + 3.1) * 43758.5453
  return s - Math.floor(s)
}

/** Ice that breaks from the front of the glacier, falls and throws up the sea. */
export class Calving implements Layer {
  readonly object = new Group()
  private readonly blocks: InstancedMesh
  private readonly at = new Object3D()
  private last = -1
  private plume = 0

  constructor(private readonly plan: PolarPlan, shapes: IceShapes, private readonly ground: Ground, noise: Texture, light: Daylight, private readonly swell: SwellNodes, private readonly puffs: Puffs) {
    const bit = pieces(shapes)[shapes.shapes.findIndex((s) => s.kind === 'bit')]![1]!
    this.blocks = new InstancedMesh(bit, iceMaterial(noise, light, swell.level, true), BLOCKS)
    this.blocks.frustumCulled = false
    this.blocks.visible = false
    this.object.add(this.blocks)
  }

  /** The brow of the cliff above a fall, a little way in from the sea. */
  private brow(f: Fall): { x: number; z: number; y: number; nx: number; nz: number } {
    const [a, b] = [this.plan.falls[0]!, this.plan.falls.at(-1)!]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1])
    // Out over the sea, square to the line of the front.
    const nx = (b[1] - a[1]) / long, nz = (a[0] - b[0]) / long
    // The outermost wall near by, as the front has bays in it that would hide the fall.
    let out = -60, side = 0
    for (let j = -48; j <= 48; j += 8) for (let i = out + 1; i < 130; i++) {
      if (this.ground.heightAt(f.x + nx * i - nz * j, f.z + nz * i + nx * j) > 8) [out, side] = [i, j]
    }
    const x = f.x + nx * out - nz * side, z = f.z + nz * out + nx * side
    let y = 6
    for (let i = 0; i < 14; i++) y = max(y, this.ground.heightAt(x - nx * i, z - nz * i))
    return { x, z, y: min(y, 45), nx, nz }
  }

  update({ time, dt }: Frame): void {
    const now = latest(this.plan.falls, time)
    const age = now ? time - now.fall.at : Infinity
    this.blocks.visible = age < 9
    if (!now || age >= 9) return
    const { n, fall: f } = now
    const b = this.brow(f)
    if (this.last !== n) {
      this.last = n
      this.plume = 0
    }
    const wide = 16 + 34 * f.size
    for (let i = 0; i < BLOCKS; i++) {
      const u = luck(i + n * 71), v = luck(i * 2.3 + 9 + n), w = luck(i * 3.1 + 5)
      // The lower part lets go first and the rest follows it down.
      const from = b.y * (0.12 + 0.88 * v), since = max(0, age - v * 1.1 - u * 0.5)
      const y = from - 4.9 * since * since
      const aside = (u - 0.5) * wide, out = 1.5 + since * (1.5 + 2.5 * w)
      const size = (0.7 + 4.2 * w * w) * (0.55 + 0.6 * f.size)
      // It goes under, then bobs up among the brash.
      const landed = Math.sqrt((from - this.swell.level.value) / 4.9), wet = since - landed
      const lies = wet > 0 ? this.swell.level.value - size * 2.2 * Math.exp(-wet * 0.9) * cos(wet * 2.2) : y
      this.at.position.set(b.x + b.nx * out - b.nz * aside, lies, b.z + b.nz * out + b.nx * aside)
      this.at.rotation.set(since * (w - 0.5) * 2.4 + u * 6, v * 6, since * (u - 0.5) * 2)
      this.at.scale.setScalar(since > 0 || age > 0.05 ? size * min(1, (9 - age) / 2) : 0.001)
      this.at.updateMatrix()
      this.blocks.setMatrixAt(i, this.at.matrix)
    }
    this.blocks.instanceMatrix.needsUpdate = true
    if (age > 4.5) return
    this.plume += dt * (age < 2.6 ? 44 : 14)
    for (; this.plume > 1; this.plume--) {
      const aside = (Math.random() + Math.random() - 1) * wide * 0.65, high = age < 1.2 ? Math.random() * b.y * (1 - age / 1.6) : Math.random() * 2
      const up = age > 0.9 ? 4 + 17 * f.size * Math.random() : 0.5
      this.puffs.add(b.x + b.nx * 4 - b.nz * aside, high, b.z + b.nz * 4 + b.nx * aside, b.nx * (3 + 5 * Math.random()), up, b.nz * (3 + 5 * Math.random()), 2.5 + 3.5 * f.size * Math.random(), 2.4, 4 + 4 * Math.random(), 0.34, 2.6)
    }
  }
}
