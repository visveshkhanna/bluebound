import { HalfFloatType, LinearFilter, MeshBasicNodeMaterial, NoBlending, QuadMesh, RenderTarget, Vector2, type Node, type Texture, type WebGPURenderer } from 'three/webgpu'
import { float, luminance, screenUV, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl'

/** Pixels to either side that are blurred at each size of the picture, and how much of the light each size spreads. */
const LEVELS = [
  { reach: 10, share: 1.14 },
  { reach: 14, share: 0.6 },
  { reach: 18, share: 0.62 },
  { reach: 22, share: 0.64 },
] as const

interface Level {
  across: RenderTarget
  down: RenderTarget
  passes: [QuadMesh, QuadMesh]
  size: { value: Vector2 }
}

/** Light that spreads in the lens from whatever is brighter than `threshold`. Works from a quarter of the picture's size down, each step from the one before. */
export class Glare {
  private readonly bright = target()
  private readonly pick: QuadMesh
  private readonly levels: Level[]
  /** One pixel of the full picture. */
  private readonly texel = uniform(new Vector2())
  readonly light: Node<'vec3'>

  constructor(source: Texture, strength: number, threshold: number) {
    const over = (x: number, y: number) => {
      const c = (texture(source, screenUV.add(vec2(x, y).mul(this.texel))) as unknown as Node<'vec4'>).rgb.clamp(0, 6e4).toVar()
      return c.mul(smoothstep(threshold, threshold + 0.01, luminance(c)))
    }
    // Each reads four pixels at once, so none of the sixteen is missed and a glint never flickers.
    this.pick = quad(vec4(over(-1, -1).add(over(1, -1)).add(over(-1, 1)).add(over(1, 1)).div(4), 1))
    let from: RenderTarget = this.bright
    this.levels = LEVELS.map(({ reach }) => {
      const size = uniform(new Vector2(1, 1)), across = target(), down = target()
      const passes: [QuadMesh, QuadMesh] = [blur(from.texture, size, 1, 0, reach), blur(across.texture, size, 0, 1, reach)]
      from = down
      return { across, down, passes, size }
    })
    this.light = this.levels.reduce<Node<'vec3'>>((sum, { down }, i) => sum.add((texture(down.texture, screenUV) as unknown as Node<'vec4'>).rgb.mul(LEVELS[i]!.share)), vec3(0)).mul(strength)
  }

  setSize(width: number, height: number): void {
    this.texel.value.set(1 / width, 1 / height)
    let w = Math.max(1, Math.floor(width / 4)), h = Math.max(1, Math.floor(height / 4))
    this.bright.setSize(w, h)
    for (const { across, down, size } of this.levels) {
      across.setSize(w, h)
      down.setSize(w, h)
      size.value.set(1 / w, 1 / h)
      w = Math.max(1, w >> 1)
      h = Math.max(1, h >> 1)
    }
  }

  render(renderer: WebGPURenderer): void {
    renderer.setRenderTarget(this.bright)
    this.pick.render(renderer)
    for (const { across, down, passes } of this.levels) {
      renderer.setRenderTarget(across)
      passes[0].render(renderer)
      renderer.setRenderTarget(down)
      passes[1].render(renderer)
    }
  }
}

function target(): RenderTarget {
  const t = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  t.texture.minFilter = t.texture.magFilter = LinearFilter
  return t
}

function quad(colour: Node<'vec4'>): QuadMesh {
  const material = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, fog: false, blending: NoBlending })
  material.outputNode = colour
  return new QuadMesh(material)
}

/** A bell curve along one direction, two pixels to a sample. */
function blur(source: Texture, size: { value: Vector2 }, x: number, y: number, reach: number): QuadMesh {
  const spread = reach / 3
  const weight = (i: number) => Math.exp((-0.5 * i * i) / (spread * spread))
  const read = (at: number) => (texture(source, screenUV.add(vec2(x * at, y * at).mul(size as unknown as Node<'vec2'>))) as unknown as Node<'vec4'>).rgb
  let sum: Node<'vec3'> = read(0)
  let total = 1
  for (let i = 1; i < reach; i += 2) {
    const a = weight(i), b = i + 1 < reach ? weight(i + 1) : 0, at = i + b / (a + b)
    sum = sum.add(read(at).add(read(-at)).mul(a + b))
    total += 2 * (a + b)
  }
  return quad(vec4(sum.div(float(total)), 1))
}
