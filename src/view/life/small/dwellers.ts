import { BufferGeometry, ConeGeometry, DoubleSide, Group, InstancedMesh, MeshStandardNodeMaterial, Object3D, Vector3, type Node, type Texture } from 'three/webgpu'
import { float, positionGeometry, positionLocal, positionWorld, sin, texture, vec3, vertexColor } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { FLOOR, type Dweller } from '../../../site/sealife'
import type { Ground } from '../../ground'
import type { Medium } from '../../medium'
import type { Frame, Layer, Quality } from '../../stage'
import { ball, limb, paint, sheet } from './parts'

const { sin: S, cos: C, PI, abs, floor, hypot, min, max } = Math

const blend = (a: number, b: number, t: number) => {
  const k = min(1, max(0, t))
  const mix = (s: number) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * k) << s
  return mix(16) | mix(8) | mix(0)
}

/** A sea star, one unit from its middle to the tip of its longest arm. */
function star(arms: number, slim: number, skin: number, tip: number, uneven = 0): BufferGeometry {
  const around = arms * 10
  const list: BufferGeometry[] = []
  paint(list, sheet(around, 7, (u, v) => {
    const a = u * 2 * PI, k = Math.round(u * arms) % arms
    const arm = abs(C((a * arms) / 2)) ** slim
    const long = 1 - uneven * abs(S(k * 2.7)), bend = 0.16 * S(k * 4.1) * v * v * arm
    const r = (0.2 + (long - 0.2) * arm) * v
    return [S(a + bend) * r, 0.15 * (1 - v ** 2.4) * (0.45 + 0.55 * arm) + 0.006, C(a + bend) * r]
  }), (x, _, z) => (S(x * 54) * S(z * 54) > 0.55 ? tip : blend(skin, tip, hypot(x, z) ** 3 * 0.7)))
  return mergeGeometries(list)
}

/** A sea urchin of half width 1. */
function urchin(shell: number, spine: number, long: number, thick: number, many: number): BufferGeometry {
  const list: BufferGeometry[] = []
  paint(list, ball(0.72, 0.56, 0.72, 16, 10).translate(0, 0.5, 0), shell)
  const at = new Object3D(), up = new Vector3(0, 1, 0), way = new Vector3()
  for (let i = 0; i < many; i++) {
    const y = 1 - (i / many) * 1.45, r = Math.sqrt(max(0, 1 - y * y)), a = i * 2.39996
    at.position.set(S(a) * r * 0.68, 0.5 + y * 0.52, C(a) * r * 0.68)
    at.quaternion.setFromUnitVectors(up, way.set(S(a) * r + 0.1 * S(i), y * 0.9, C(a) * r + 0.1 * C(i * 3)).normalize())
    at.updateMatrix()
    paint(list, new ConeGeometry(thick, long, 4, 1, true).translate(0, long / 2, 0).applyMatrix4(at.matrix), spine)
  }
  return mergeGeometries(list)
}

/** A column with a crown of tentacles around its mouth. */
function anemone(tall: number, wide: number, rows: number, long: number, thick: number, column: number, disc: number, arm: number, tip: number, droop: number): BufferGeometry {
  const list: BufferGeometry[] = []
  paint(list, sheet(16, 5, (u, v) => [S(u * 2 * PI) * wide * (1.12 - 0.34 * S(v * PI) + 0.1 * v), v * tall, C(u * 2 * PI) * wide * (1.12 - 0.34 * S(v * PI) + 0.1 * v)]), column)
  paint(list, ball(wide * 1.16, 0.045, wide * 1.16, 16, 5).translate(0, tall, 0), disc)
  for (let row = 0; row < rows; row++) {
    const n = 14 + row * 7
    for (let i = 0; i < n; i++) {
      const a = ((i + row * 0.5) / n) * 2 * PI + 0.2 * S(i * 3.3 + row), r = wide * (0.45 + (0.68 * (row + 1)) / rows)
      const reach = long * (0.75 + 0.35 * abs(S(i * 1.9 + row))), lean = 0.35 + (0.95 * (row + 1)) / rows
      const from = [S(a) * r, tall, C(a) * r] as const
      const mid = [from[0] + S(a) * S(lean) * reach * 0.55, tall + C(lean) * reach * 0.6, from[2] + C(a) * S(lean) * reach * 0.55] as const
      const end = [mid[0] + S(a) * S(lean + droop) * reach * 0.5, mid[1] + C(lean + droop) * reach * 0.5, mid[2] + C(a) * S(lean + droop) * reach * 0.5] as const
      paint(list, limb(from, mid, thick, thick * 0.85, 5), arm)
      paint(list, limb(mid, end, thick * 0.85, thick * 0.4, 5), tip)
    }
  }
  return mergeGeometries(list)
}

/** Tall, white and feathery. */
const plumose = (column: number, crown: number): BufferGeometry => {
  const list: BufferGeometry[] = []
  paint(list, sheet(14, 7, (u, v) => {
    const r = 0.14 * (1.25 - 0.55 * S(min(1, v * 1.15) * PI * 0.62) + 0.35 * v ** 5)
    return [S(u * 2 * PI) * r, v * 0.66, C(u * 2 * PI) * r]
  }), column)
  for (let i = 0; i < 150; i++) {
    const a = i * 2.39996, t = Math.sqrt((i + 0.5) / 150), fold = 0.05 * S(a * 3)
    const r = 0.28 * t
    const from = [S(a) * r * 0.55, 0.66 + fold, C(a) * r * 0.55] as const
    paint(list, limb(from, [S(a) * (r + 0.07), 0.68 + 0.17 * (1 - t * 0.9) + fold, C(a) * (r + 0.07)], 0.012, 0.003, 3), crown)
  }
  return mergeGeometries(list)
}

interface Kind {
  shape: () => BufferGeometry
  /** Metres, and how much it varies. */
  size: readonly [number, number]
  depth: readonly [number, number]
  /** How many in ten squares of ground, and how closely they keep together. */
  many: number
  flock: number
  sway: number
  /** Steepest ground it is found on is rock for these. */
  rock: boolean
}

const KINDS: Readonly<Record<Dweller, Kind>> = {
  'common star': { shape: () => star(5, 1.9, 0xc4622c, 0xe9a566), size: [0.09, 0.17], depth: [1.6, 50], many: 1.3, flock: 0.6, sway: 0, rock: false },
  'ochre star': { shape: () => star(5, 1.35, 0xb0501f, 0xe8b48a), size: [0.11, 0.2], depth: [1, 24], many: 1.5, flock: 0.8, sway: 0, rock: true },
  'eleven-armed star': { shape: () => star(11, 2.2, 0x6c7a76, 0xc4a98a, 0.45), size: [0.11, 0.2], depth: [1.6, 40], many: 1, flock: 0.5, sway: 0, rock: false },
  'red star': { shape: () => star(5, 1.5, 0xa82c1c, 0xd8603a), size: [0.05, 0.1], depth: [1.6, 50], many: 2.4, flock: 0.9, sway: 0, rock: false },
  'edible urchin': { shape: () => urchin(0xa8506a, 0xd9a3ac, 0.2, 0.022, 150), size: [0.05, 0.075], depth: [2, 40], many: 1.5, flock: 0.8, sway: 0, rock: true },
  'purple urchin': { shape: () => urchin(0x4a2a5c, 0x7d4a98, 0.55, 0.045, 90), size: [0.028, 0.045], depth: [1.2, 30], many: 3.6, flock: 1, sway: 0, rock: true },
  'stony urchin': { shape: () => urchin(0x2f2230, 0x54384e, 0.62, 0.04, 90), size: [0.024, 0.036], depth: [1, 20], many: 3.4, flock: 1, sway: 0, rock: true },
  dahlia: { shape: () => anemone(0.3, 0.42, 3, 0.4, 0.062, 0x8e2f2c, 0xb2544a, 0xd99b8e, 0xe9c9bd, 0.15), size: [0.08, 0.14], depth: [1.4, 40], many: 1.6, flock: 0.8, sway: 0.05, rock: true },
  plumose: { shape: () => plumose(0xe8e2d4, 0xf4f1e8), size: [0.16, 0.34], depth: [5, 50], many: 1.9, flock: 1, sway: 0.06, rock: true },
  snakelocks: { shape: () => anemone(0.12, 0.34, 3, 0.85, 0.035, 0x7c6b47, 0x6f7a46, 0x7fa04a, 0xa06bb4, 0.7), size: [0.07, 0.12], depth: [0.8, 9], many: 2, flock: 0.9, sway: 0.16, rock: true },
}

const CELL = 1.5
const ROOM = 260
const luck = (i: number, j: number, k: number) => {
  const v = S(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453
  return v - floor(v)
}
const patch = (x: number, z: number, k: number) => max(0, 0.5 + 0.5 * S(x * 0.21 + k * 2.1 + 1.7 * S(z * 0.13 + k)) * S(z * 0.19 - k * 1.3 + 1.3 * S(x * 0.11)))

/** What sits on the bottom, laid out anew around the eye, and always the same in the same place. */
export class Dwellers implements Layer {
  readonly object = new Group()
  private readonly kinds: { page: string; kind: Kind; mesh: InstancedMesh; seed: number }[]
  private readonly seen = new Vector3(Infinity, 0, 0)
  private readonly at = new Object3D()
  private reach = 20
  /** The nearest one of each kind to the eye, by the name of its page. */
  readonly nearest = new Map<string, { x: number; y: number; z: number; away: number; size: number }>()

  constructor(names: readonly Dweller[], private readonly ground: Ground, medium: Medium, noise: Texture) {
    this.kinds = names.map((name, n) => {
      const kind = KINDS[name]
      const material = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: kind.sway ? 0.45 : 0.72 })
      const grain = texture(noise, positionWorld.xz.mul(3.3).add(positionWorld.y)) as unknown as Node<'vec4'>
      material.colorNode = vertexColor().mul(grain.b.mul(0.5).add(0.72))
      if (kind.sway) {
        const swing = sin(medium.time.mul(0.8).add(positionWorld.x.mul(0.5)).add(positionGeometry.x.mul(3))).mul(kind.sway).mul(positionGeometry.y)
        material.positionNode = positionLocal.add(vec3(swing, 0, swing.mul(float(0.6))))
      }
      const mesh = new InstancedMesh(kind.shape(), material, ROOM)
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      this.object.add(mesh)
      this.nearest.set(FLOOR[name], { x: 0, y: 0, z: 0, away: Infinity, size: kind.size[1] * 1.6 })
      return { page: FLOOR[name], kind, mesh, seed: n * 3 + 1 }
    })
  }

  setQuality(density: Quality): void {
    this.reach = { low: 11, medium: 16, high: 20 }[density]
    this.seen.x = Infinity
  }

  update({ camera: { position: eye } }: Frame): void {
    const under = eye.y < 1.2
    for (const { mesh } of this.kinds) mesh.visible = under && mesh.count > 0
    if (!under || eye.distanceToSquared(this.seen) < 4) return
    this.seen.copy(eye)
    const { at, ground, reach } = this
    for (const { page, kind, mesh, seed } of this.kinds) {
      const near = this.nearest.get(page)!
      near.away = Infinity
      let n = 0
      for (let i = floor((eye.x - reach) / CELL); i <= (eye.x + reach) / CELL; i++) for (let j = floor((eye.z - reach) / CELL); j <= (eye.z + reach) / CELL; j++) {
        if (n === ROOM) break
        if (luck(i, j, seed) > (kind.many / 10) * (1 - kind.flock + kind.flock * 2 * patch(i * CELL, j * CELL, seed))) continue
        const x = (i + luck(i, j, seed + 20)) * CELL, z = (j + luck(i, j, seed + 40)) * CELL
        const away = hypot(x - eye.x, z - eye.z)
        if (away > reach) continue
        const y = ground.heightAt(x, z)
        if (-y < kind.depth[0] || -y > kind.depth[1]) continue
        const e = 0.25, dx = (ground.heightAt(x + e, z) - y) / e, dz = (ground.heightAt(x, z + e) - y) / e
        // Flat ground here is mostly sand, which is no place for what holds on to rock.
        if (kind.rock && hypot(dx, dz) < 0.16 + 0.1 * luck(i, j, seed + 50)) continue
        const size = (kind.size[0] + (kind.size[1] - kind.size[0]) * luck(i, j, seed + 60)) * min(1, (reach - away) / 2)
        at.position.set(x, y - size * 0.03, z)
        at.rotation.set(-Math.atan(dz), luck(i, j, seed + 80) * 2 * PI, Math.atan(dx), 'XZY')
        at.scale.setScalar(size)
        at.updateMatrix()
        mesh.setMatrixAt(n++, at.matrix)
        if (away < near.away) Object.assign(near, { x, y: y + size * 0.3, z, away })
      }
      mesh.count = n
      mesh.visible = n > 0
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}
