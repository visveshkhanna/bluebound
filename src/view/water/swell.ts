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
  Vector2,
  Vector3,
  Vector4,
  type Node,
} from 'three/webgpu'
import { clamp, cos, dot, exp, float, floor, fract, ivec2, mix, round, select, sin, smoothstep, texture, textureLoad, uniform, vec2, vec4 } from 'three/tsl'
import { LOBES, PEAK, SET, SET_DEPTH, type Sea, type Swell as Train, type SwellField } from '../../sim/waves'

const TAU = 2 * Math.PI
const AXES = ['x', 'y', 'z', 'w'] as const
const DUAL = ['x', 'y'] as const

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
  private readonly lobe = uniform(new Vector4())
  /** What kind of sea it is, which changes with the day. Radians per second, then metres, of each swell. */
  private readonly rate = uniform(new Vector2())
  private readonly tall = uniform(new Vector2())
  /** How far the front and the back of a breaking wave reach, and how low the water between lies. */
  private readonly shape = uniform(new Vector3())
  private readonly along = uniform(new Vector2())
  /** For each ripple, how its phase grows along x and z, its height in metres and its radians per metre. */
  private readonly ripples = Array.from({ length: 4 }, () => uniform(new Vector4()))

  constructor(private readonly sea: Sea) {
    const { width, height, far } = sea.field
    const rows = far ? height * 2 : height
    const { waves, slopes, breaking } = this.pack()
    this.waves = new DataTexture(waves, width, rows, RGBAFormat, FloatType)
    this.waves.minFilter = this.waves.magFilter = NearestFilter
    this.waves.needsUpdate = true
    this.slopes = new DataTexture(slopes, width, rows, RGBAFormat, HalfFloatType)
    this.slopes.minFilter = this.slopes.magFilter = LinearFilter
    this.slopes.wrapS = this.slopes.wrapT = ClampToEdgeWrapping
    this.slopes.needsUpdate = true
    this.breaks = new DataTexture(breaking, width, rows, RedFormat)
    this.breaks.minFilter = this.breaks.magFilter = LinearFilter
    this.breaks.unpackAlignment = 1
    this.breaks.needsUpdate = true
    this.describe()
  }

  /** The samples of the field, and under them those of the wider one. */
  private pack() {
    const { field } = this.sea
    const both = (pick: (f: SwellField) => Float32Array<ArrayBuffer>) => {
      const near = pick(field)
      if (!field.far) return near
      const all = new Float32Array(near.length * 2)
      all.set(near)
      all.set(pick(field.far), near.length)
      return all
    }
    return {
      waves: both((f) => f.waves),
      slopes: Uint16Array.from(both((f) => f.slopes), (v) => DataUtils.toHalfFloat(v)),
      breaking: Uint8Array.from(both((f) => f.breaking), (v) => v * 255),
    }
  }

  private describe(): void {
    const { swells: [a, b], ridge, along, chop } = this.sea.field
    this.rate.value.set(TAU / a.period, TAU / b.period)
    this.tall.value.set(a.amplitude, b.amplitude)
    this.shape.value.set(ridge.front, ridge.back, ridge.sag)
    this.along.value.set(along.x, along.z)
    chop.forEach((w, i) => this.ripples[i]!.value.set(w.dx * w.k, w.dz * w.k, w.amplitude, w.k))
  }

  /** Call after the field of the sea is replaced by another of the same place. */
  refresh(): void {
    const packed = this.pack()
    for (const key of ['waves', 'slopes', 'breaks'] as const) {
      this[key].image.data = packed[key === 'breaks' ? 'breaking' : key]
      this[key].needsUpdate = true
    }
    this.describe()
  }

  setTime(time: number): void {
    const [a, b] = this.sea.field.swells
    const wrap = (s: Train) => ((TAU / s.period) * time + s.phase) % (TAU * SET)
    this.trains.value.set(wrap(a), wrap(b), 0, 0)
    const p = this.sea.field.chop.map((w) => (w.phase - w.omega * time) % TAU)
    const l = LOBES.map((w) => (w.rate * time) % TAU)
    this.lobe.value.set(l[0]!, l[1]!, l[2]!, 0)
    this.chop.value.set(p[0]!, p[1]!, p[2]!, p[3]!)
  }

  /** Position in samples of the finest field that reaches here, the first row it has in the textures, and its spacing. */
  private grid(xz: Node<'vec2'>): { p: Node<'vec2'>; row: Node<'float'>; cell: Node<'float'> } {
    const { field } = this.sea
    const at = ({ x, z, cell }: SwellField) => xz.sub(vec2(x, z)).div(cell)
    const near = at(field).toVar()
    if (!field.far) return { p: near, row: float(0), cell: float(field.cell) }
    const end = vec2(field.width - 1.001, field.height - 1.001)
    const inside = near.x.greaterThanEqual(0).and(near.y.greaterThanEqual(0)).and(near.x.lessThanEqual(end.x)).and(near.y.lessThanEqual(end.y)).toVar()
    return {
      p: select(inside, near, at(field.far)).toVar(),
      row: select(inside, float(0), float(field.height)).toVar(),
      cell: select(inside, float(field.cell), float(field.far.cell)).toVar(),
    }
  }

  /** Change of arrival per metre: x and z for each train. */
  private gentle(xz: Node<'vec2'>): Node<'vec4'> {
    return texture(this.slopes, this.soft(xz)).level(float(0))
  }

  private soft(xz: Node<'vec2'>): Node<'vec2'> {
    const { width, height, far } = this.sea.field
    const { p, row } = this.grid(xz)
    // Held off the rims, where the two fields lie side by side in one texture.
    return clamp(p, vec2(0), vec2(width - 1, height - 1)).add(vec2(0.5, row.add(0.5))).div(vec2(width, far ? height * 2 : height))
  }

  /** Arrivals, amplitude and steepness. Interpolated by hand: filtering would cost precision. */
  sample(xz: Node<'vec2'>): Node<'vec4'> {
    const { width, height } = this.sea.field
    const { p: at, row, cell } = this.grid(xz)
    const p = at.toVar()
    const q = clamp(p, vec2(0), vec2(width - 1.001, height - 1.001)).toVar()
    const i = floor(q).toVar()
    const f = fract(q).toVar()
    const load = (dx: number, dz: number) => textureLoad(this.waves, ivec2(i.add(vec2(dx, row.add(dz)))))
    const inside = mix(mix(load(0, 0), load(1, 0), f.x), mix(load(0, 1), load(1, 1), f.x), f.y)
    const past = p.sub(q).mul(cell).toVar()
    const g = this.gentle(xz).toVar()
    return inside.add(vec4(dot(past, g.xy), dot(past, g.zw), 0, 0))
  }

  private angle(n: 0 | 1, s: Node<'vec4'>): Node<'float'> {
    return this.trains[AXES[n]].sub(s[AXES[n]].mul(this.rate[DUAL[n]]))
  }

  /** The same as setShare in sim/waves.ts. */
  private set(angle: Node<'float'>, xz: Node<'vec2'>): Node<'float'> {
    const set = this.sea.field.along
    const along = dot(xz, this.along).toVar()
    const phase = angle.div(SET).add(set.start).add(along).add(sin(along.mul(set.bend)).mul(set.wander))
    return float(1).sub(float(1).sub(cos(phase)).mul(SET_DEPTH))
  }

  /** The lone ridge of a wave near breaking: its height from 0 to 1, and its rate of change over the cycle. */
  private ridge(angle: Node<'float'>): { rise: Node<'float'>; rate: Node<'float'>; a: Node<'float'> } {
    const a = angle.sub(round(angle.div(TAU)).mul(TAU)).toVar()
    const reach = select(a.lessThan(0), this.shape.x, this.shape.y).toVar()
    const r = a.div(reach).toVar()
    const rise = exp(r.mul(r).negate()).toVar()
    return { rise, rate: r.mul(-2).mul(rise).div(reach), a }
  }

  /** Angle from the crest, in a cycle as short as that of trade-wind waves. */
  private pace(a: Node<'float'>): Node<'float'> {
    return a.mul(float(0.5).div(this.shape.x))
  }

  /** Height of one train over its amplitude, with sets but without the local amplitude factor. */
  private train(n: 0 | 1, s: Node<'vec4'>, xz: Node<'vec2'>): Node<'float'> {
    const angle = this.angle(n, s).toVar()
    const swell = cos(angle.add(sin(angle).mul(PEAK))).add(PEAK / 2)
    return mix(swell, this.ridge(angle).rise.mul(2).sub(this.shape.z), s.w).mul(this.set(angle, xz))
  }

  private chopScale(ground: Node<'float'>): Node<'float'> {
    const t = clamp(ground.negate().div(3), 0, 1).toVar()
    return t.mul(float(2).sub(t))
  }

  /** Same as Sea.height. */
  height(xz: Node<'vec2'>, ground: Node<'float'>, sample?: Node<'vec4'>): Node<'float'> {
    const s = sample ?? this.sample(xz).toVar()
    let y = this.train(0, s, xz).mul(this.tall.x).add(this.train(1, s, xz).mul(this.tall.y)).mul(s.z)
    let chop: Node<'float'> = float(0)
    this.ripples.forEach((w, i) => {
      chop = chop.add(sin(dot(xz, w.xy).add(this.chop[AXES[i]!])).mul(w.z))
    })
    let lobes: Node<'float'> = float(0)
    LOBES.forEach((l, i) => {
      lobes = lobes.add(sin(dot(xz, vec2(l.x, l.z)).add(this.lobe[AXES[i]!])).mul(l.height))
    })
    y = y.add(chop.mul(this.chopScale(ground))).add(lobes.mul(smoothstep(-0.55, -0.12, ground)))
    return y
  }

  /** Slope of the surface along x and z. Waves too short for the distance are left out. */
  slope(xz: Node<'vec2'>, ground: Node<'float'>, distance: Node<'float'>, s: Node<'vec4'>): Node<'vec2'> {
    const g = this.gentle(xz).toVar()
    const along = [g.xy, g.zw] as const
    let total: Node<'vec2'> = vec2(0)
    for (const n of [0, 1] as const) {
      const angle = this.angle(n, s).toVar()
      const swell = sin(angle.add(sin(angle).mul(PEAK))).mul(cos(angle).mul(PEAK).add(1))
      const steep = mix(swell, this.ridge(angle).rate.mul(-2), s.w).mul(this.set(angle, xz)).mul(this.tall[DUAL[n]].mul(this.rate[DUAL[n]])).mul(s.z)
      total = total.add(along[n].mul(steep))
    }
    let chop: Node<'vec2'> = vec2(0)
    this.ripples.forEach((w, i) => {
      const steep = cos(dot(xz, w.xy).add(this.chop[AXES[i]!])).mul(exp(distance.mul(w.w).div(-260)))
      chop = chop.add(w.xy.mul(steep.mul(w.z)))
    })
    return total.add(chop.mul(this.chopScale(ground)))
  }

  /** Where foam forms now: `crest` is the steep front of each wave, `made` only where it is breaking. */
  breaking(xz: Node<'vec2'>, s: Node<'vec4'>): { made: Node<'float'>; crest: Node<'float'> } {
    // Long swell breaks in wide fronts, which would otherwise end in a straight cut. None at trade-wind periods.
    const wild = float(1).sub(this.shape.x.mul(2)).mul(2).clamp(0, 1).toVar()
    const ragged = sin(xz.x.mul(0.21).add(sin(xz.y.mul(0.13)).mul(1.7)))
      .mul(sin(xz.y.mul(0.17).add(sin(xz.x.mul(0.09)).mul(2.1))))
      .mul(wild)
      .mul(0.2)
      .toVar()
    const front = (n: 0 | 1) => {
      const angle = this.angle(n, s).toVar()
      const a = this.pace(this.ridge(angle).a).toVar()
      // Only the larger waves of a set break.
      const tall = smoothstep(0.42, 0.85, this.set(angle, xz).add(ragged)).toVar()
      // Towards its ends the white water is only a thin line along the crest.
      const late = wild.mul(tall.oneMinus()).mul(0.5)
      return smoothstep(late.sub(0.62), late.mul(0.7).sub(0.25), a).mul(smoothstep(0.55, -0.1, a)).mul(tall)
    }
    const crest = front(0).add(front(1).mul(0.3)).toVar()
    return { made: crest.mul(texture(this.breaks, this.soft(xz)).level(float(0)).r), crest }
  }

  /**
   * How the picture's surface departs from `height` where a wave breaks: the crest is thrown
   * forward in `push`, and the tumbling water in front stands up by `heap`. For vertices only.
   */
  curl(xz: Node<'vec2'>, s: Node<'vec4'>, ground: Node<'float'>): { push: Node<'vec2'>; heap: Node<'float'> } {
    const g = this.gentle(xz).toVar()
    const angle = this.angle(0, s).toVar()
    const set = this.set(angle, xz).toVar()
    const ridge = this.ridge(angle)
    const { rise } = ridge
    const a = this.pace(ridge.a).toVar()
    const tall = s.z.mul(this.tall.x.mul(2)).mul(set).toVar()
    const near = smoothstep(-1.5, -0.6, ground).mul(smoothstep(0.25, -0.15, ground))
    const broken = texture(this.breaks, this.soft(xz)).level(float(0)).r
    const lip = s.w.mul(near.max(broken)).mul(rise.mul(rise).mul(rise)).mul(smoothstep(0.35, 0.8, set))
    const heap = broken.mul(tall).mul(smoothstep(-0.9, -0.45, a)).mul(smoothstep(0.5, -0.2, a)).mul(0.5)
    return { push: g.xy.div(dot(g.xy, g.xy).sqrt().max(1e-4)).mul(lip.mul(tall).mul(1.25)), heap }
  }

  /** Metres that water at the surface has been carried from its rest position by the swell. */
  sway(xz: Node<'vec2'>, s: Node<'vec4'>, ground: Node<'float'>): Node<'vec2'> {
    const g = this.gentle(xz).toVar()
    const depth = ground.negate().max(0.5)
    const w = this.rate.x
    const slow = dot(g.xy, g.xy).sqrt().max(1e-4)
    const kh = slow.mul(w).mul(depth).min(3)
    const reach = s.z.mul(this.tall.x).div(kh.mul(float(1).add(kh.mul(kh).mul(0.16)))).min(1.1)
    return g.xy.div(slow).mul(sin(this.angle(0, s)).mul(reach))
  }
}
