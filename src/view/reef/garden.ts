import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshLambertNodeMaterial,
  Sphere,
  Vector3,
  type Node,
  type DataTexture,
} from 'three/webgpu'
import { attribute, cos, cross, dot, float, Fn, length, max, mix, normalize, positionGeometry, sin, smoothstep, transformNormalToView, uniform, varying, vec3 } from 'three/tsl'
import type { Kelp } from '../../life/kelp'
import { poolAt, type Pool } from '../../sim/pools'
import type { Ground } from '../ground'
import { ReefBed } from '../life/fish/bed'
import type { Medium } from '../medium'
import { CLOSE } from '../shadows'
import type { Frame, Layer, Quality } from '../stage'
import { randomAt, SHARE } from './reef'

const { sin: S, cos: C, PI, max: most, min: least, hypot, floor } = Math

/** Collects the triangles of one plant or animal. `give` is how far a point moves with the water, `tone` its brightness. */
class Shape {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly feel: number[] = []
  private readonly index: number[] = []

  sheet(across: number, along: number, at: (u: number, v: number) => Vector3, give: (v: number) => number, tone: (u: number, v: number) => number): void {
    const first = this.position.length / 3
    const a = new Vector3()
    const b = new Vector3()
    for (let j = 0; j <= along; j++)
      for (let i = 0; i <= across; i++) {
        const u = i / across
        const v = j / along
        const p = at(u, v)
        a.copy(at(u + 0.01, v)).sub(at(u - 0.01, v))
        b.copy(at(u, v + 0.01)).sub(at(u, v - 0.01))
        a.cross(b).normalize()
        this.position.push(p.x, p.y, p.z)
        this.normal.push(a.x, a.y, a.z)
        this.feel.push(give(v), tone(u, v))
      }
    for (let j = 0; j < along; j++)
      for (let i = 0; i < across; i++) {
        const c = first + j * (across + 1) + i
        this.index.push(c, c + 1, c + across + 1, c + 1, c + across + 2, c + across + 1)
      }
  }

  /** A tube through points, thinner towards its end. */
  tube(points: Vector3[], radius: (v: number) => number, sides: number, give: (v: number) => number, tone: (u: number, v: number) => number): void {
    const last = points.length - 1
    const at = (v: number) => {
      const t = least(last - 1e-4, most(0, v * last))
      return points[floor(t)]!.clone().lerp(points[floor(t) + 1]!, t % 1)
    }
    const way = points[last]!.clone().sub(points[0]!).normalize()
    const p = new Vector3(0.3, 0.2, 0.93).cross(way).normalize()
    const q = way.clone().cross(p)
    this.sheet(sides, last, (u, v) => at(v).addScaledVector(p, C(u * 2 * PI) * radius(v)).addScaledVector(q, S(u * 2 * PI) * radius(v)), give, tone)
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3))
    geometry.setAttribute('feel', new BufferAttribute(new Float32Array(this.feel), 2))
    geometry.setIndex(this.index)
    return geometry
  }
}

const rand = randomAt(31, 57)
const between = (a: number, b: number) => a + (b - a) * rand()

/** A strap that leaves the ground at a slant and droops over. */
function strap(shape: Shape, turn: number, out: number, tall: number, wide: number, droop: number, rows: number, from: Vector3, ruffle = 0, columns = 1): void {
  const x = C(turn)
  const z = S(turn)
  const twist = between(-0.6, 0.6)
  shape.sheet(
    columns,
    rows,
    (u, v) => {
      const w = (u - 0.5) * wide * most(0.05, S(PI * least(1, 0.12 + v * 0.88)) ** 0.6)
      const fold = ruffle * S(v * 15 + u * 4 + turn) * (u - 0.5) * 2
      const d = v * out
      return new Vector3(from.x + x * d - z * w + x * twist * w, from.y + tall * v - droop * v * v + fold, from.z + z * d + x * w + z * twist * w)
    },
    (v) => from.y * 0.7 + v * 0.9,
    (_, v) => 0.5 + v * 0.65,
  )
}

function surfgrass(): BufferGeometry {
  const shape = new Shape()
  for (let n = 0; n < 34; n++) {
    const long = between(0.55, 1)
    const turn = between(-1.1, 1.1)
    const from = new Vector3(between(-0.16, 0.16), -0.03, between(-0.16, 0.16))
    strap(shape, turn, long * 0.72, long * 0.62, 0.016, long * 0.34, 4, from)
  }
  return shape.build()
}

/** A short stalk with a crown of ribbons. */
function understory(): BufferGeometry {
  const shape = new Shape()
  const top = new Vector3(0.05, 0.42, 0.02)
  shape.tube([new Vector3(0, -0.05, 0), new Vector3(0.03, 0.2, 0), top], () => 0.016, 5, (v) => v * 0.28, () => 0.6)
  for (let n = 0; n < 13; n++) strap(shape, n * 2.4, between(0.34, 0.55), between(0.12, 0.34), between(0.07, 0.11), between(0.3, 0.55), 6, top, 0.014, 2)
  return shape.build()
}

/** Curving stems with leaflets on both sides, as fine seaweeds grow. */
function feather(stems: number, pairs: number, long: number, wide: number): BufferGeometry {
  const shape = new Shape()
  const way = new Vector3()
  for (let n = 0; n < stems; n++) {
    const turn = n * 2.4 + between(-0.4, 0.4)
    const out = between(0.1, 0.85)
    const tall = between(0.55, 1.05) * (1.1 - out * 0.55)
    const curl = between(-0.5, 0.5)
    const at = (v: number) => new Vector3(C(turn + curl * v) * out * v, tall * (v - 0.22 * v * v * out) - 0.05, S(turn + curl * v) * out * v)
    shape.tube([at(0), at(0.35), at(0.7), at(1)], (v) => 0.014 * (1.1 - v), 3, (v) => v * 0.8, (_, v) => 0.5 + v * 0.3)
    for (let k = 0; k < pairs; k++) {
      const v = 0.14 + (0.84 * (k + rand() * 0.5)) / pairs
      const root = at(v)
      way.copy(at(v + 0.02)).sub(root).normalize()
      const side = turn + (k % 2 ? 1 : -1) * between(0.7, 1.6)
      const size = long * between(0.7, 1.25) * (1.15 - v * 0.6)
      const tip = root.clone().add(new Vector3(C(side) * size, size * between(0.25, 0.8), S(side) * size)).addScaledVector(way, size * 0.4)
      const half = tip.clone().sub(root).cross(new Vector3(between(-0.4, 0.4), 1, between(-0.4, 0.4))).normalize().multiplyScalar(wide)
      shape.sheet(1, 2, (u, t) => root.clone().lerp(tip, t).addScaledVector(half, (u - 0.5) * (t < 0.6 ? 0.5 + t : 1.7 * (1.12 - t) + 0.1)), (t) => v * 0.8 + t * 0.2, (_, t) => 0.6 + v * 0.3 + t * 0.35)
    }
  }
  return shape.build()
}

/** Broad blades with wavy rims, in a loose rosette. */
function frills(): BufferGeometry {
  const shape = new Shape()
  for (let n = 0; n < 13; n++) {
    const turn = n * 2.4
    const out = between(0.25, 0.8)
    const tall = between(0.5, 1)
    const wide = between(0.2, 0.42)
    const x = C(turn)
    const z = S(turn)
    shape.sheet(
      4,
      5,
      (u, v) => {
        const s = (u - 0.5) * 2
        const w = s * wide * Math.sqrt(most(0, v * 1.06)) * (v > 0.8 ? 1 - (v - 0.8) * 1.6 : 1)
        const wave = S(v * 9 + s * 3 + n) * 0.07 * Math.abs(s) * v + S(s * 8 + n) * 0.05 * v
        const d = out * v + wave
        return new Vector3(x * d - z * w, tall * (v - 0.3 * out * v * v) - 0.04 - s * s * 0.12 * v, z * d + x * w)
      },
      (v) => v * 0.8,
      (u, v) => 0.55 + v * 0.35 + Math.abs(u - 0.5) * 0.5,
    )
  }
  return shape.build()
}

function urchin(): BufferGeometry {
  const shape = new Shape()
  const ball = (r: number) => (u: number, v: number) => new Vector3(S(v * PI) * C(u * 2 * PI) * r, C(v * PI) * r * 0.7 + 0.32, S(v * PI) * S(u * 2 * PI) * r)
  shape.sheet(8, 5, ball(0.55), () => 0, () => 0.35)
  for (let n = 0; n < 84; n++) {
    const y = 1 - ((n + 0.5) / 84) * 1.35
    const r = Math.sqrt(1 - y * y)
    const way = new Vector3(r * C(n * 2.4), y, r * S(n * 2.4))
    const root = way.clone().multiplyScalar(0.48).multiply(new Vector3(1, 0.7, 1))
    root.y += 0.32
    shape.tube([root, root.clone().addScaledVector(way, between(0.5, 0.8))], (v) => 0.034 * (1 - v * 0.85), 3, () => 0, (_, v) => 0.55 + v * 0.7)
  }
  return shape.build()
}

function star(): BufferGeometry {
  const shape = new Shape()
  shape.sheet(
    40,
    5,
    (u, v) => {
      const a = u * 2 * PI
      const arm = Math.abs(S(a * 2.5)) ** 0.75
      const edge = 1 - arm * 0.68
      return new Vector3(C(a) * edge * v, 0.2 * Math.sqrt(most(0, 1 - v * v)) * (1 - arm * v * 0.5) + 0.01, S(a) * edge * v)
    },
    () => 0,
    (u, v) => 0.75 + 0.3 * Math.abs(S(u * 62.8)) * S(v * 14) ** 2,
  )
  return shape.build()
}

/** A low column with a crown of short arms, open as it is under water. */
function anemone(): BufferGeometry {
  const shape = new Shape()
  const ring = (u: number, r: number, y: number) => new Vector3(C(u * 2 * PI) * r, y, S(u * 2 * PI) * r)
  shape.sheet(14, 2, (u, v) => ring(u, 0.52 - 0.1 * v, 0.34 * v - 0.04), () => 0, () => 0.4)
  shape.sheet(14, 3, (u, v) => ring(u, 0.42 * (1 - v) + 0.001, 0.3 + 0.08 * v), () => 0, (_, v) => 0.95 - 0.35 * v)
  for (let n = 0; n < 62; n++) {
    const a = n * 2.4, r = between(0.24, 0.43), out = between(0.24, 0.42)
    const p = (t: number) => new Vector3(C(a) * (r + out * t), 0.32 + 0.3 * t - 0.26 * t * t, S(a) * (r + out * t))
    shape.tube([p(0), p(0.5), p(1)], (v) => 0.046 * (1 - v * 0.6), 4, (v) => v * 0.16, (_, v) => 0.65 + v * 0.55)
  }
  return shape.build()
}

/** A crust of mussels, packed on end. */
function mussels(): BufferGeometry {
  const shape = new Shape()
  for (let n = 0; n < 34; n++) {
    const a = n * 2.4, d = 0.155 * Math.sqrt(n), x = C(a) * d, z = S(a) * d
    const turn = between(0, 2 * PI), lean = between(-0.5, 0.5), tall = between(0.2, 0.34)
    shape.sheet(6, 4, (u, v) => {
      const w = S(PI * least(1, 0.16 + v * 0.84)) * 0.095
      const c = C(u * 2 * PI) * w, s = S(u * 2 * PI) * w * 0.55
      return new Vector3(x + c * C(turn) - s * S(turn) + lean * v * tall, v * tall - 0.05, z + c * S(turn) + s * C(turn) + lean * 0.6 * v * tall)
    }, () => 0, (_, v) => 0.4 + 0.75 * v)
  }
  return shape.build()
}

/** The knot of roots that kelp holds the rock with. */
function holdfast(): BufferGeometry {
  const shape = new Shape()
  for (let n = 0; n < 34; n++) {
    const a = n * 2.4
    const r = between(0.55, 1.05)
    const high = between(0.55, 1)
    const bend = between(-0.35, 0.35)
    const p = (d: number, y: number, t: number) => new Vector3(C(a + t) * d, y, S(a + t) * d)
    shape.tube([p(0.08, high, 0), p(r * 0.42, high * 0.66, bend * 0.4), p(r * 0.78, high * 0.26, bend), p(r, -0.14, bend * 1.3)], (v) => 0.075 - v * 0.03, 4, () => 0, (_, v) => 0.65 + (1 - v) * 0.5)
  }
  return shape.build()
}

interface Growth {
  shape: () => BufferGeometry
  /** Size in metres, and the colours it comes in. */
  size: [number, number]
  colours: number[]
  /** Depths it lives at, and how often a place has it. */
  depth: [number, number]
  often: number
  /** How many stand together. */
  group: [number, number]
  /** Lies flat on the rock instead of growing up from it. */
  flat?: boolean
  /** How far out it is drawn, as a share of the whole. */
  reach: number
}

const KINDS: Growth[] = [
  { shape: surfgrass, size: [0.5, 0.95], colours: [0x4f7a22, 0x6b8d2c, 0x3f6a25], depth: [0.5, 5.5], often: 0.5, group: [3, 6], reach: 1 },
  { shape: understory, size: [0.7, 1.25], colours: [0x7a5a22, 0x6b5526, 0x8d6a28], depth: [3.2, 18], often: 0.22, group: [1, 3], reach: 1 },
  { shape: frills, size: [0.12, 0.27], colours: [0x7c2433, 0x94303a, 0x6a2a44, 0xa84a48], depth: [0.8, 19], often: 0.45, group: [2, 5], reach: 0.8 },
  { shape: () => feather(16, 15, 0.2, 0.05), size: [0.2, 0.44], colours: [0x8a6b2c, 0x75662e, 0x9b7a3c], depth: [0.6, 14], often: 0.6, group: [2, 6], reach: 0.9 },
  { shape: () => feather(15, 16, 0.16, 0.022), size: [0.16, 0.34], colours: [0x7a2030, 0x8c3038, 0x5f2238], depth: [1, 19], often: 0.3, group: [2, 5], reach: 0.75 },
  // Coralline algae: stiff, pale pink tufts.
  { shape: () => feather(20, 9, 0.13, 0.04), size: [0.08, 0.17], colours: [0xc79aa2, 0xb98390, 0xd4b0ae], depth: [0.4, 16], often: 0.5, group: [3, 7], reach: 0.55 },
  { shape: urchin, size: [0.045, 0.075], colours: [0x5b3470, 0x6d3c78, 0x7a2f3e], depth: [1, 18], often: 0.1, group: [2, 7], flat: true, reach: 0.6 },
  { shape: star, size: [0.09, 0.17], colours: [0xd06a22, 0xb8452a, 0x7d4a86, 0xc98a3a], depth: [1, 19], often: 0.045, group: [1, 2], flat: true, reach: 0.75 },
  // Giant green anemones and mussels, which only grow where the tide comes and goes.
  { shape: anemone, size: [0.07, 0.15], colours: [0x4f9160, 0x66a866, 0x3f8272, 0x7c9a58], depth: [0, 0], often: 0, group: [1, 4], flat: true, reach: 0.9 },
  { shape: mussels, size: [0.2, 0.38], colours: [0x2b3047, 0x343547, 0x252a3a], depth: [-0.3, 1.1], often: 0.34, group: [1, 4], flat: true, reach: 0.9 },
]
const HOLDFAST = KINDS.length

/** What lives in pools, as a place in the list above, and how often. */
const IN_POOLS = [[8, 0.3], [5, 0.2], [2, 0.05], [3, 0.1], [6, 0.13], [7, 0.05], [0, 0.1]] as const

interface Growing {
  kind: number
  x: number
  y: number
  z: number
  size: number
  up: Vector3
  yaw: number
  colour: Color
  /** Height of the pool it lives in. */
  pool?: number
}

const CELL = 2
const MOST = 4000
const REACH: Record<Quality, number> = { low: 0, medium: 15, high: 30 }

class Bed {
  readonly mesh: Mesh
  private readonly roots = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly ups = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly tints = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private count = 0

  constructor(shape: BufferGeometry, material: MeshLambertNodeMaterial) {
    const geometry = new InstancedBufferGeometry()
    geometry.instanceCount = 0
    geometry.setIndex(shape.index)
    for (const [name, values] of Object.entries(shape.attributes)) geometry.setAttribute(name, values)
    for (const [name, values] of [['root', this.roots], ['stand', this.ups], ['tint', this.tints]] as const) {
      geometry.setAttribute(name, values)
    }
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
    this.mesh.layers.set(CLOSE)
  }

  clear(): void {
    this.count = 0
  }

  put({ x, y, z, size, up, yaw, colour, pool = -99 }: Growing, scale: number): void {
    if (this.count >= MOST) return
    this.roots.array.set([x, y, z, size * scale], this.count * 4)
    this.ups.array.set([up.x, up.y, up.z, yaw], this.count * 4)
    this.tints.array.set([colour.r, colour.g, colour.b, pool], this.count++ * 4)
  }

  flush(): void {
    ;(this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.count
    this.mesh.visible = this.count > 0
    for (const a of [this.roots, this.ups, this.tints]) {
      a.clearUpdateRanges()
      if (this.count) a.addUpdateRange(0, this.count * a.itemSize)
      a.needsUpdate = true
    }
  }
}

/** Weeds and small animals on the rocks of a cold shore, around the eye. */
export class Garden implements Layer {
  readonly object = new Group()
  private readonly beds: Bed[]
  private readonly bed: ReefBed
  private readonly cells = new Map<string, Growing[]>()
  private readonly time = uniform(0)
  private readonly holdfasts = new Map<string, Kelp[]>()
  private reach = REACH.high
  private share = 1
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly sphere = new Sphere()

  constructor(
    private readonly ground: Ground,
    private readonly medium: Medium,
    noise: DataTexture,
    kelp: readonly Kelp[] = [],
    private readonly pools: readonly Pool[] = [],
  ) {
    this.bed = new ReefBed(ground, noise)
    const material = this.material()
    this.beds = [...KINDS.map((k) => k.shape), holdfast].map((shape) => new Bed(shape(), material))
    this.object.add(...this.beds.map((b) => b.mesh))
    for (const plant of kelp) {
      const key = `${floor(plant.x / CELL)},${floor(plant.z / CELL)}`
      this.holdfasts.set(key, [...(this.holdfasts.get(key) ?? []), plant])
    }
  }

  private material(): MeshLambertNodeMaterial {
    const material = new MeshLambertNodeMaterial({ side: DoubleSide })
    const root = attribute('root', 'vec4') as unknown as Node<'vec4'>
    const stand = attribute('stand', 'vec4') as unknown as Node<'vec4'>
    const tint = attribute('tint', 'vec4') as unknown as Node<'vec4'>
    const feel = attribute('feel', 'vec2') as unknown as Node<'vec2'>
    const own = attribute('normal', 'vec3') as unknown as Node<'vec3'>
    const { swell, sky } = this.medium
    const facing = varying(vec3(0, 1, 0), 'gardenFacing')
    material.positionNode = Fn(() => {
      const up = stand.xyz
      const u = normalize(cross(up, vec3(C(1), 0, S(1)))).toVar()
      const v = cross(u, up).toVar()
      const c = cos(stand.w).toVar()
      const s = sin(stand.w).toVar()
      const place = (p: Node<'vec3'>) => u.mul(p.x.mul(c).sub(p.z.mul(s))).add(up.mul(p.y)).add(v.mul(p.x.mul(s).add(p.z.mul(c))))
      facing.assign(place(own))
      // Weed that the tide has left lies down on the rock.
      const dry = smoothstep(-0.12, 0.2, root.y.sub(max(swell.level, tint.w))).mul(feel.x.clamp(0, 1)).toVar()
      const lean = vec3(S(1.1), 0, C(1.1)).mul(positionGeometry.y.mul(dry).mul(0.7))
      const p = place(positionGeometry.mul(vec3(1, float(1).sub(dry.mul(0.82)), 1)).add(lean)).mul(root.w).toVar()
      // The surge is felt least close to the bottom, but these stand in it all day.
      const waves = swell.sample(root.xz).toVar()
      const surge = swell.sway(root.xz, waves, root.y).mul(0.55).toVar()
      const ripple = sin(this.time.mul(1.7).add(root.x.mul(2.1)).add(root.z.mul(1.3)).add(feel.x.mul(3))).mul(0.05)
      const long = length(surge).toVar()
      const held = float(0.85).div(max(long, 0.85))
      const push = vec3(surge.x.mul(held).add(ripple), 0, surge.y.mul(held).add(ripple.mul(0.6))).mul(feel.x).mul(root.w).mul(dry.oneMinus())
      p.addAssign(push)
      p.y.subAssign(dot(push, push).mul(0.4).div(root.w.max(0.05)))
      return p.add(root.xyz)
    })() as unknown as Node<'vec3'>
    material.normalNode = transformNormalToView(normalize(facing.add(vec3(0, 0.25, 0))))
    const colour = tint.rgb.mul(mix(float(0.5), float(1.25), smoothstep(0.3, 1.25, feel.y)))
    material.colorNode = colour
    material.emissiveNode = colour.mul(sky.light.direct).mul(feel.x.clamp(0, 1)).mul(0.07)
    return material
  }

  setQuality(density: Quality, distance: Quality): void {
    this.reach = REACH[distance]
    if (this.share === SHARE[density]) return
    this.share = SHARE[density]
    this.cells.clear()
  }

  private grow(i: number, j: number): Growing[] {
    const chance = randomAt(i + 7919, j - 104729)
    const out: Growing[] = []
    const { bed, ground } = this
    const add = (kind: number, x: number, z: number, size: number, colour: number, flat = false, pool?: number) => {
      if (!ground.site.firm(x, z)) return
      const y = bed.solidAt(x, z)
      const d = 0.12
      const up = new Vector3(bed.topAt(x - d, z) - bed.topAt(x + d, z), 2 * d, bed.topAt(x, z - d) - bed.topAt(x, z + d)).normalize()
      if (!flat) up.set(up.x * 0.35, 1, up.z * 0.35).normalize()
      out.push({ kind, x, y, z, size, up, yaw: flat ? chance() * 2 * PI : chance() * 1.4 - 0.7, colour: new Color(colour).multiplyScalar(0.75 + chance() * 0.5), pool })
    }
    KINDS.forEach(({ depth: [low, high], often, group: [few, many], size, colours, flat }, kind) => {
      for (let n = 0; n < 3; n++) {
        const x = (i + chance()) * CELL
        const z = (j + chance()) * CELL
        const luck = chance() / this.share
        const count = floor(few + chance() * (many - few + 1))
        const y = ground.site.heightAt(x, z)
        // Too dark in caves.
        if (ground.site.roofAt(x, z) < Infinity) continue
        const fits = least(1, most(0, (-y - low) / 0.6)) * least(1, most(0, (high + y) / 2))
        // Each kind has places where it does well.
        const patch = 0.35 + 0.65 * (0.5 + 0.5 * S(x * 0.31 + kind * 2.1 + 1.7 * S(z * 0.23 + kind)))
        if (luck > often * fits * patch * least(1, most(0, (ground.brokenAt(x, z) - 0.2) * 3))) continue
        const spread = 0.12 + size[1] * 0.75
        for (let k = 0; k < count; k++)
          add(kind, x + (chance() - 0.5) * 2 * spread * Math.sqrt(k), z + (chance() - 0.5) * 2 * spread * Math.sqrt(k), size[0] + chance() * (size[1] - size[0]), colours[floor(chance() * colours.length)]!, flat)
      }
    })
    for (let n = 0; n < 15 && this.pools.length; n++) {
      const x = (i + chance()) * CELL, z = (j + chance()) * CELL
      const luck = chance() / this.share
      const pool = poolAt(this.pools, x, z)
      if (!pool || pool.level - ground.site.heightAt(x, z) < 0.1) continue
      let sum = 0
      const kind = IN_POOLS.find(([, often]) => luck < (sum += often))?.[0]
      if (kind === undefined) continue
      const { size: [small, big], colours, flat, group } = KINDS[kind]!
      const weed = !flat && kind !== 5
      for (let k = Math.ceil(chance() * group[1]); k > 0; k--) {
        const size = small + chance() * (big - small)
        add(kind, x + (k - 1) * 0.16 * C(k * 2.4), z + (k - 1) * 0.16 * S(k * 2.4), size * (weed ? 0.5 : 1), colours[floor(chance() * colours.length)]!, flat, pool.level)
      }
    }
    for (const plant of this.holdfasts.get(`${i},${j}`) ?? []) add(HOLDFAST, plant.x, plant.z, 0.26 + plant.fronds * 0.014, 0x8a6a34)
    return out
  }

  update({ time, camera }: Frame): void {
    this.time.value = time % 10_000
    const { beds, reach, cells, frustum, sphere } = this
    for (const b of beds) b.clear()
    const { x, y, z } = camera.position
    if (reach && y - this.ground.heightAt(x, z) < reach) {
      frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
      // A few at a time, so that no frame is slow. The furthest are too faint to be missed.
      let room = cells.size ? 8 : Infinity
      for (let ring = 0; ring <= Math.ceil(reach / CELL); ring++)
        for (let i = floor(x / CELL) - ring; i <= floor(x / CELL) + ring; i++)
          for (let j = floor(z / CELL) - ring; j <= floor(z / CELL) + ring; j++) {
            if (most(Math.abs(i - floor(x / CELL)), Math.abs(j - floor(z / CELL))) !== ring) continue
            const key = `${i},${j}`
            let cell = cells.get(key)
            if (!cell) {
              if (room-- <= 0) continue
              cells.set(key, (cell = this.grow(i, j)))
            }
            for (const g of cell) {
              const away = hypot(g.x - x, g.y - y, g.z - z)
              const far = reach * (KINDS[g.kind]?.reach ?? 1.15)
              if (away > far) continue
              sphere.center.set(g.x, g.y, g.z)
              sphere.radius = g.size + 0.2
              if (frustum.intersectsSphere(sphere)) beds[g.kind]!.put(g, least(1, (far - away) / (far * 0.55)))
            }
          }
      if (cells.size > 2400) for (const key of cells.keys()) {
        const [i, j] = key.split(',').map(Number)
        if (hypot(i! * CELL - x, j! * CELL - z) > reach * 2) cells.delete(key)
      }
    }
    for (const b of beds) b.flush()
  }
}
