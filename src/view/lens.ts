import {
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  NoBlending,
  MeshBasicNodeMaterial,
  QuadMesh,
  RenderTarget,
  Vector2,
  type Node,
  type PerspectiveCamera,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  abs,
  agxToneMapping,
  dot,
  exp,
  float,
  Fn,
  fract,
  length,
  Loop,
  luminance,
  max,
  min,
  mix,
  pow,
  screenCoordinate,
  screenUV,
  sin,
  smoothstep,
  sRGBTransferOETF,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import type { Medium } from './medium'
import type { Ripples } from './water/ripples'
import { SUN_BELOW } from './water/sun'

const SHAFT_STEPS = 12

/** The camera: it gathers the picture, adds sun shafts and glare, and develops it for the screen. */
export class Lens {
  private readonly target: RenderTarget
  private readonly shafts = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  private readonly shaftQuad: QuadMesh
  private readonly screen: QuadMesh
  private readonly plain: QuadMesh
  private readonly exposure = uniform(1)
  private readonly tan = uniform(new Vector2())
  /** Turns a depth sample back into metres. */
  private readonly unproject = uniform(new Vector2())
  private readonly time = uniform(0)
  /** Water height at the eye. */
  private readonly level = uniform(0)
  private readonly drowned = uniform(0)
  private readonly texel = uniform(new Vector2())
  private readonly size = new Vector2()
  private readonly camera: { matrix: Node<'mat4'>; position: Node<'vec3'> }
  private settled = false
  fancy = true

  constructor(medium: Medium, ripples: Ripples, samples: number) {
    this.target = new RenderTarget(1, 1, { type: HalfFloatType, samples })
    this.target.depthTexture = new DepthTexture(1, 1, FloatType)
    this.shafts.texture.minFilter = this.shafts.texture.magFilter = LinearFilter
    this.camera = { matrix: uniform('mat4') as unknown as Node<'mat4'>, position: uniform('vec3') as unknown as Node<'vec3'> }

    const ray = (uv: Node<'vec2'>) => {
      const across = uv.sub(0.5).mul(vec2(2, -2)).mul(this.tan)
      return this.camera.matrix.mul(vec4(across, -1, 0)).xyz
    }
    const shaft = Fn(() => {
      const way = ray(screenUV).toVar()
      const stretch = length(way).toVar()
      const direction = way.div(stretch).toVar()
      const depth = (texture(this.target.depthTexture!, screenUV) as unknown as Node<'vec4'>).r
      const z = this.unproject.y.div(depth.add(this.unproject.x))
      const distance = min(abs(z).mul(stretch), 18).toVar()
      // Each block of 4 by 4 pixels samples 16 different depths; the lens averages them again.
      const cell = screenCoordinate.xy.floor().mod(4).toVar()
      const half = cell.mod(2).toVar()
      const quarter = cell.div(2).floor().toVar()
      const order = (v: Node<'vec2'>) => v.x.add(v.y.mul(2)).sub(v.x.mul(v.y).mul(4)).add(v.y).abs()
      const jitter = order(half).mul(4).add(order(quarter)).add(0.5).div(16)
      const sum = float(0).toVar()
      Loop(SHAFT_STEPS, ({ i }) => {
        const t = float(i).add(jitter).div(SHAFT_STEPS).pow(1.4).mul(distance).toVar()
        const p = this.camera.position.add(direction.mul(t)).toVar()
        const down = this.level.sub(p.y).max(0).toVar()
        const entry = p.xz.sub(vec2(SUN_BELOW.x, SUN_BELOW.z).mul(down.div(-SUN_BELOW.y)))
        const light = ripples.light(entry, down, float(2.2)).sub(1)
        sum.addAssign(light.mul(exp(t.mul(-0.1).sub(down.mul(0.06)))).mul(smoothstep(0, 1, t)))
      })
      const towards = max(dot(direction, medium.sun), 0)
      const phase = pow(towards, 5).mul(1.6).add(0.3)
      return vec4(sum.div(SHAFT_STEPS).mul(phase).mul(distance.div(18).mul(0.7).add(0.3)), 0, 0, 1)
    })() as unknown as Node<'vec4'>
    this.shaftQuad = quad(shaft)

    const develop = (fancy: boolean) => {
      const source = texture(this.target.texture)
      const glare = fancy ? bloom(source as unknown as Node<'vec4'>, 0.16, 0.55, 1.5) : undefined
      return Fn(() => {
        const uv = screenUV.toVar()
        // Where the water line crosses the glass it clings, bends the view and darkens it.
        const way = ray(uv)
        const h = medium.lensHeight(way.div(length(way)), this.camera.position).toVar()
        const band = exp(h.mul(h).div(-0.0000065)).toVar()
        const shifted = uv.add(vec2(0, band.mul(0.035))).clamp(0.001, 0.999).toVar()
        const colour = (source.sample(shifted) as unknown as Node<'vec4'>).rgb.toVar()
        const water = smoothstep(0.0005, -0.0005, h).toVar()
        if (fancy) {
          const soft = (x: number, y: number) => (texture(this.shafts.texture, shifted.add(vec2(x, y).mul(this.texel))) as unknown as Node<'vec4'>).r
          const beam = soft(-1, -1).add(soft(1, -1)).add(soft(-1, 1)).add(soft(1, 1)).div(4).mul(this.drowned).mul(water)
          colour.addAssign(vec3(0.14, 0.5, 0.6).mul(beam))
          colour.assign(max(colour, vec3(0)))
          colour.addAssign((glare as unknown as Node<'vec4'>).rgb)
        }
        const edge = exp(pow(h.add(0.0011).div(0.0011), 2).negate())
        colour.mulAssign(float(1).sub(band.mul(0.22)).sub(edge.mul(0.12)))

        const centre = uv.sub(0.5).toVar()
        const corner = dot(centre, centre)
        colour.mulAssign(float(1).sub(corner.mul(0.42)))
        const mapped = (agxToneMapping(colour, this.exposure) as unknown as Node<'vec3'>).toVar()
        // AgX is flat on purpose. This is the print: more contrast and colour, with black kept black.
        const grey = luminance(mapped).toVar()
        mapped.assign(max(mix(vec3(grey), mapped, 1.22), vec3(0)))
        mapped.assign(pow(mapped, vec3(1.16)).mul(1.1))
        const noise = fract(sin(dot(screenCoordinate.xy.add(fract(this.time).mul(61)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5)
        const shown = sRGBTransferOETF(mapped.clamp(0, 1)) as unknown as Node<'vec3'>
        return vec4(shown.add(noise.mul(0.012)), 1)
      })() as unknown as Node<'vec4'>
    }
    this.screen = quad(develop(true))
    this.plain = quad(develop(false))
  }

  /** Lets go of the last brightness, after a cut. */
  reset(): void {
    this.settled = false
  }

  update(camera: PerspectiveCamera, time: number, dt: number, level: number): void {
    const depth = level - camera.position.y
    const t = Math.min(1, Math.max(0, depth / 0.4))
    // Partly makes up for the light lost on the way down, as a camera on automatic would.
    const goal = 1.02 + t * (0.5 + 0.055 * Math.min(25, Math.max(0, depth)))
    const rate = this.settled ? 1 - Math.exp(-dt * 2.2) : 1
    this.exposure.value += (goal - this.exposure.value) * rate
    this.settled = true
    this.time.value = time % 1000
    this.level.value = level
    this.drowned.value = depth > -0.15 ? 1 : 0
    const p = camera.projectionMatrix.elements
    this.tan.value.set(1 / p[0]!, 1 / p[5]!)
    this.unproject.value.set(p[10]!, p[14]!)
    ;(this.camera.matrix as unknown as { value: unknown }).value = camera.matrixWorld
    ;(this.camera.position as unknown as { value: unknown }).value = camera.position
  }

  render(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera): void {
    renderer.getDrawingBufferSize(this.size)
    const { x, y } = this.size
    if (this.target.width !== x || this.target.height !== y) {
      this.target.setSize(x, y)
      this.shafts.setSize(Math.ceil(x / 2), Math.ceil(y / 2))
      this.texel.value.set(2 / x, 2 / y)
    }
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    if (this.fancy && this.drowned.value) {
      renderer.setRenderTarget(this.shafts)
      this.shaftQuad.render(renderer)
    }
    renderer.setRenderTarget(null)
    ;(this.fancy ? this.screen : this.plain).render(renderer)
  }

  /** The target the scene is drawn into, needed to prepare its shaders ahead of time. */
  get gathering(): RenderTarget {
    return this.target
  }
}

function quad(colour: Node<'vec4'>): QuadMesh {
  const material = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, fog: false, blending: NoBlending })
  material.outputNode = colour
  return new QuadMesh(material)
}
