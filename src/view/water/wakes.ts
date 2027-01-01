import { HalfFloatType, LinearFilter, RenderTarget, Vector2, Vector4, type Node, type QuadMesh, type WebGPURenderer } from 'three/webgpu'
import { abs, dot, exp, float, Fn, If, length, Loop, max, screenUV, smoothstep, step, texture, uniform, uniformArray, vec2, vec4 } from 'three/tsl'
import { pass } from './ripples'

/** Metres of water around the player in which rings spread, and the size of its map. */
const AREA = 30
const PIXELS = 512
const TEXEL = AREA / PIXELS
const STEP = 1 / 60
/** Metres per second. Ripples a hand wide really travel this slowly, so a swimmer outruns them and leaves a V. */
const SPEED = 0.75
const MOST = 32
const FOAMS = 18

interface Touch {
  x: number
  z: number
  radius: number
  push: number
  foam: number
}

/** Rings and churned foam wherever something meets the surface. */
export class Wakes {
  private targets: [RenderTarget, RenderTarget]
  private readonly source
  private readonly map
  private readonly corner = uniform(new Vector2())
  private readonly before = uniform(new Vector2())
  private readonly touches = Array.from({ length: MOST }, () => new Vector4())
  private readonly foams = Array.from({ length: FOAMS }, () => new Vector4())
  private readonly count = uniform(0, 'int')
  private readonly foamCount = uniform(0, 'int')
  private readonly quad: QuadMesh
  private readonly foamList
  private readonly pending: Touch[] = []
  private waiting: Touch[] = []
  private stepped = false
  private owed = 0
  enabled = true

  constructor() {
    const make = () => {
      const t = new RenderTarget(PIXELS, PIXELS, { type: HalfFloatType, depthBuffer: false })
      t.texture.minFilter = t.texture.magFilter = LinearFilter
      return t
    }
    this.targets = [make(), make()]
    this.source = texture(this.targets[0].texture)
    this.map = texture(this.targets[1].texture)
    const list = uniformArray(this.touches, 'vec4')
    this.foamList = uniformArray(this.foams, 'vec4')
    const body = Fn(() => {
      const at = this.corner.add(screenUV.mul(AREA)).toVar()
      const uv = at.sub(this.before).div(AREA).toVar()
      const t = 1 / PIXELS
      const load = (x: number, y: number) => this.source.sample(uv.add(vec2(x * t, y * t))).level(float(0)) as unknown as Node<'vec4'>
      const here = load(0, 0).toVar()
      const w = load(-1, 0).r.toVar()
      const e = load(1, 0).r.toVar()
      const n = load(0, -1).r.toVar()
      const s = load(0, 1).r.toVar()
      const bend = w.add(e).add(n).add(s).sub(here.r.mul(4))
      const rate = here.g.add(bend.mul((SPEED * SPEED * STEP) / (TEXEL * TEXEL))).mul(0.991).toVar()
      Loop({ start: 0, end: this.count, type: 'int' }, ({ i }) => {
        const touch = list.element(i) as unknown as Node<'vec4'>
        const d = length(at.sub(touch.xy)).div(touch.z).toVar()
        If(d.lessThan(2.5), () => {
          // Down in the middle and up around it, so no water is made or lost.
          rate.subAssign(touch.w.mul(exp(d.mul(d).negate())).mul(float(1).sub(d.mul(d))))
        })
      })
      const edge = abs(uv.sub(0.5)).toVar()
      const keep = smoothstep(0.498, 0.44, max(edge.x, edge.y))
      const height = here.r.add(rate.mul(STEP)).mul(0.9985)
      return vec4(height.mul(keep), rate.mul(keep), e.sub(w).div(2 * TEXEL), s.sub(n).div(2 * TEXEL))
    })() as unknown as Node<'vec4'>
    this.quad = pass(body)
  }

  /** Gives the surface `push` metres per second downwards, and `foam` of whiteness, once. */
  touch(x: number, z: number, radius: number, push: number, foam: number): void {
    if (Math.abs(push) > 0.002 || foam > 0.001) this.pending.push({ x, z, radius, push, foam })
  }

  /** Call once per frame after all touches. Where there are too many, the strongest and nearest count. */
  gather(eye: { x: number; z: number }, dt: number): void {
    const { pending, touches, foams } = this
    const reach = (t: Touch) => Math.max(0, 1 - Math.hypot(t.x - eye.x, t.z - eye.z) / (AREA / 2))
    const pushes = pending.filter((t) => Math.abs(t.push) > 0.002 && reach(t) > 0)
    if (pushes.length > MOST) pushes.sort((a, b) => Math.abs(b.push) * b.radius * reach(b) - Math.abs(a.push) * a.radius * reach(a))
    const n = Math.min(MOST, pushes.length)
    for (let i = 0; i < n; i++) touches[i]!.set(pushes[i]!.x, pushes[i]!.z, pushes[i]!.radius, pushes[i]!.push)
    const whites = pending.filter((t) => t.foam > 0.001)
    if (whites.length > FOAMS) whites.sort((a, b) => b.foam * (0.2 + reach(b)) - a.foam * (0.2 + reach(a)))
    const m = Math.min(FOAMS, whites.length)
    for (let i = 0; i < m; i++) foams[i]!.set(whites[i]!.x, whites[i]!.z, whites[i]!.radius * 1.15, dt > 0 ? whites[i]!.foam / dt : 0)
    this.count.value = n
    this.foamCount.value = m
    this.stepped = false
    // On fast displays some frames pass without a step of the rings, so what they missed waits.
    this.waiting = pushes
    pending.length = 0
  }

  render(renderer: WebGPURenderer, dt: number, x: number, z: number): void {
    if (!this.enabled) {
      this.count.value = this.foamCount.value = 0
      return
    }
    this.owed = Math.min(0.05, this.owed + dt)
    while (this.owed >= STEP - 1e-4) {
      this.owed -= STEP
      const snap = (v: number) => Math.round((v - AREA / 2) / TEXEL) * TEXEL
      this.before.value.copy(this.corner.value)
      this.corner.value.set(snap(x), snap(z))
      const [from, to] = this.targets
      this.source.value = from.texture
      renderer.setRenderTarget(to)
      this.quad.render(renderer)
      this.targets = [to, from]
      this.map.value = to.texture
      this.count.value = 0
      this.stepped = true
    }
    if (!this.stepped) for (const t of this.waiting) this.pending.push({ ...t, foam: 0 })
    renderer.setRenderTarget(null)
  }

  /** Foam beaten up by swimmers, per second. */
  churn(at: Node<'vec2'>, close: boolean): Node<'float'> {
    if (!close) return float(0)
    return Fn(() => {
      const sum = float(0).toVar()
      Loop({ start: 0, end: this.foamCount, type: 'int' }, ({ i }) => {
        const f = this.foamList.element(i) as unknown as Node<'vec4'>
        const d = length(at.sub(f.xy)).div(f.z)
        sum.addAssign(f.w.mul(exp(d.mul(d).negate())))
      })
      return sum
    })() as unknown as Node<'float'>
  }

  /** Slope of the rings around swimmers. */
  slope(xz: Node<'vec2'>): Node<'vec2'> {
    const uv = xz.sub(this.corner).div(AREA).toVar()
    const edge = abs(uv.sub(0.5)).toVar()
    const inside = step(max(edge.x, edge.y), 0.499)
    const slope = (this.map.sample(uv).level(float(0)) as unknown as Node<'vec4'>).ba.mul(inside).toVar()
    // Ripples this short break before they grow steep, and a steeper one would turn into a flat mirror of the sky.
    return slope.div(dot(slope, slope).mul(6).add(1).sqrt())
  }
}
