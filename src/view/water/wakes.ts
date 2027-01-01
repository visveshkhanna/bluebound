import { point, type Boat } from '../../sim/boat'
import { HalfFloatType, LinearFilter, RenderTarget, Vector2, Vector4, type Node, type QuadMesh, type WebGPURenderer } from 'three/webgpu'
import { abs, exp, float, Fn, If, length, Loop, max, screenUV, smoothstep, step, texture, uniform, uniformArray, vec2, vec4 } from 'three/tsl'
import type { Swimmer } from '../../sim/types'
import { pass } from './ripples'
import type { Spray } from './spray'

/** What is needed of anyone in the water. Every `Swimmer` fits. */
export type Bather = Pick<Swimmer, 'id' | 'position' | 'velocity' | 'yaw' | 'mode' | 'stroke' | 'phase' | 'effort' | 'prone' | 'passage'>

/** Metres of water around the player in which rings spread, and the size of its map. */
const AREA = 30
const PIXELS = 512
const TEXEL = AREA / PIXELS
const STEP = 1 / 60
/** Metres per second. */
const SPEED = 1.9
const MOST = 24

interface Track {
  x: number
  y: number
  z: number
  mode: Swimmer['mode']
  phase: number
  walked: number
  seen: number
}

interface Touch {
  x: number
  z: number
  radius: number
  /** Metres per second given to the surface, downwards. */
  push: number
  foam: number
}

/** Rings, churned foam and splashes wherever somebody meets the surface. */
export class Wakes {
  private targets: [RenderTarget, RenderTarget]
  private readonly source
  private readonly map
  private readonly corner = uniform(new Vector2())
  private readonly before = uniform(new Vector2())
  private readonly touches = Array.from({ length: MOST }, () => new Vector4())
  private readonly foams = Array.from({ length: MOST }, () => new Vector4())
  private readonly count = uniform(0, 'int')
  private readonly foamCount = uniform(0, 'int')
  private readonly quad: QuadMesh
  private readonly foamList
  private readonly tracks = new Map<string, Track>()
  private readonly pending: Touch[] = []
  private owed = 0
  private frame = 0
  enabled = true

  constructor(private readonly spray: Spray) {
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
      const rate = here.g.add(bend.mul((SPEED * SPEED * STEP) / (TEXEL * TEXEL))).mul(0.988).toVar()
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

  /** Call once per frame with everyone who might touch the water. */
  follow(people: Iterable<Readonly<Bather>>, dt: number, eye: { x: number; z: number }, waterAt: (x: number, z: number) => number, groundAt: (x: number, z: number) => number, boats: readonly Boat[] = []): void {
    this.frame++
    // On fast displays some frames pass without a step of the rings, so what they missed waits.
    if (this.count.value === 0) this.pending.length = 0
    if (dt > 0) {
      for (const b of boats) if (Math.hypot(b.x - eye.x, b.z - eye.z) < 35) this.wash(b, dt, waterAt)
      for (const s of people) if (!s.passage) this.trace(s, dt, eye, waterAt, groundAt)
    }
    for (const [id, track] of this.tracks) if (track.seen < this.frame - 5) this.tracks.delete(id)
    this.pending.sort((a, b) => (a.x - eye.x) ** 2 + (a.z - eye.z) ** 2 - (b.x - eye.x) ** 2 - (b.z - eye.z) ** 2)
    const n = Math.min(MOST, this.pending.length)
    for (let i = 0; i < n; i++) {
      const t = this.pending[i]!
      this.touches[i]!.set(t.x, t.z, t.radius, t.push)
      this.foams[i]!.set(t.x, t.z, t.radius * 1.15, t.foam)
    }
    this.count.value = this.foamCount.value = n
  }

  private readonly entries = new WeakSet<object>()

  private wash(b: Boat, dt: number, waterAt: (x: number, z: number) => number) {
    const hit = b.splash
    if (hit && !this.entries.has(hit)) {
      this.entries.add(hit)
      this.spray.burst(hit.x, hit.y, hit.z, Math.round(24 * hit.power), hit.power * 0.63)
      this.pending.push({ ...hit, radius: 0.48, push: 2.4, foam: 22 })
    }
    const speed = Math.abs(b.speed)
    if (speed < 0.15) return
    const wash = point(b, 0, 3.14)
    this.pending.push({ ...wash, radius: 0.46, push: dt * speed * 3, foam: speed * 0.92 })
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const spot = point(b, side * (0.86 + i * 0.22), -1.84 + i * 1.24)
        this.pending.push({ ...spot, radius: 0.38, push: dt * speed * (4 - i), foam: speed * (0.32 - i * 0.072) })
        if (i || speed < 2) continue
        const out = point(b, side * speed * 0.25, -speed * 0.4)
        this.spray.burst(spot.x, waterAt(spot.x, spot.z), spot.z, Math.round(dt * speed * 58),
          speed * 0.18 + Math.min(b.slap, 1), out.x - b.x, out.z - b.z)
      }
    }
  }

  private trace(s: Readonly<Bather>, dt: number, eye: { x: number; z: number }, waterAt: (x: number, z: number) => number, groundAt: (x: number, z: number) => number): void {
    const { x, y, z } = s.position
    let t = this.tracks.get(s.id)
    if (!t || Math.hypot(t.x - x, t.z - z) > 2) {
      t = { x, y, z, mode: s.mode, phase: s.phase, walked: 0, seen: 0 }
      this.tracks.set(s.id, t)
    }
    t.seen = this.frame
    const away = Math.hypot(x - eye.x, z - eye.z)
    const level = waterAt(x, z)
    const depth = level - groundAt(x, z)
    const speed = Math.hypot(s.velocity.x, s.velocity.z)
    const ahead = { x: -Math.sin(s.yaw), z: -Math.cos(s.yaw) }
    const right = { x: Math.cos(s.yaw), z: -Math.sin(s.yaw) }
    const spot = (f: number, r: number) => ({ x: x + ahead.x * f + right.x * r, z: z + ahead.z * f + right.z * r })
    const burst = (at: { x: number; z: number }, count: number, power: number, along = 0) => {
      if (away < 45) this.spray.burst(at.x, waterAt(at.x, at.z), at.z, count, power, s.velocity.x * 0.6 + ahead.x * along, s.velocity.z * 0.6 + ahead.z * along)
    }
    const passed = (mark: number) => (t.phase < mark && s.phase >= mark) || (t.phase > s.phase + 0.5 && (t.phase < mark || s.phase >= mark))

    const submerged = s.mode === 'underwater'
    if (s.mode === 'surface' || (s.prone > 0.3 && !submerged)) {
      const going = Math.min(1, speed / 1.5)
      const bow = spot(0.55, 0)
      this.pending.push({ ...bow, radius: 0.24, push: (0.1 + 1.5 * going) * dt * 9, foam: speed > 2 ? 0.35 : 0 })
      if (s.effort > 0.15) {
        if (s.stroke === 'freestyle') {
          // A hand enters on each half of the cycle; the feet flutter all the time.
          for (const [mark, side] of [[0.05, 1], [0.55, -1]] as const) {
            if (!passed(mark)) continue
            const hand = spot(0.85, 0.24 * side)
            this.pending.push({ ...hand, radius: 0.16, push: 0.9, foam: 13 * s.effort })
            burst(hand, 16, 1.1, 0.8)
          }
          const beat = Math.sin(s.phase * 2 * Math.PI * 3)
          const feet = spot(-0.95, 0.1 * Math.sign(beat))
          this.pending.push({ ...feet, radius: 0.13, push: beat * 4 * dt * s.effort, foam: 1.9 * s.effort })
          if (speed > 0.6 && Math.abs(beat) > 0.9) burst(feet, 2 + Math.round(2.5 * speed), 0.9 + 0.3 * speed)
        } else if (passed(0.6)) {
          this.pending.push({ ...spot(-0.8, 0), radius: 0.32, push: 0.7, foam: 10 * s.effort })
          burst(spot(-0.8, 0), 10, 0.7)
        }
      }
    } else if (!submerged && depth > 0.03) {
      // Legs: one push per step, and a steady trail while they drag through the water.
      t.walked += speed * dt
      const wet = Math.min(1, depth / 0.35)
      const swing = Math.sin((t.walked / 0.75) * Math.PI)
      for (const side of [-1, 1]) {
        const leg = spot(0.28 * swing * side, 0.11 * side)
        this.pending.push({ ...leg, radius: 0.13, push: (0.25 + 1.6 * Math.min(2, speed)) * wet * dt * 8, foam: Math.max(0, speed - 0.7) * 2.2 * wet })
      }
      if (speed > 0.5 && t.walked > 0.75) {
        t.walked %= 0.75
        burst(spot(0.25, swing * 0.12), Math.round(8 + 20 * Math.min(2, speed / 1.5)), 0.7 + 0.5 * speed, 0.5)
      }
    }
    const under = t.mode === 'underwater'
    if (under !== submerged) {
      const hard = Math.min(1, Math.abs(s.velocity.y) / 1.5 + speed / 4)
      this.pending.push({ x, z, radius: 0.42, push: submerged ? 1.2 : -1, foam: 9 })
      // Patches of different sizes, or the foam would be a neat round plate.
      for (let n = 0; n < 6; n++) {
        const turn = n * 2.4 + s.phase * 7
        const out = 0.16 + 0.075 * n
        const patch = { x: x + Math.cos(turn) * out, z: z + Math.sin(turn) * out }
        this.pending.push({ ...patch, radius: 0.1 + 0.05 * ((n * 5) % 4), push: 0, foam: (8 + 14 * hard) * (1 - n * 0.1) })
      }
      burst({ x, z }, Math.round(35 + 60 * hard), 1.3 + hard)
    } else if (submerged && level - y < 0.9) {
      // Just below, a body or a fin still lifts the surface.
      this.pending.push({ x, z, radius: 0.5, push: -0.9 * dt * speed * (0.9 - level + y), foam: 0 })
    }
    Object.assign(t, { x, y, z, mode: s.mode, phase: s.phase })
  }

  render(renderer: WebGPURenderer, dt: number, x: number, z: number): void {
    if (!this.enabled) {
      this.count.value = 0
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
    }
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
    return (this.map.sample(uv).level(float(0)) as unknown as Node<'vec4'>).ba.mul(inside).clamp(-0.9, 0.9)
  }
}
