import {
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  FloatType,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  Vector4,
  type Node,
} from 'three/webgpu'
import { clamp, cos, dot, exp, float, floor, fract, ivec2, mix, sin, texture, textureLoad, uniform, vec2, vec4 } from 'three/tsl'
import { CHOP, LEAN, PEAK, SET, SET_DEPTH, SWELLS, type Sea } from '../../sim/waves'

const TAU = 2 * Math.PI
const AXES = ['x', 'y', 'z', 'w'] as const

/** What the shaders need to know about the swell at one spot. */
export interface Swell {
  /** Arrival of each train in seconds, amplitude factor, steepness. */
  waves: Node<'vec4'>
  /** Change of arrival per metre: x and z for each train. */
  slopes: Node<'vec4'>
}

/** The same surface as `Sea` in sim/waves.ts, written for the GPU. */
export class SwellNodes {
  private readonly waves: DataTexture
  private readonly slopes: DataTexture
  private readonly breaks: DataTexture
  /** Phase of each swell now, wrapped on the CPU so long sessions keep their precision. */
  private readonly trains = uniform(new Vector4())
  private readonly chop = uniform(new Vector4())

  constructor(private readonly sea: Sea) {
    const { width, height, waves, slopes, breaking } = sea.field
    this.waves = new DataTexture(waves, width, height, RGBAFormat, FloatType)
    this.waves.minFilter = this.waves.magFilter = NearestFilter
    this.waves.needsUpdate = true
    const packed = Uint16Array.from(slopes, (v) => DataUtils.toHalfFloat(v))
    this.slopes = new DataTexture(packed, width, height, RGBAFormat, HalfFloatType)
    this.slopes.minFilter = this.slopes.magFilter = LinearFilter
    this.slopes.wrapS = this.slopes.wrapT = ClampToEdgeWrapping
    this.slopes.needsUpdate = true
    this.breaks = new DataTexture(Uint8Array.from(breaking, (v) => v * 255), width, height, RedFormat)
    this.breaks.minFilter = this.breaks.magFilter = LinearFilter
    this.breaks.unpackAlignment = 1
    this.breaks.needsUpdate = true
  }

  setTime(time: number): void {
    const [a, b] = SWELLS
    const wrap = (s: (typeof SWELLS)[number]) => ((TAU / s.period) * time + s.phase) % (TAU * SET)
    this.trains.value.set(wrap(a), wrap(b), 0, 0)
    const p = CHOP.map((w) => (w.phase - w.omega * time) % TAU)
    this.chop.value.set(p[0]!, p[1]!, p[2]!, p[3]!)
  }

  private grid(xz: Node<'vec2'>): Node<'vec2'> {
    const { x, z, cell } = this.sea.field
    return xz.sub(vec2(x, z)).div(cell)
  }

  /** Change of arrival per metre: x and z for each train. */
  private gentle(xz: Node<'vec2'>): Node<'vec4'> {
    return texture(this.slopes, this.soft(xz)).level(float(0))
  }

  private soft(xz: Node<'vec2'>): Node<'vec2'> {
    const { width, height } = this.sea.field
    return this.grid(xz).add(0.5).div(vec2(width, height))
  }

  /** Arrivals, amplitude and steepness. Interpolated by hand: filtering would cost precision. */
  sample(xz: Node<'vec2'>): Node<'vec4'> {
    const { width, height, cell } = this.sea.field
    const p = this.grid(xz).toVar()
    const q = clamp(p, vec2(0), vec2(width - 1.001, height - 1.001)).toVar()
    const i = floor(q).toVar()
    const f = fract(q).toVar()
    const load = (dx: number, dz: number) => textureLoad(this.waves, ivec2(i.add(vec2(dx, dz))))
    const inside = mix(mix(load(0, 0), load(1, 0), f.x), mix(load(0, 1), load(1, 1), f.x), f.y)
    const past = p.sub(q).mul(cell).toVar()
    const g = this.gentle(xz).toVar()
    return inside.add(vec4(dot(past, g.xy), dot(past, g.zw), 0, 0))
  }

  private angle(n: 0 | 1, s: Node<'vec4'>): Node<'float'> {
    return this.trains[AXES[n]].sub(s[AXES[n]].mul(TAU / SWELLS[n].period))
  }

  /** Height of one train over its amplitude, with sets but without the local amplitude factor. */
  private train(n: 0 | 1, s: Node<'vec4'>): Node<'float'> {
    const angle = this.angle(n, s).toVar()
    const steep = s.w
    const peak = steep.mul(PEAK[1]).add(PEAK[0]).toVar()
    const shape = cos(angle.add(peak.mul(sin(angle))).add(steep.mul(LEAN).mul(cos(angle))))
    const centred = shape.add(peak.mul(0.5).mul(float(1).sub(steep.mul(0.3))))
    return centred.mul(float(1).sub(float(1).sub(cos(angle.div(SET))).mul(SET_DEPTH)))
  }

  private chopScale(ground: Node<'float'>): Node<'float'> {
    const t = clamp(ground.negate().div(3), 0, 1).toVar()
    return t.mul(float(2).sub(t))
  }

  /** Same as Sea.height. */
  height(xz: Node<'vec2'>, ground: Node<'float'>, sample?: Node<'vec4'>): Node<'float'> {
    const s = sample ?? this.sample(xz).toVar()
    let y = this.train(0, s).mul(SWELLS[0].amplitude).add(this.train(1, s).mul(SWELLS[1].amplitude)).mul(s.z)
    let chop: Node<'float'> = float(0)
    CHOP.forEach((w, i) => {
      chop = chop.add(sin(dot(xz, vec2(w.dx * w.k, w.dz * w.k)).add(this.chop[AXES[i]!])).mul(w.amplitude))
    })
    y = y.add(chop.mul(this.chopScale(ground)))
    return y
  }

  /** Slope of the surface along x and z. Waves too short for the distance are left out. */
  slope(xz: Node<'vec2'>, ground: Node<'float'>, distance: Node<'float'>, s: Node<'vec4'>): Node<'vec2'> {
    const g = this.gentle(xz).toVar()
    const along = [g.xy, g.zw] as const
    let total: Node<'vec2'> = vec2(0)
    for (const n of [0, 1] as const) {
      const angle = this.angle(n, s).toVar()
      const peak = s.w.mul(PEAK[1]).add(PEAK[0]).toVar()
      const inner = angle.add(peak.mul(sin(angle))).add(s.w.mul(LEAN).mul(cos(angle)))
      const rate = float(1).add(peak.mul(cos(angle))).sub(s.w.mul(LEAN).mul(sin(angle)))
      const set = float(1).sub(float(1).sub(cos(angle.div(SET))).mul(SET_DEPTH))
      const steep = sin(inner).mul(rate).mul(set).mul((SWELLS[n].amplitude * TAU) / SWELLS[n].period).mul(s.z)
      total = total.add(along[n].mul(steep))
    }
    let chop: Node<'vec2'> = vec2(0)
    CHOP.forEach((w, i) => {
      const steep = cos(dot(xz, vec2(w.dx * w.k, w.dz * w.k)).add(this.chop[AXES[i]!])).mul(exp(distance.mul(-w.k / 260)))
      chop = chop.add(vec2(w.dx, w.dz).mul(steep.mul(w.amplitude * w.k)))
    })
    return total.add(chop.mul(this.chopScale(ground)))
  }

  /** Where foam forms now: `crest` is the steep front of each wave, `made` only where it is breaking. */
  breaking(xz: Node<'vec2'>, s: Node<'vec4'>): { made: Node<'float'>; crest: Node<'float'> } {
    const front = (n: 0 | 1) => {
      const angle = this.angle(n, s).toVar()
      const set = float(1).sub(float(1).sub(cos(angle.div(SET))).mul(SET_DEPTH * 1.6))
      // The crest of a leaning wave passes a little before the middle of the cycle.
      return cos(angle.add(0.75)).sub(0.45).max(0).mul(1.8).mul(set)
    }
    const crest = front(0).add(front(1).mul(0.35)).toVar()
    return { made: crest.mul(texture(this.breaks, this.soft(xz)).level(float(0)).r), crest }
  }

  /** Metres that water at the surface has been carried from its rest position by the swell. */
  sway(xz: Node<'vec2'>, s: Node<'vec4'>, ground: Node<'float'>): Node<'vec2'> {
    const g = this.gentle(xz).toVar()
    const depth = ground.negate().max(0.5)
    const w = TAU / SWELLS[0].period
    const slow = dot(g.xy, g.xy).sqrt().max(1e-4)
    const kh = slow.mul(w).mul(depth).min(3)
    const reach = s.z.mul(SWELLS[0].amplitude).div(kh.mul(float(1).add(kh.mul(kh).mul(0.16)))).min(1.1)
    return g.xy.div(slow).mul(sin(this.angle(0, s)).mul(reach))
  }
}
