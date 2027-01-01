import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, MeshStandardNodeMaterial, type Texture } from 'three/webgpu'
import { abs, attribute, float, fract, mix, smoothstep, texture, uv, vec2, vec3, vec4, transformNormalToView, normalView, normalize } from 'three/tsl'
import { Chance } from './chance'
import type { Prop } from './crowd'

const WIDE = 8
const LONG = 20
const HALF = 0.44
const LENGTH = 1.84
const ROW = WIDE + 3
const EACH = ROW * (LONG + 1)
const COLOURS = [[0.05, 0.2, 0.34], [0.62, 0.3, 0.1], [0.5, 0.08, 0.07], [0.06, 0.3, 0.27], [0.66, 0.5, 0.16], [0.3, 0.1, 0.24], [0.68, 0.65, 0.58], [0.1, 0.12, 0.2], [0.6, 0.3, 0.32]] as const

/** Every towel in one mesh, each laid over the sand below it. */
export class Towels {
  readonly mesh: Mesh<BufferGeometry, MeshStandardNodeMaterial>
  private readonly laid: number[]
  private readonly position: BufferAttribute

  constructor(private readonly towels: readonly Prop[], noise: Texture) {
    const n = towels.length
    const geometry = new BufferGeometry()
    this.position = new BufferAttribute(new Float32Array(n * EACH * 3), 3)
    this.position.setUsage(DynamicDrawUsage)
    const uvs = new Float32Array(n * EACH * 2)
    const one = new Float32Array(n * EACH * 4)
    const two = new Float32Array(n * EACH * 3)
    const index: number[] = []
    towels.forEach((towel, t) => {
      const chance = new Chance(Math.floor(towel.seed * 1e6))
      const a = chance.pick(COLOURS)
      const b = chance.next() < 0.6 ? COLOURS[6] : chance.pick(COLOURS)
      const pattern = Math.floor(chance.next() * 4)
      for (let j = 0; j <= LONG; j++) {
        for (let i = 0; i < ROW; i++) {
          const k = t * EACH + j * ROW + i
          uvs.set([(Math.min(WIDE, Math.max(0, i - 1))) / WIDE, j / LONG], k * 2)
          one.set([...a, pattern], k * 4)
          two.set(b, k * 3)
          if (i < ROW - 1 && j < LONG) index.push(k, k + ROW, k + 1, k + 1, k + ROW, k + ROW + 1)
        }
      }
    })
    geometry.setAttribute('position', this.position)
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(n * EACH * 3), 3))
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
    geometry.setAttribute('one', new BufferAttribute(one, 4))
    geometry.setAttribute('two', new BufferAttribute(two, 3))
    geometry.setIndex(index)

    const material = new MeshStandardNodeMaterial()
    const kind = attribute<'vec4'>('one', 'vec4').w
    const at = uv()
    const is = (v: number) => smoothstep(0.5, 0.4, abs(kind.sub(v)))
    const wide = smoothstep(0.24, 0.26, abs(fract(at.y.mul(6)).sub(0.5)))
    const fine = smoothstep(0.2, 0.24, abs(fract(at.x.mul(9)).sub(0.5)))
    const border = smoothstep(0.34, 0.345, abs(at.y.sub(0.5))).mul(smoothstep(0.45, 0.445, abs(at.y.sub(0.5))))
    const frame = smoothstep(0.4, 0.405, abs(at.x.sub(0.5)))
    const mark = is(0).mul(wide).add(is(1).mul(fine)).add(is(2).mul(border)).add(is(3).mul(frame))
    const pile = texture(noise, at.mul(vec2(13, 27)))
    const crease = texture(noise, at.mul(vec2(1.1, 2.1)).add(attribute<'vec4'>('one', 'vec4').x.mul(7)))
    material.colorNode = vec4(mix(attribute<'vec4'>('one', 'vec4').rgb, attribute<'vec3'>('two', 'vec3'), mark).mul(pile.b.mul(0.22).add(0.86)), 1)
    material.normalNode = normalize(normalView.add(transformNormalToView(vec3(pile.r.sub(0.5).mul(0.4).add(crease.r.sub(0.5).mul(0.3)), 0, pile.g.sub(0.5).mul(0.4).add(crease.g.sub(0.5).mul(0.3))))))
    material.roughnessNode = float(0.95)
    material.side = DoubleSide
    material.polygonOffset = true
    material.polygonOffsetFactor = -3
    material.polygonOffsetUnits = -6
    this.mesh = new Mesh(geometry, material)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.laid = towels.map(() => -1)
  }

  /** Rolls towels out and up. */
  update(dt: number, groundAt: (x: number, z: number) => number): void {
    let changed = false
    this.towels.forEach((towel, t) => {
      const goal = towel.out ? 1 : 0
      const was = this.laid[t]!
      if (was === goal) return
      const now = was < 0 ? goal : was + Math.sign(goal - was) * Math.min(Math.abs(goal - was), dt / 1.6)
      this.laid[t] = now
      this.lay(t, towel, now, groundAt)
      changed = true
    })
    if (!changed) return
    this.position.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }

  private lay(t: number, towel: Prop, spread: number, groundAt: (x: number, z: number) => number): void {
    const s = Math.sin(towel.yaw)
    const c = Math.cos(towel.yaw)
    const { seed } = towel
    for (let j = 0; j <= LONG; j++) {
      const v = j / LONG
      const turns = Math.max(0, v - spread) * 14
      const r = spread > 0 ? 0.02 + 0.045 * Math.sqrt(1 - spread) : 0
      const along = (0.5 - Math.min(v, spread)) * LENGTH - (turns ? Math.sin(turns) * r : 0)
      const up = turns ? r * (1 - Math.cos(turns)) : 0
      for (let i = 0; i < ROW; i++) {
        const edge = i === 0 || i === ROW - 1
        const u = (Math.min(WIDE, Math.max(0, i - 1)) / WIDE - 0.5) * 2
        const wave = 0.018 * Math.sin(v * 5 + seed * 40) * u
        const across = spread > 0 ? u * HALF + wave : 0
        const x = towel.x + across * c + along * s
        const z = towel.z - across * s + along * c
        const wrinkle = 0.006 * (Math.sin(v * 21 + u * 3 + seed * 90) + Math.sin(u * 9 + v * 8 + seed * 50))
        // The outermost row tucks under, so that no gap shows at the edge.
        this.position.setXYZ(t * EACH + j * ROW + i, x, groundAt(x, z) + up + (spread === 0 || (edge && !turns) ? -0.012 : 0.024 + wrinkle), z)
      }
    }
  }
}
