import {
  Box3,
  CanvasTexture,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshLambertNodeMaterial,
  PlaneGeometry,
  RedFormat,
  SRGBColorSpace,
  type BufferGeometry,
  type Node,
} from 'three/webgpu'
import { attribute, cameraPosition, cos, float, length, positionGeometry, sin, smoothstep, texture, transformNormalToView, uniform, uv, vec2, vec3 } from 'three/tsl'
import { growKelp, type Kelp, type KelpInfo } from '../../life/kelp'
import type { Boat } from '../../sim/boat'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import { SHADE } from '../shadows'
import type { Frame, Layer, Quality } from '../stage'
import { Current, frond, frondMaterial, type Detail } from './frond'

const FINE: Detail = { blades: 96, rows: 7, columns: 2, joints: 30, sides: 4, bladders: true, wide: 1 }
const PLAIN: Detail = { blades: 96, rows: 3, columns: 1, joints: 16, sides: 2, bladders: false, wide: 0.9 }
const COARSE: Detail = { blades: 48, rows: 2, columns: 1, joints: 9, sides: 1, bladders: false, wide: 1.35 }

/** Metres out to which each is used, under water and from the air. */
const REACH: Record<Quality, { fine: number; plain: number; wet: number; dry: number; shade: number }> = {
  low: { fine: 0, plain: 7, wet: 17, dry: 16, shade: 0 },
  medium: { fine: 4, plain: 11, wet: 20, dry: 19, shade: 12 },
  high: { fine: 6.5, plain: 15, wet: 24, dry: 22, shade: 18 },
}
const BUCKET = 10
/** Metres across a cell of the map of the canopy. */
const SQUARE = 0.5
const MOST = 2600

/** One level of detail: fronds drawn together, listed anew each frame. */
class Stand {
  readonly mesh: Mesh
  private readonly roots = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly grows = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private count = 0

  constructor(shape: BufferGeometry, material: MeshLambertNodeMaterial) {
    const geometry = new InstancedBufferGeometry()
    geometry.setIndex(shape.index)
    for (const [name, values] of Object.entries(shape.attributes)) geometry.setAttribute(name, values)
    geometry.setAttribute('root', this.roots.setUsage(DynamicDrawUsage) as InstancedBufferAttribute)
    geometry.setAttribute('grow', this.grows.setUsage(DynamicDrawUsage) as InstancedBufferAttribute)
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }

  clear(): void {
    this.count = 0
  }

  put({ x, y, z, fronds, quirk }: Kelp, size: number): void {
    for (let n = 0; n < fronds && this.count < MOST; n++) {
      const a = (quirk * 97.3 + n * 0.61803) % 1
      const b = (quirk * 331.7 + n * 0.75488) % 1
      const turn = a * 6.283
      const o = this.count++ * 4
      this.roots.array.set([x + Math.cos(turn) * 0.13, y, z + Math.sin(turn) * 0.13, size], o)
      // They trail down current, more or less, once they reach the top.
      this.grows.array.set([2.5 + (a - 0.5) * 3.6, 0.6 + b * 5.4, 0.12 + b * 0.62, a * 0.7 + b * 0.3], o)
    }
  }

  flush(): void {
    const { geometry } = this.mesh as Mesh<InstancedBufferGeometry>
    geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
    for (const a of [this.roots, this.grows]) {
      a.clearUpdateRanges()
      if (this.count) a.addUpdateRange(0, this.count * 4)
      a.needsUpdate = true
    }
  }
}

/** A forest of giant kelp. Nothing in it stops a swimmer. */
export class Forest implements Layer {
  readonly object = new Group()
  /** Moving boats part the canopy. */
  boats: readonly Boat[] = []
  readonly plants: readonly Kelp[]
  private readonly buckets = new Map<string, Kelp[]>()
  private readonly current = new Current()
  private readonly stands: readonly [Stand, Stand, Stand]
  private readonly shade: Stand
  private readonly mat: Mesh
  private reach = REACH.high
  private readonly under = uniform(0)
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly box = new Box3()
  private readonly cover: Uint8Array<ArrayBuffer>
  private readonly corner: { x: number; z: number; width: number; height: number }

  constructor(
    info: KelpInfo,
    ground: Ground,
    private readonly medium: Medium,
    fallback: boolean,
  ) {
    const { swell, sky } = medium
    this.plants = growKelp(info, ground)
    for (const plant of this.plants) {
      const key = `${Math.floor(plant.x / BUCKET)},${Math.floor(plant.z / BUCKET)}`
      const bucket = this.buckets.get(key)
      if (bucket) bucket.push(plant)
      else this.buckets.set(key, [plant])
    }
    const fine = frondMaterial(swell, this.current, sky.light, this.under, true)
    const plain = frondMaterial(swell, this.current, sky.light, this.under, false)
    const coarse = frond(COARSE)
    this.stands = [new Stand(frond(fallback ? { ...FINE, rows: 5, joints: 24 } : FINE), fine), new Stand(frond(PLAIN), plain), new Stand(coarse, plain)]
    this.shade = new Stand(coarse, plain)
    this.shade.mesh.castShadow = true
    this.shade.mesh.layers.set(SHADE)
    this.mat = this.canopy()
    this.object.add(...this.stands.map((s) => s.mesh), this.shade.mesh, this.mat)

    const xs = info.forests.flat().map((p) => p[0])
    const zs = info.forests.flat().map((p) => p[1])
    const x = Math.min(...xs) - 12
    const z = Math.min(...zs) - 12
    this.corner = { x, z, width: Math.ceil((Math.max(...xs) + 12 - x) / SQUARE), height: Math.ceil((Math.max(...zs) + 12 - z) / SQUARE) }
    this.cover = this.shadeMap()
    const { width, height } = this.corner
    const map = new DataTexture(this.cover, width, height, RedFormat)
    map.minFilter = map.magFilter = LinearFilter
    map.unpackAlignment = 1
    map.needsUpdate = true
    medium.openAbove = (at) => float(1).sub(texture(map, at.sub(this.current.lean.mul(0.5)).sub(vec2(x, z)).div(vec2(width, height).mul(SQUARE))).level(float(0)).r)
  }

  /** How much of the sky the canopy hides, in squares of half a metre. */
  private shadeMap(): Uint8Array<ArrayBuffer> {
    const { x, z, width, height } = this.corner
    const map = new Uint8Array(width * height)
    const hash = (n: number) => Math.abs((Math.sin(n * 12.9898) * 43758.5453) % 1)
    for (const p of this.plants) {
      // Strands of blades trailing from each plant, with gaps between them.
      for (let n = 0; n < p.fronds * 3; n++) {
        const a = hash(p.quirk * 91 + n)
        const b = hash(p.quirk * 47 + n * 3.1)
        const turn = 2.5 + (a - 0.5) * 3.6
        const far = b * 6
        const u = (p.x + Math.cos(turn) * far - 0.9 - x) / SQUARE
        const v = (p.z + Math.sin(turn) * far + 0.7 - z) / SQUARE
        for (let j = Math.floor(v) - 1; j <= v + 2; j++)
          for (let i = Math.floor(u) - 1; i <= u + 2; i++) {
            const w = Math.max(0, 1 - Math.hypot(i - u, j - v) / 1.9)
            if (i >= 0 && j >= 0 && i < width && j < height) map[j * width + i] = Math.min(255, map[j * width + i]! + w * 190)
          }
      }
    }
    return map
  }

  /** The share of sky hidden over the five metres or so around a place. */
  private coverAt(x: number, z: number): number {
    const { width, height } = this.corner
    let sum = 0
    for (let n = 0; n < 48; n++) {
      const r = Math.sqrt((n + 0.5) / 48) * 6
      const i = Math.round((x + Math.cos(n * 2.4) * r - this.corner.x) / SQUARE)
      const j = Math.round((z + Math.sin(n * 2.4) * r - this.corner.z) / SQUARE)
      if (i >= 0 && j >= 0 && i < width && j < height) sum += this.cover[j * width + i]!
    }
    return sum / (48 * 255)
  }

  /** The top of the forest as seen from far off: one patch of floating blades for each plant. */
  private canopy(): Mesh {
    const shape = new PlaneGeometry(1, 1, 2, 2).rotateX(-Math.PI / 2)
    const geometry = new InstancedBufferGeometry()
    geometry.setIndex(shape.index)
    for (const [name, values] of Object.entries(shape.attributes)) geometry.setAttribute(name, values)
    const roots = new Float32Array(this.plants.length * 4)
    this.plants.forEach((p, i) => roots.set([p.x, p.y, p.z, p.quirk], i * 4))
    geometry.setAttribute('root', new InstancedBufferAttribute(roots, 4))
    geometry.instanceCount = this.plants.length
    const root = attribute('root', 'vec4') as unknown as Node<'vec4'>
    const map = new CanvasTexture(mat())
    map.colorSpace = SRGBColorSpace
    map.anisotropy = 8
    const { swell, sky } = this.medium
    const turn = root.w.sub(0.5).mul(2.2).add(2.5)
    const size = root.w.mul(37).fract().mul(3.4).add(6.6)
    const flat = positionGeometry.xz.mul(vec2(size, size.mul(0.72))).add(vec2(size.mul(0.36), 0))
    const at = root.xz.add(vec2(flat.x.mul(cos(turn)).sub(flat.y.mul(sin(turn))), flat.x.mul(sin(turn)).add(flat.y.mul(cos(turn))))).add(this.current.lean).toVar()
    const away = length(vec3(at.x, 0, at.y).sub(cameraPosition)).toVar()
    const level = swell.height(at, root.y).toVar()
    const near = smoothstep(REACH.low.dry * 0.6, REACH.low.dry, away)
    const material = new MeshLambertNodeMaterial({ map, side: DoubleSide, alphaTest: 0.35 })
    // Just under the surface, so that the water still shines over it.
    material.positionNode = vec3(at.x, level.sub(root.w.mul(53).fract().pow(2.5).mul(0.7)).sub(0.035).sub(away.mul(0.0012).min(0.25)).sub(near.oneMinus().mul(0.6)), at.y)
    material.normalNode = transformNormalToView(vec3(0, 1, 0))
    const shown = texture(map, uv())
    material.opacityNode = shown.a.mul(near)
    material.colorNode = shown.rgb.mul(float(0.62).add(root.w.mul(71).fract().mul(0.3)))
    material.emissiveNode = shown.rgb.mul(sky.light.direct).mul(0.02)
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    return mesh
  }

  setQuality(_density: Quality, distance: Quality): void {
    this.reach = REACH[distance]
  }

  private around(x: number, z: number, far: number, each: (plant: Kelp, away: number) => void): void {
    for (let i = Math.floor((x - far) / BUCKET); i <= (x + far) / BUCKET; i++)
      for (let j = Math.floor((z - far) / BUCKET); j <= (z + far) / BUCKET; j++)
        for (const plant of this.buckets.get(`${i},${j}`) ?? []) {
          const away = Math.hypot(plant.x - x, plant.z - z)
          if (away < far) each(plant, away)
        }
  }

  update({ time, camera, focus }: Frame): void {
    const { current, reach, stands, shade, frustum, box } = this
    const eye = camera.position
    const level = this.medium.eyeLevel.value
    const wet = eye.y < level
    current.setTime(time)
    this.under.value = Number(wet)
    current.eye.value.copy(eye)
    current.sight.value.subVectors(focus, eye).multiplyScalar(0.8).clampLength(0, 7)
    const bodies: [number, number, number, number][] = [
      [focus.x, focus.y, focus.z, 2],
      [eye.x, eye.y, eye.z, 1.5],
      ...this.boats.map((b): [number, number, number, number] => [b.x, b.y, b.z, 3.4]),
    ]
    current.bodies.forEach((body, i) => body.set(...(bodies[i] ?? [0, -999, 0, 1])))

    frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
    for (const stand of [...stands, shade]) stand.clear()
    const far = wet ? reach.wet : reach.dry
    const up = Math.max(0, eye.y - level)
    if (up < far)
      this.around(eye.x, eye.z, far, (plant, flat) => {
        const away = Math.hypot(flat, up)
        if (away > far) return
        box.min.set(plant.x - 7, plant.y, plant.z - 7)
        box.max.set(plant.x + 7, 0.6, plant.z + 7)
        if (!frustum.intersectsBox(box)) return
        const size = Math.min(1, (far - away) / (far * 0.16))
        stands[away < reach.fine ? 0 : away < reach.plain ? 1 : 2].put(plant, size)
      })
    if (reach.shade && focus.y < 3) this.around(focus.x, focus.z, reach.shade, (plant) => shade.put(plant, 1))
    for (const stand of [...stands, shade]) stand.flush()
    this.mat.visible = eye.y > level - 0.6
    this.medium.canopy.value = wet ? this.coverAt(eye.x, eye.z) : 0
  }
}

/** A patch of blades afloat, drawn once. */
function mat(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  const size = (canvas.width = canvas.height = 1024)
  const ink = canvas.getContext('2d')!
  let seed = 9
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  // Clear parts keep the colour of a blade, or its rim would turn pale from afar.
  ink.fillStyle = 'rgba(104, 90, 42, 0.004)'
  ink.fillRect(0, 0, size, size)
  for (let strand = 0; strand < 17; strand++) {
    let x = size * (0.05 + rand() ** 2 * 0.6)
    let y = size * (0.5 + (rand() - 0.5) * 0.6)
    let way = (rand() - 0.5) * 0.9
    const steps = 14 + rand() * 40
    for (let n = 0; n < steps; n++) {
      way += (rand() - 0.5) * 0.26 - (way * 0.02)
      const nx = x + Math.cos(way) * 15
      const ny = y + Math.sin(way) * 15
      ink.strokeStyle = '#4c3d18'
      ink.lineWidth = 3
      ink.beginPath()
      ink.moveTo(x, y)
      ink.lineTo(nx, ny)
      ink.stroke()
      x = nx
      y = ny
      if (x < 60 || y < 70 || x > size - 60 || y > size - 70) break
      const long = 42 + rand() * 42
      ink.save()
      ink.translate(x, y)
      ink.rotate(way + (n % 2 ? 1 : -1) * (0.45 + rand() * 0.7))
      const shade = rand()
      ink.fillStyle = `rgb(${70 + shade * 50}, ${66 + shade * 46}, ${38 + shade * 24})`
      ink.beginPath()
      ink.moveTo(0, 0)
      ink.bezierCurveTo(long * 0.3, -9 - rand() * 4, long * 0.7, -7, long, 0)
      ink.bezierCurveTo(long * 0.7, 7, long * 0.3, 9 + rand() * 4, 0, 0)
      ink.fill()
      ink.strokeStyle = 'rgba(70, 48, 10, 0.5)'
      ink.lineWidth = 1
      ink.stroke()
      ink.restore()
    }
  }
  return canvas
}
