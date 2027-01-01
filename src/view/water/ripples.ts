import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  OrthographicCamera,
  Color,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  NoBlending,
  QuadMesh,
  RenderTarget,
  RepeatWrapping,
  Vector4,
  type Node,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  abs,
  cos,
  dFdx,
  dFdy,
  float,
  Fn,
  Loop,
  min,
  positionGeometry,
  screenUV,
  sin,
  texture,
  uniformArray,
  varying,
  vec2,
  vec4,
} from 'three/tsl'
import type { Daylight } from './sun'

const TAU = 2 * Math.PI
const WAVES = 30

/** Side of each tile in metres, the longest wave in it, and how steep its waves are together. */
const TILES = [
  { size: 21.9, longest: 6.4, shortest: 1.5, steep: 0.046 },
  { size: 7.3, longest: 1.7, shortest: 0.3, steep: 0.095 },
  { size: 2.07, longest: 0.42, shortest: 0.055, steep: 0.1 },
] as const

export const RIPPLE_TILES = TILES.map((t) => t.size) as [number, number, number]

/** Metres of water the sunlight crosses before the caustics in the texture are at their sharpest. */
const FOCUS = 2.1

export function repeating(size: number, mipmaps: boolean): RenderTarget {
  const target = new RenderTarget(size, size, { type: HalfFloatType, depthBuffer: false })
  const t = target.texture
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter
  t.generateMipmaps = mipmaps
  t.anisotropy = mipmaps ? 4 : 1
  return target
}

export function pass(colour: Node<'vec4'>): QuadMesh {
  const material = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, fog: false, blending: NoBlending })
  material.outputNode = colour
  return new QuadMesh(material)
}

/**
 * Wind ripples too small for the simulation, as tiles of real travelling waves. Each wave fits its
 * tile a whole number of times and moves at the speed water gives its length, so nothing slides
 * like a texture. RG holds the slope, B the slope squared (so mipmaps know how rough the water is
 * from afar) and A the height.
 */
class Tile {
  readonly target: RenderTarget
  private readonly phases = Array.from({ length: WAVES }, () => new Vector4())
  private readonly omegas: number[] = []
  private readonly quad: QuadMesh

  constructor(
    { size, longest, shortest, steep }: (typeof TILES)[number],
    pixels: number,
    seed: number,
  ) {
    let state = seed
    const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
    const wind = (-112 * Math.PI) / 180
    const waves: { m: number; n: number; weight: number }[] = []
    while (waves.length < WAVES) {
      const length = longest * (shortest / longest) ** ((waves.length + random()) / WAVES)
      const turn = (random() + random() + random() - 1.5) * 1.5
      const m = Math.round((Math.sin(wind + turn) * size) / length)
      const n = Math.round((-Math.cos(wind + turn) * size) / length)
      if ((m || n) && !waves.some((w) => w.m === m && w.n === n)) waves.push({ m, n, weight: 0.5 + random() })
    }
    const total = Math.sqrt(waves.reduce((t, w) => t + w.weight ** 2 / 2, 0))
    waves.forEach(({ m, n, weight }, i) => {
      const k = (TAU * Math.hypot(m, n)) / size
      this.phases[i]!.set(m, n, (weight * steep) / total, random() * TAU)
      // Gravity, plus the surface tension that carries the finest ripples.
      this.omegas.push(Math.sqrt(9.81 * k + 7.4e-5 * k ** 3))
    })
    this.target = repeating(pixels, true)
    const list = uniformArray(this.phases, 'vec4')
    const colour = Fn(() => {
      const at = screenUV.mul(TAU).toVar()
      const slope = vec2(0).toVar()
      const height = float(0).toVar()
      Loop(WAVES, ({ i }) => {
        const w = list.element(i) as unknown as Node<'vec4'>
        const angle = at.x.mul(w.x).add(at.y.mul(w.y)).sub(w.w).toVar()
        const k = w.xy.length().toVar()
        slope.addAssign(w.xy.div(k).mul(cos(angle).mul(w.z)))
        height.addAssign(sin(angle).mul(w.z).div(k.mul(TAU / size)))
      })
      return vec4(slope, slope.dot(slope), height)
    })() as unknown as Node<'vec4'>
    this.quad = pass(colour)
  }

  render(renderer: WebGPURenderer, dt: number): void {
    this.phases.forEach((w, i) => (w.w = (w.w + this.omegas[i]! * dt) % TAU))
    renderer.setRenderTarget(this.target)
    this.quad.render(renderer)
  }
}

/** Sunlight bent by the middle tile of ripples and gathered on a flat floor below. */
class Caustics {
  readonly target: RenderTarget
  private readonly mesh: Mesh
  private readonly camera = new OrthographicCamera()

  constructor(ripples: Texture, size: number, pixels: number, side: number, sky: Daylight) {
    this.target = repeating(pixels, true)
    this.target.samples = 4
    // Light that leaves one edge of the tile comes back in at the other, so the grid overlaps it.
    const margin = 0.16
    const grid = new Float32Array((side + 1) ** 2 * 3)
    const index: number[] = []
    for (let j = 0, a = 0; j <= side; j++) {
      for (let i = 0; i <= side; i++, a++) {
        grid.set([(i / side) * (1 + 2 * margin) - margin, (j / side) * (1 + 2 * margin) - margin, 0], a * 3)
        if (i < side && j < side) index.push(a, a + 1, a + side + 1, a + 1, a + side + 2, a + side + 1)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(grid, 3))
    geometry.setIndex(index)
    const material = new MeshBasicNodeMaterial({
      depthTest: false,
      depthWrite: false,
      fog: false,
      side: DoubleSide,
      transparent: true,
      blending: AdditiveBlending,
      premultipliedAlpha: true,
    })
    // The grid is folded over itself, and would otherwise be drawn once for each side of it.
    material.forceSinglePass = true
    const from = positionGeometry.xy
    const slope = texture(ripples, from).level(float(0)).rg
    // To first order a slope turns the ray sideways by a quarter of itself.
    const to = from.add(slope.mul(-0.25 * FOCUS / size).div(sky.direction.y.max(0.44)))
    material.vertexNode = vec4(to.mul(vec2(2, -2)).add(vec2(-1, 1)), 0, 1)
    const source = varying(from)
    const spread = abs(dFdx(source.x).mul(dFdy(source.y)).sub(dFdx(source.y).mul(dFdy(source.x))))
    const light = min(spread.mul(pixels * pixels), 7)
    material.outputNode = vec4(light, light, light, 1)
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
  }

  render(renderer: WebGPURenderer): void {
    renderer.setRenderTarget(this.target)
    renderer.render(this.mesh, this.camera)
  }
}

const black = new Color(0, 0, 0)

export class Ripples {
  private readonly tiles: Tile[]
  private readonly caustics: Caustics
  private last = -1

  constructor(private readonly sky: Daylight) {
    this.tiles = TILES.map((t, i) => new Tile(t, 256, 11 + i * 7))
    this.caustics = new Caustics(this.tiles[1]!.target.texture, TILES[1].size, 512, 420, sky)
  }

  render(renderer: WebGPURenderer, time: number): void {
    const dt = this.last < 0 ? 0 : Math.min(1, Math.max(0, time - this.last))
    this.last = time
    renderer.setClearColor(black, 0)
    for (const tile of this.tiles) tile.render(renderer, dt)
    if (this.sky.cloud.value < 1) this.caustics.render(renderer)
    renderer.setRenderTarget(null)
  }

  /** Slope of the ripples in `xy`, and the spread of slopes too fine to see from here in `z`. */
  slope(xz: Node<'vec2'>, calm: Node<'float'>): Node<'vec3'> {
    const turn = (c: number, s: number) => [vec2(c, s), vec2(-s, c)] as const
    let slope: Node<'vec2'> = vec2(0)
    let rough: Node<'float'> = float(0)
    this.tiles.forEach((tile, i) => {
      const angle = [0.5, 0, -0.35][i]!
      const [u, v] = turn(Math.cos(angle), Math.sin(angle))
      const at = vec2(xz.dot(u), xz.dot(v)).div(TILES[i]!.size)
      const t = texture(tile.target.texture, at).bias(float(0.6)).toVar()
      slope = slope.add(u.mul(t.r)).add(v.mul(t.g))
      rough = rough.add(t.b.sub(t.rg.dot(t.rg)).max(0))
    })
    return vec4(slope.mul(calm), rough.mul(calm).mul(calm), 0).xyz
  }

  /** Brightness of sunlight on the floor `depth` metres down, around 1. */
  light(xz: Node<'vec2'>, depth: Node<'float'>, level?: Node<'float'>): Node<'float'> {
    const size = TILES[1].size
    const map = this.caustics.target.texture
    const blur = (level ?? float(0)).add(depth.div(4).max(1).log2()).add(0.7)
    const fine = level ? texture(map, xz.div(size * 0.72)).level(blur) : texture(map, xz.div(size * 0.72)).bias(blur)
    const wide = vec2(xz.x.mul(0.5).add(xz.y.mul(0.27)), xz.y.mul(0.5).sub(xz.x.mul(0.27))).div(size)
    const broad = level ? texture(map, wide).level(blur) : texture(map, wide).bias(blur)
    return fine.r.mul(0.62).add(broad.r.mul(0.38))
  }
}
