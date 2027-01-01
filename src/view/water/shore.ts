import {
  HalfFloatType,
  LinearFilter,
  Vector2,
  RenderTarget,
  type Node,
  type TextureNode,
  type QuadMesh,
  type WebGPURenderer,
} from 'three/webgpu'
import { abs, exp, float, Fn, max, min, mix, screenUV, smoothstep, step, texture, uniform, vec2, vec4 } from 'three/tsl'
import type { Ground } from '../ground'
import { pass } from './ripples'
import type { SwellNodes } from './swell'
import type { Wakes } from './wakes'

/** Metres covered by the detailed map that follows the eye. Another holds the whole place. */
const NEAR = 120
/** Metres per second that foam drifts. */
const WIND = new Vector2(-0.09, 0.03)

function target(size: number): RenderTarget {
  const t = new RenderTarget(size, size, { type: HalfFloatType, depthBuffer: false })
  t.texture.minFilter = t.texture.magFilter = LinearFilter
  return t
}

/** One square of sea seen from above, remembering where foam was made and what got wet. */
class Patch {
  readonly corner = uniform(new Vector2())
  private readonly before = uniform(new Vector2())
  private targets: [RenderTarget, RenderTarget]
  private readonly source: TextureNode
  readonly map: TextureNode
  private quad: QuadMesh | undefined

  constructor(readonly size: number, private pixels: number) {
    this.targets = [target(pixels), target(pixels)]
    this.source = texture(this.targets[0].texture)
    this.map = texture(this.targets[1].texture)
  }

  setPixels(pixels: number): void {
    if (pixels === this.pixels) return
    this.pixels = pixels
    for (const t of this.targets) t.setSize(pixels, pixels)
  }

  build(body: (at: Node<'vec2'>, past: (at: Node<'vec2'>) => { old: Node<'vec4'>; known: Node<'float'> }) => Node<'vec4'>): void {
    const at = this.corner.add(screenUV.mul(this.size))
    const past = (where: Node<'vec2'>) => {
      const uv = where.sub(this.before).div(this.size).toVar()
      const edge = abs(uv.sub(0.5)).toVar()
      return {
        old: this.source.sample(uv).level(float(0)) as unknown as Node<'vec4'>,
        known: step(max(edge.x, edge.y), 0.498),
      }
    }
    this.quad = pass(body(at, past))
  }

  centre(x: number, z: number): void {
    const texel = this.size / this.pixels
    const snap = (v: number) => Math.round((v - this.size / 2) / texel) * texel
    this.before.value.copy(this.corner.value)
    this.corner.value.set(snap(x), snap(z))
  }

  render(renderer: WebGPURenderer): void {
    const [from, to] = this.targets
    this.source.value = from.texture
    renderer.setRenderTarget(to)
    this.quad!.render(renderer)
    this.targets = [to, from]
    this.map.value = to.texture
  }

  uv(at: Node<'vec2'>): Node<'vec2'> {
    return at.sub(this.corner).div(this.size)
  }

  /** 1 inside, easing to 0 at the rim. */
  inside(at: Node<'vec2'>): Node<'float'> {
    const d = abs(this.uv(at).sub(0.5)).toVar()
    return smoothstep(0.5, 0.46, max(d.x, d.y))
  }
}

/**
 * Foam and wet sand. R: fresh white water. G: how recently a wave was here. B: the thin lace it
 * leaves behind, which lasts longer.
 */
export class Shore {
  private readonly near = new Patch(NEAR, 1024)
  private readonly whole: Patch
  private readonly dt = uniform(0)
  /** How far the wind has carried floating foam. */
  readonly drift = uniform(new Vector2())
  private turn = 0
  private owed = 0

  constructor(private readonly area: { x: number; z: number; size: number }) {
    this.whole = new Patch(area.size, 1024)
  }

  connect(ground: Ground, swell: SwellNodes, wakes: Wakes): void {
    for (const patch of [this.whole, this.near]) {
      patch.build((at, past) =>
        Fn(() => {
          const bed = ground.height(at).toVar()
          const s = swell.sample(at).toVar()
          const level = swell.height(at, bed, s).toVar()
          const depth = level.sub(bed).toVar()
          // Foam drifts with the wind and with the water under it.
          const from = at.sub(vec2(WIND.x, WIND.y).mul(this.dt)).toVar()
          const { old, known } = past(from)
          const wide = this.whole.map.sample(this.whole.uv(at)).level(float(0)) as unknown as Node<'vec4'>
          const was = (patch === this.near ? mix(wide, old, known) : old.mul(known)).toVar()
          const { made, crest } = swell.breaking(at, s)
          const wake = wakes.churn(at, patch === this.near)
          // Spilling on the reef, a bubbly front on the small waves inside, and the lip of each wave on the sand.
          const lip = smoothstep(0.06, 0.015, depth).mul(smoothstep(-0.03, 0.01, depth)).mul(0.34)
          const inner = crest.mul(smoothstep(0.5, 0.95, s.w)).mul(smoothstep(0.95, 0.5, depth)).mul(smoothstep(0.02, 0.15, depth)).mul(1.1)
          const source = made.mul(4.4).add(inner).add(lip).add(wake).mul(smoothstep(-0.04, 0, depth)).toVar()
          const fresh = was.r.mul(exp(this.dt.mul(-0.62))).add(source.mul(this.dt).mul(2.2))
          const lace = max(was.b.mul(exp(this.dt.mul(-0.16))), min(was.r.mul(0.8), 0.75))
          const dry = step(depth, -0.01)
          const wet = mix(float(1), was.g.sub(this.dt.div(26)), dry)
          // Foam left on the sand soaks in quickly.
          const soak = mix(float(1), exp(this.dt.mul(-1.6)), dry)
          return vec4(min(fresh.mul(soak), 1.2), max(wet, 0), lace.mul(soak), 1)
        })() as unknown as Node<'vec4'>,
      )
    }
    this.whole.centre(this.area.x, this.area.z)
    this.whole.centre(this.area.x, this.area.z)
  }

  setPixels(pixels: number): void {
    this.near.setPixels(pixels)
    this.whole.setPixels(pixels)
  }

  render(renderer: WebGPURenderer, dt: number, x: number, z: number): void {
    // The wide map changes slowly, so it takes every fourth turn.
    this.owed += dt
    this.drift.value.addScaledVector(WIND, dt)
    if (this.turn++ % 4 === 0) {
      this.dt.value = Math.min(0.2, this.owed)
      this.owed = 0
      this.whole.render(renderer)
    }
    this.dt.value = Math.min(0.1, dt)
    this.near.centre(x, z)
    this.near.render(renderer)
    renderer.setRenderTarget(null)
  }

  at(xz: Node<'vec2'>): Node<'vec4'> {
    const wide = this.whole.map.sample(this.whole.uv(xz)).level(float(0)) as unknown as Node<'vec4'>
    const close = this.near.map.sample(this.near.uv(xz)).level(float(0)) as unknown as Node<'vec4'>
    return mix(wide.mul(this.whole.inside(xz)), close, this.near.inside(xz))
  }

  wet(xz: Node<'vec2'>): Node<'float'> {
    return this.at(xz).g
  }
}
