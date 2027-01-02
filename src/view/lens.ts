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
  Vector3,
  type Node,
  type PerspectiveCamera,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  abs,
  select,
  normalize,
  If,
  cross,
  cos,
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
import { Glare } from './glare'
import type { Medium } from './medium'
import type { Ripples } from './water/ripples'

const SHAFT_STEPS = 12
const SHADE_TAPS = 8
/** Metres over which things darken the corners between them. */
const SHADE_REACH = 0.8

/** The camera: it gathers the picture, adds sun shafts and glare, and develops it for the screen. */
export class Lens {
  private readonly target: RenderTarget
  /** Half size. R: sun shafts, G: open to the sky (1) or tucked in a corner (0), B: distance, A: torch scatter. */
  private readonly half = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  private readonly halfQuad: QuadMesh
  private readonly screen: QuadMesh
  private readonly plain: QuadMesh
  private readonly glare: Glare
  private readonly exposure = uniform(1)
  private readonly tan = uniform(new Vector2())
  /** Turns a depth sample back into metres. */
  private readonly unproject = uniform(new Vector2())
  private readonly time = uniform(0)
  /** Water height at the eye. */
  private readonly level = uniform(0)
  private readonly drowned = uniform(0)
  private readonly texel = uniform(new Vector2())
  /** One pixel of the half size picture. */
  private readonly grain = uniform(new Vector2())
  private readonly size = new Vector2()
  private readonly camera: { matrix: Node<'mat4'>; position: Node<'vec3'> }
  private settled = false
  readonly torch = uniform(0)
  readonly source = uniform(new Vector3())
  readonly aim = uniform(new Vector3())
  fancy = true
  /** How much more light the lens takes in, in a dark place. */
  gain = 1

  constructor(medium: Medium, ripples: Ripples, samples: number) {
    this.target = new RenderTarget(1, 1, { type: HalfFloatType, samples })
    this.target.depthTexture = new DepthTexture(1, 1, FloatType)
    this.glare = new Glare(this.target.texture, 0.16, 1.5)
    this.half.texture.minFilter = this.half.texture.magFilter = LinearFilter
    this.camera = { matrix: uniform('mat4') as unknown as Node<'mat4'>, position: uniform('vec3') as unknown as Node<'vec3'> }

    const ray = (uv: Node<'vec2'>) => {
      const across = uv.sub(0.5).mul(vec2(2, -2)).mul(this.tan)
      return this.camera.matrix.mul(vec4(across, -1, 0)).xyz
    }
    const metres = (uv: Node<'vec2'>) => {
      const depth = (texture(this.target.depthTexture!, uv).level(float(0)) as unknown as Node<'vec4'>).r
      return abs(this.unproject.y.div(depth.add(this.unproject.x))).min(9000)
    }
    /** Where the picture's surface lies, from the eye. */
    const place = (uv: Node<'vec2'>) => {
      // A half size pixel lies on the corner of four depths. Left to rounding, which one it reads changes in stripes.
      const one = this.texel.mul(0.5)
      const at = uv.div(one).add(0.25).floor().add(0.5).mul(one).toVar()
      return ray(at).mul(metres(at))
    }
    /** How much of the sky the surroundings leave open. */
    const openness = (jitter: Node<'float'>, far: Node<'float'>) =>
      Fn(() => {
        const open = float(1).toVar()
        If(far.lessThan(900), () => {
          const here = place(screenUV).toVar()
          const step1 = this.texel.toVar()
          const nearer = (a: Node<'vec3'>, b: Node<'vec3'>) => select(dot(a, a).lessThan(dot(b, b)), a, b)
          const along = (d: Node<'vec2'>) => nearer(place(screenUV.add(d)).sub(here).toVar(), here.sub(place(screenUV.sub(d))).toVar())
          const normal = normalize(cross(along(vec2(0, step1.y)), along(vec2(step1.x, 0)))).toVar()
          // Far off it widens, so that a tree line still has some depth to it.
          const reach = max(float(SHADE_REACH), far.mul(0.014)).toVar()
          const spread = reach.div(far.mul(2)).div(this.tan).min(0.16).toVar()
          const sum = float(0).toVar()
          Loop(SHADE_TAPS, ({ i }) => {
            const t = float(i).add(jitter).div(SHADE_TAPS).toVar()
            const turn = float(i).mul(2.4).add(jitter.mul(6.283)).toVar()
            const to = place(screenUV.add(vec2(cos(turn), sin(turn)).mul(t).mul(spread))).sub(here).toVar()
            const gap = length(to).toVar()
            sum.addAssign(dot(normal, to).div(max(gap, 1e-4)).sub(0.12).max(0).mul(smoothstep(reach.mul(1.3), reach.mul(0.3), gap)))
          })
          open.assign(float(1).sub(sum.mul(2.1 / SHADE_TAPS)).clamp(0, 1))
        })
        return open
      })() as unknown as Node<'float'>
    const { below, direction: lamp, direct, exposure } = medium.sky.light
    const halves = Fn(() => {
      const way = ray(screenUV).toVar()
      const stretch = length(way).toVar()
      const direction = way.div(stretch).toVar()
      const far = metres(screenUV).toVar()
      const distance = min(far.mul(stretch), 18).toVar()
      // Each block of 4 by 4 pixels samples 16 different depths; the lens averages them again.
      const cell = screenCoordinate.xy.floor().mod(4).toVar()
      const half = cell.mod(2).toVar()
      const quarter = cell.div(2).floor().toVar()
      const order = (v: Node<'vec2'>) => v.x.mul(2).add(v.y.mul(3)).sub(v.x.mul(v.y).mul(4))
      const jitter = order(half).mul(4).add(order(quarter)).add(0.5).div(16).toVar()
      const beam = float(0).toVar()
      const scatter = float(0).toVar()
      If(this.drowned.greaterThan(0).and(medium.sky.light.cloud.lessThan(1).or(this.torch.greaterThan(0))), () => {
        Loop(SHAFT_STEPS, ({ i }) => {
          const t = float(i).add(jitter).div(SHAFT_STEPS).pow(1.4).mul(distance).toVar()
          const p = this.camera.position.add(direction.mul(t)).toVar()
          const down = this.level.sub(p.y).max(0).toVar()
          If(this.torch.greaterThan(0), () => {
            const delta = p.sub(this.source).toVar()
            const range = length(delta).max(0.01).toVar()
            const cone = smoothstep(0.946, 0.99, dot(delta, this.aim).div(range))
            const light = cone.mul(smoothstep(0, 0.5, range)).div(range.mul(range).add(1))
            const step = distance.mul(1.4 / SHAFT_STEPS).mul(t.div(distance.max(0.001)).pow(0.4 / 1.4))
            scatter.addAssign(light.mul(exp(t.mul(-0.21))).mul(step).mul(smoothstep(0, 0.08, down)))
          })
          const entry = p.xz.sub(below.xz.mul(down.div(below.y.negate())))
          const ray = ripples.light(entry, down, float(2.2)).sub(1)
          const open = medium.openAbove?.(entry).toVar()
          const light = open ? ray.mul(open).add(open.sub(medium.canopy.oneMinus()).mul(0.35)) : ray
          beam.addAssign(light.mul(exp(t.mul(-0.1).sub(down.mul(0.06)))).mul(smoothstep(0, 1, t)))
        })
        const towards = max(dot(direction, lamp), 0)
        const phase = pow(towards, 5).mul(1.6).add(0.3)
        beam.mulAssign(phase.mul(distance.div(18).mul(0.7).add(0.3)).div(SHAFT_STEPS))
      })
      return vec4(beam, openness(jitter, far), far, scatter)
    })() as unknown as Node<'vec4'>
    this.halfQuad = quad(halves)

    const develop = (fancy: boolean) => {
      const source = texture(this.target.texture)
      return Fn(() => {
        const uv = screenUV.toVar()
        // Where the water line crosses the glass it clings, bends the view and darkens it.
        const way = ray(uv)
        const h = medium.lensHeight(way.div(length(way)), this.camera.position).toVar()
        const band = exp(h.mul(h).div(-0.0000065)).toVar()
        const shifted = uv.add(vec2(0, band.mul(0.007))).clamp(0.001, 0.999).toVar()
        const colour = (source.sample(shifted) as unknown as Node<'vec4'>).rgb.toVar()
        const water = smoothstep(0.0005, -0.0005, h).toVar()
        if (fancy) {
          const far = metres(shifted).toVar()
          const beam = float(0).toVar()
          const scatter = float(0).toVar()
          const open = vec2(1e-3).toVar()
          // From the corner between four pixels, the four taps weigh each jittered block of 4 by 4 evenly.
          const corner = shifted.div(this.grain).add(0.5).floor().mul(this.grain).toVar()
          for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
            const near = (texture(this.half.texture, corner.add(vec2(x, y).mul(this.grain))) as unknown as Node<'vec4'>).toVar()
            beam.addAssign(near.r.mul(0.25))
            scatter.addAssign(near.a.mul(0.25))
            // Only what is as far away counts, or dark rims would bleed past every outline.
            const weight = exp(abs(near.b.sub(far)).div(far).mul(-14))
            open.addAssign(vec2(near.g.mul(weight), weight))
          }
          beam.mulAssign(this.drowned.mul(water).mul(medium.eyeOpen))
          // Corners lose skylight, not sunlight, and the water between hides them.
          const bright = smoothstep(0.25, 1.1, luminance(colour)).mul(0.55)
          const clear = mix(float(1), exp(far.mul(-0.14)), water)
          colour.mulAssign(mix(float(1), open.x.div(open.y), clear.mul(float(1).sub(bright))))
          colour.addAssign(vec3(...medium.water.beam).mul(direct).mul(beam.div(4.1)))
          colour.addAssign(vec3(0.008, 0.023, 0.027).mul(scatter).mul(water))
          colour.assign(max(colour, vec3(0)))
          colour.addAssign(this.glare.light)
        }
        const edge = exp(pow(h.add(0.0011).div(0.0011), 2).negate())
        colour.mulAssign(float(1).sub(band.mul(0.22)).sub(edge.mul(0.12)))

        const centre = uv.sub(0.5).toVar()
        const corner = dot(centre, centre)
        colour.mulAssign(float(1).sub(corner.mul(0.42)))
        const mapped = (agxToneMapping(colour, this.exposure.mul(exposure)) as unknown as Node<'vec3'>).toVar()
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
    const goal = this.gain * (1.3 + t * (0.3 + 0.055 * Math.min(25, Math.max(0, depth))))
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
      this.half.setSize(Math.ceil(x / 2), Math.ceil(y / 2))
      this.glare.setSize(x, y)
      this.texel.value.set(2 / x, 2 / y)
      this.grain.value.set(1 / this.half.width, 1 / this.half.height)
    }
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    if (this.fancy) {
      renderer.setRenderTarget(this.half)
      this.halfQuad.render(renderer)
      this.glare.render(renderer)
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
