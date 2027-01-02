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
import { clamp, cos, dot, exp, float, floor, fract, If, ivec2, length, mix, round, select, sin, smoothstep, sqrt, texture, textureLoad, uniform, vec2, vec3, vec4 } from 'three/tsl'
import { WAVES } from '../../sim/calving'
import { FACE, LOBES, LUMPS, PAST, PEAK, SET, SET_DEPTH, STEEP, type Sea, type Swell as Train, type SwellField } from '../../sim/waves'

const TAU = 2 * Math.PI
const AXES = ['x', 'y', 'z', 'w'] as const
const DUAL = ['x', 'y'] as const
/** Two numbers of this many steps fit into one float. */
const STEPS = 4096
/** Heights between which waves feel the ground. */
const FELT = { from: -16, to: 4 } as const

/** What the shaders need to know about the swell at one spot. */
export interface Swell {
  /** Arrival of each train in seconds, amplitude factor, steepness. */
  waves: Node<'vec4'>
  /** Change of arrival per metre: x and z for each train. */
  slopes: Node<'vec4'>
}

/** A surfed wave, as `Face` in sim/waves.ts. */
export interface Surfed {
  weight: Node<'float'>
  ahead: Node<'float'>
  tall: Node<'float'>
  since: Node<'float'>
  length: Node<'float'>
  shape: Node<'float'>
  /** Change of `shape` per metre towards the front, and the way that lies. */
  fall: Node<'float'>
  way: Node<'vec2'>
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
  private readonly wash = uniform(1)
  /** What kind of sea it is, which changes with the day. Radians per second, then metres, of each swell. */
  private readonly rate = uniform(new Vector2())
  private readonly tall = uniform(new Vector2())
  /** How far the front and the back of a breaking wave reach, and how low the water between lies. */
  private readonly shape = uniform(new Vector3())
  private readonly along = uniform(new Vector2())
  /** Height and hollow of the break, and the mean of its sets. */
  private readonly spot = uniform(new Vector3(1, 0, 0))
  /** Depth and phase of both waves in those sets. */
  private readonly sets = uniform(new Vector4())
  private readonly lumps = uniform(new Vector2())
  private readonly surfed: boolean
  /** Height of still water. */
  readonly level = uniform(0)
  /** Height up to which the shore is wet from the water that was there before. */
  readonly damp = uniform(0)
  /** How much of the waves is that of the sea at its mean, lowest and highest. */
  private readonly stage = uniform(new Vector3(1, 0, 0))
  /** The first rows of the stage in `breaks` that the sea is on its way to, and how far along it is. */
  private readonly other = uniform(new Vector2())
  /** What the packed amplitudes are multiplied by. */
  private readonly most = uniform(1)
  /** Where ice last fell, how long ago, and how high its waves were there. */
  private readonly fall = uniform(new Vector4(0, 0, -1, 0))
  /** For each ripple, how its phase grows along x and z, its height in metres and its radians per metre. */
  private readonly ripples = Array.from({ length: 4 }, () => uniform(new Vector4()))

  constructor(private readonly sea: Sea) {
    const { width, height, far } = sea.field
    const rows = far ? height * 2 : height
    this.surfed = !!sea.field.peel
    const { waves, slopes, breaking } = this.pack()
    this.waves = new DataTexture(waves, width, rows, RGBAFormat, FloatType)
    this.waves.minFilter = this.waves.magFilter = NearestFilter
    this.waves.needsUpdate = true
    this.slopes = new DataTexture(slopes, width, rows, RGBAFormat, HalfFloatType)
    this.slopes.minFilter = this.slopes.magFilter = LinearFilter
    this.slopes.wrapS = this.slopes.wrapT = ClampToEdgeWrapping
    this.slopes.needsUpdate = true
    this.breaks = new DataTexture(breaking, width, sea.field.tides ? rows * 3 : rows, this.surfed ? RGBAFormat : RedFormat)
    this.breaks.minFilter = this.breaks.magFilter = LinearFilter
    this.breaks.unpackAlignment = 1
    this.breaks.needsUpdate = true
    this.describe()
  }

  /** The samples of the field, and under them those of the wider one. */
  private pack() {
    const { field } = this.sea
    const fields = field.far ? [field, field.far] : [field]
    const count = field.breaking.length
    const waves = new Float32Array(count * 4 * fields.length)
    const slopes = new Uint16Array(count * 4 * fields.length)
    const stages = (f: SwellField) => [undefined, ...(f.tides ?? [])]
    let most = 0
    for (const f of fields) {
      for (let a = 0; a < count; a++) most = Math.max(most, f.waves[a * 4 + 2]!)
      for (const t of f.tides ?? []) for (const v of t.tall) most = Math.max(most, v)
    }
    this.most.value = most / (STEPS - 1)
    const step = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * (STEPS - 1))
    fields.forEach((f, n) => {
      const first = n * count * 4
      const [, low, high] = stages(f)
      for (let a = 0; a < count; a++) {
        const o = first + a * 4
        const mean = f.waves[a * 4 + 2]!
        waves[o] = f.waves[a * 4]!
        waves[o + 1] = f.waves[a * 4 + 1]!
        waves[o + 2] = step(mean / most) * STEPS + step((low ? low.tall[a]! : mean) / most)
        waves[o + 3] = step((high ? high.tall[a]! : mean) / most) * STEPS + step((f.waves[a * 4 + 3]! - FELT.from) / (FELT.to - FELT.from))
      }
      for (let a = 0; a < count * 4; a++) slopes[first + a] = DataUtils.toHalfFloat(f.slopes[a]!)
    })
    // Energy lost. Where waves are surfed also the metres past the break, in two halves, and how much there is to surf.
    // Filtering works on each half alone.
    const size = this.surfed ? 4 : 1
    const breaking = new Uint8Array(count * fields.length * size * stages(field).length)
    stages(field).forEach((_, k) => fields.forEach((f, n) => {
      const first = (k * fields.length + n) * count
      const { breaking: lost, past } = stages(f)[k] ?? { breaking: f.breaking, past: f.peel?.past }
      for (let a = 0; a < count; a++) {
        const o = (first + a) * size
        breaking[o] = lost[a]! * 255
        if (!this.surfed || !past) continue
        const metres = Math.round(((past[a * 2]! - PAST.from) / (PAST.to - PAST.from)) * 65535)
        breaking[o + 1] = metres >> 8
        breaking[o + 2] = metres & 255
        breaking[o + 3] = Math.round(past[a * 2 + 1]! * 255)
      }
    }))
    return { waves, slopes, breaking }
  }

  private describe(): void {
    const { swells: [a, b], ridge, along, chop, peel } = this.sea.field
    this.rate.value.set(TAU / a.period, TAU / b.period)
    this.tall.value.set(a.amplitude, b.amplitude)
    this.shape.value.set(ridge.front, ridge.back, ridge.sag)
    this.along.value.set(along.x, along.z)
    if (peel) {
      const { spot, sets: { mean, once, twice } } = peel
      this.spot.value.set(spot.height, this.sea.hollow, mean)
      this.sets.value.set(...once, ...twice)
    }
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
    const { level, hollow, field: { tides } } = this.sea
    const stage = level < 0 ? 0 : 1
    const share = tides ? Math.min(1, level / tides[stage].level) : 0
    this.level.value = level
    this.stage.value.set(1 - share, stage ? 0 : share, stage ? share : 0)
    this.other.value.set((stage + 1) / 3, share)
    this.spot.value.y = hollow
    const fall = this.sea.fallAt(time)
    if (fall) this.fall.value.set(fall.x, fall.z, time - fall.at, fall.size * WAVES.high)
    else this.fall.value.z = -1
    const [a, b] = this.sea.field.swells
    const wrap = (s: Train) => ((TAU / s.period) * time + s.phase) % (TAU * SET)
    this.trains.value.set(wrap(a), wrap(b), 0, 0)
    const p = this.sea.field.chop.map((w) => (w.phase - w.omega * time) % TAU)
    this.lumps.value.set((LUMPS[0].rate * time) % TAU, (LUMPS[1].rate * time) % TAU)
    this.wash.value = this.sea.field.wash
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

  /** Energy lost and, where waves are surfed, the metres past the break and how much there is to surf. */
  private broken(xz: Node<'vec2'>): Node<'vec4'> {
    const at = this.soft(xz)
    const read = (uv: Node<'vec2'>) => texture(this.breaks, uv).level(float(0)) as unknown as Node<'vec4'>
    if (!this.sea.field.tides) return read(at)
    const uv = at.mul(vec2(1, 1 / 3)).toVar()
    return mix(read(uv), read(uv.add(vec2(0, this.other.x))), this.other.y)
  }

  /** Arrivals, amplitude and steepness. Interpolated by hand: filtering would cost precision. */
  sample(xz: Node<'vec2'>): Node<'vec4'> {
    const { width, height } = this.sea.field
    const { p: at, row, cell } = this.grid(xz)
    const p = at.toVar()
    const q = clamp(p, vec2(0), vec2(width - 1.001, height - 1.001)).toVar()
    const i = floor(q).toVar()
    const f = fract(q).toVar()
    const load = (dx: number, dz: number) => {
      const t = textureLoad(this.waves, ivec2(i.add(vec2(dx, row.add(dz))))).toVar()
      const first = floor(t.zw.div(STEPS)).toVar()
      const second = t.zw.sub(first.mul(STEPS)).toVar()
      return vec4(t.xy, dot(vec3(first.x, second.x, first.y), this.stage), second.y)
    }
    const inside = mix(mix(load(0, 0), load(1, 0), f.x), mix(load(0, 1), load(1, 1), f.x), f.y).toVar()
    const tall = inside.z.mul(this.most).toVar()
    const depth = this.level.sub(inside.w.mul((FELT.to - FELT.from) / (STEPS - 1)).add(FELT.from)).max(STEEP.least)
    const steep = smoothstep(STEEP.from, STEEP.to, tall.mul(this.tall.x).div(depth))
    const past = p.sub(q).mul(cell).toVar()
    const g = this.gentle(xz).toVar()
    return vec4(inside.xy.add(vec2(dot(past, g.xy), dot(past, g.zw))), tall, steep)
  }

  private angle(n: 0 | 1, s: Node<'vec4'>): Node<'float'> {
    return this.trains[AXES[n]].sub(s[AXES[n]].mul(this.rate[DUAL[n]]))
  }

  /** The same as setShare in sim/waves.ts. `mark` is that of peelAt. */
  private set(angle: Node<'float'>, xz: Node<'vec2'>, mark?: Node<'float'>): Node<'float'> {
    const set = this.sea.field.along
    const along = dot(xz, this.along).toVar()
    const turn = angle.div(SET).toVar()
    const ahead = along.add(set.start).add(sin(along.mul(set.bend)).mul(set.wander))
    const open = float(1).sub(float(1).sub(cos(turn.add(ahead))).mul(SET_DEPTH))
    if (!mark) return open
    const { x, y, z, w } = this.sets
    const surfed = this.spot.z.add(cos(turn.add(y)).mul(x)).add(cos(turn.mul(2).add(w)).mul(z))
    return mix(open, surfed, smoothstep(0, 0.5, mark))
  }

  /** Metres past the break, and the mark that `peelAt` gives a place. */
  peel(xz: Node<'vec2'>): Node<'vec2'> | undefined {
    if (!this.surfed) return undefined
    const t = this.broken(xz).toVar()
    return vec2(t.g.mul(256).add(t.b).mul((255 / 65535) * (PAST.to - PAST.from)).add(PAST.from), t.a).toVar()
  }

  /** The same as `measure` and `faceShape` in sim/waves.ts. */
  surf(s: Node<'vec4'>, xz: Node<'vec2'>, peel: Node<'vec2'>): Surfed {
    const g = this.gentle(xz).xy.toVar()
    const slow = length(g).max(1e-4).toVar()
    const angle = this.angle(0, s).toVar()
    const share = this.set(angle, xz, peel.y).toVar()
    const a = angle.sub(round(angle.div(TAU)).mul(TAU))
    const height = this.spot.x
    const tall = this.tall.x.mul(2).mul(s.z).mul(share).max(0.05).toVar()
    const ahead = a.negate().div(this.rate.x.mul(slow)).toVar()
    const since = peel.x.sub(height.mul(FACE.late).mul(share.oneMinus())).div(tall).toVar()
    const between = ([from, to]: readonly [number, number]) => mix(float(from), float(to), this.spot.y)
    const stands = smoothstep(FACE.small[0], FACE.small[1], share).toVar()
    const stood = mix(float(FACE.swell), between(FACE.steep), smoothstep(FACE.rises[0], FACE.rises[1], since.mul(tall).div(height)).mul(stands))
    const curled = mix(stood, between(FACE.tube), smoothstep(FACE.curls[0], FACE.curls[1], since).mul(stands))
    const k = mix(curled, float(FACE.bore), smoothstep(FACE.tumbles[0], FACE.tumbles[1], since))
    const front = k.mul(tall).add(0.25).toVar()
    const behind = ahead.lessThan(0)
    const long = select(behind, tall.mul(FACE.back).add(0.5), front).toVar()
    const e = long.mul(select(behind, float(FACE.round[1]), float(FACE.round[0]))).toVar()
    const reach = sqrt(ahead.mul(ahead).add(e.mul(e))).toVar()
    const shape = exp(e.sub(reach).div(long)).toVar()
    return { weight: smoothstep(0.5, 1, peel.y).toVar(), ahead, tall, since, length: front, shape, fall: shape.mul(ahead).div(reach.mul(long)).negate(), way: g.div(slow) }
  }

  /** What replaces the first swell where it is surfed. */
  private crest(f: Surfed, xz: Node<'vec2'>): Node<'float'> {
    const e = f.length.mul(2)
    const wide = exp(f.ahead.abs().negate().div(select(f.ahead.lessThan(0), f.tall.mul(FACE.back).add(0.5), e)))
    const [a, b] = LUMPS
    const rough = smoothstep(2.5, 6, f.since).mul(wide).mul(FACE.lumps).mul(f.tall)
      .mul(sin(xz.x.mul(a.x).add(xz.y.mul(a.z)).sub(this.lumps.x))).mul(sin(xz.x.mul(b.x).add(xz.y.mul(b.z)).sub(this.lumps.y)))
    return f.tall.mul(f.shape.sub(this.shape.z.div(2))).add(rough)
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
  private train(n: 0 | 1, s: Node<'vec4'>, xz: Node<'vec2'>, mark?: Node<'float'>): Node<'float'> {
    const angle = this.angle(n, s).toVar()
    const swell = cos(angle.add(sin(angle).mul(PEAK))).add(PEAK / 2)
    return mix(swell, this.ridge(angle).rise.mul(2).sub(this.shape.z), s.w).mul(this.set(angle, xz, mark))
  }

  private chopScale(ground: Node<'float'>): Node<'float'> {
    const t = clamp(this.level.sub(ground).div(3), 0, 1).toVar()
    return t.mul(float(2).sub(t))
  }

  /** The same as `surge` in sim/calving.ts: how high those waves lift a place, and their slope away from the fall. */
  private fallen(xz: Node<'vec2'>): { rise: Node<'float'>; slope: Node<'vec2'> } {
    const { x, y, z, w } = this.fall
    const out = xz.sub(vec2(x, y)).toVar()
    const away = length(out).max(1).toVar()
    const u = z.sub(WAVES.after).sub(away.div(WAVES.speed)).max(0).toVar()
    const high = w.div(away.div(WAVES.full).max(1)).mul(smoothstep(0, WAVES.rises, u)).mul(exp(u.div(-WAVES.fades))).toVar()
    const turn = u.mul(u.mul(WAVES.quickens).add(WAVES.rate)).toVar()
    return { rise: high.mul(sin(turn)), slope: out.div(away).mul(high.mul(cos(turn)).mul(u.mul(2 * WAVES.quickens).add(WAVES.rate)).div(-WAVES.speed)) }
  }

  /** How high the sea lifts ice that lies on it: the tide, and the long waves from falling ice. */
  lift(xz: Node<'vec2'>): Node<'float'> {
    return this.sea.falls ? this.level.add(this.fallen(xz).rise) : this.level
  }

  /** Same as Sea.height. Pass what is known already about the place, and it is not worked out again. */
  height(xz: Node<'vec2'>, ground: Node<'float'>, sample?: Node<'vec4'>, peel = this.peel(xz), surfed?: Surfed): Node<'float'> {
    const s = sample ?? this.sample(xz).toVar()
    const face = surfed ?? (peel && this.surf(s, xz, peel))
    let first = this.train(0, s, xz, peel?.y).mul(this.tall.x).mul(s.z)
    let second = this.train(1, s, xz, peel?.y).mul(this.tall.y).mul(s.z)
    if (face) {
      first = mix(first, this.crest(face, xz), face.weight)
      second = second.mul(face.weight.mul(1 - FACE.cross).oneMinus())
    }
    let y = first.add(second)
    let chop: Node<'float'> = float(0)
    this.ripples.forEach((w, i) => {
      chop = chop.add(sin(dot(xz, w.xy).add(this.chop[AXES[i]!])).mul(w.z))
    })
    let lobes: Node<'float'> = float(0)
    LOBES.forEach((l, i) => {
      lobes = lobes.add(sin(dot(xz, vec2(l.x, l.z)).add(this.lobe[AXES[i]!])).mul(l.height))
    })
    y = y.add(chop.mul(this.chopScale(ground))).add(lobes.mul(smoothstep(-0.55, -0.12, ground.sub(this.level))).mul(this.wash))
    return y.add(this.lift(xz))
  }

  /** Slope of the surface along x and z. Waves too short for the distance are left out. `peel` is what that method gives here. */
  slope(xz: Node<'vec2'>, ground: Node<'float'>, distance: Node<'float'>, s: Node<'vec4'>, peel?: Node<'vec2'>): Node<'vec2'> {
    const g = this.gentle(xz).toVar()
    const along = [g.xy, g.zw] as const
    const total = vec2(0).toVar()
    for (const n of [0, 1] as const) {
      const angle = this.angle(n, s).toVar()
      const swell = sin(angle.add(sin(angle).mul(PEAK))).mul(cos(angle).mul(PEAK).add(1))
      const steep = mix(swell, this.ridge(angle).rate.mul(-2), s.w).mul(this.set(angle, xz, peel?.y)).mul(this.tall[DUAL[n]].mul(this.rate[DUAL[n]])).mul(s.z)
      total.addAssign(along[n].mul(peel ? steep.mul(smoothstep(0.5, 1, peel.y).mul(n ? 1 - FACE.cross : 1).oneMinus()) : steep))
    }
    if (peel)
      If(peel.y.greaterThan(0.5), () => {
        const { way, fall, tall, weight } = this.surf(s, xz, peel)
        total.addAssign(way.mul(fall.mul(tall)).mul(weight))
      })
    let chop: Node<'vec2'> = vec2(0)
    this.ripples.forEach((w, i) => {
      const steep = cos(dot(xz, w.xy).add(this.chop[AXES[i]!])).mul(exp(distance.mul(w.w).div(-260)))
      chop = chop.add(w.xy.mul(steep.mul(w.z)))
    })
    if (this.sea.falls) total.addAssign(this.fallen(xz).slope)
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
    const peel = this.peel(xz)
    const face = peel && this.surf(s, xz, peel)
    const front = (n: 0 | 1) => {
      const angle = this.angle(n, s).toVar()
      const a = this.pace(this.ridge(angle).a).toVar()
      // Only the larger waves of a set break.
      const tall = smoothstep(0.42, 0.85, this.set(angle, xz, peel?.y).add(ragged)).toVar()
      // Towards its ends the white water is only a thin line along the crest.
      const late = wild.mul(tall.oneMinus()).mul(0.5)
      return smoothstep(late.sub(0.62), late.mul(0.7).sub(0.25), a).mul(smoothstep(0.55, -0.1, a)).mul(tall)
    }
    const crest = front(0).add(front(1).mul(0.3)).toVar()
    const made = crest.mul(this.broken(xz).r)
    if (!face) return { made, crest }
    // White water runs from the lip down the front, and is thickest where the lip lands.
    const { ahead, tall, since } = face
    const u = ahead.div(tall).toVar()
    const splash = smoothstep(0.75, 1.05, u).mul(smoothstep(2.3, 1.4, u)).mul(smoothstep(1.9, 3.2, since))
    const bore = smoothstep(-1.2, 0, u).mul(smoothstep(2.6, 1, u)).mul(smoothstep(2.6, 4.6, since))
    const lip = smoothstep(-0.35, -0.08, u).mul(smoothstep(0.16, 0, u)).mul(smoothstep(-0.5, 0.3, since)).mul(0.35)
    const white = splash.max(bore).max(lip).mul(smoothstep(0.25, 0.6, tall)).mul(smoothstep(30, 14, since))
    return { made: mix(made, white, face.weight), crest: crest.mul(face.weight.oneMinus()) }
  }

  /** How dark it is under the lip that is being thrown, and in the tube behind it. From 0 to 1. */
  hollow({ ahead, tall, since, weight }: Surfed): Node<'float'> {
    const u = ahead.div(tall).toVar()
    return smoothstep(0, 0.3, u).mul(smoothstep(1.7, 0.5, u)).mul(smoothstep(0.1, 1.5, since)).mul(smoothstep(9, 6, since)).mul(smoothstep(0.1, 0.45, this.spot.y)).mul(weight)
  }

  /**
   * How the picture's surface departs from `height` where a wave breaks: the crest is thrown
   * forward in `push`, and the tumbling water in front stands up by `heap`. For vertices only.
   */
  curl(xz: Node<'vec2'>, s: Node<'vec4'>, ground: Node<'float'>, peel = this.peel(xz)): { push: Node<'vec2'>; heap: Node<'float'> } {
    const g = this.gentle(xz).toVar()
    const angle = this.angle(0, s).toVar()
    const set = this.set(angle, xz, peel?.y).toVar()
    const ridge = this.ridge(angle)
    const { rise } = ridge
    const a = this.pace(ridge.a).toVar()
    const tall = s.z.mul(this.tall.x.mul(2)).mul(set).toVar()
    const above = ground.sub(this.level).toVar()
    const near = smoothstep(-1.5, -0.6, above).mul(smoothstep(0.25, -0.15, above))
    const broken = this.broken(xz).r.toVar()
    // The wave that is surfed is drawn exactly as it is ridden.
    const wild = peel ? smoothstep(0.5, 1, peel.y).oneMinus() : float(1)
    const lip = s.w.mul(near.max(broken)).mul(wild).mul(rise.mul(rise).mul(rise)).mul(smoothstep(0.35, 0.8, set))
    const heap = broken.mul(wild).mul(tall).mul(smoothstep(-0.9, -0.45, a)).mul(smoothstep(0.5, -0.2, a)).mul(0.5)
    return { push: g.xy.div(dot(g.xy, g.xy).sqrt().max(1e-4)).mul(lip.mul(tall).mul(1.25)), heap }
  }

  /** Metres that water at the surface has been carried from its rest position by the swell. */
  sway(xz: Node<'vec2'>, s: Node<'vec4'>, ground: Node<'float'>): Node<'vec2'> {
    const g = this.gentle(xz).toVar()
    const depth = this.level.sub(ground).max(0.5)
    const w = this.rate.x
    const slow = dot(g.xy, g.xy).sqrt().max(1e-4)
    const kh = slow.mul(w).mul(depth).min(3)
    const reach = s.z.mul(this.tall.x).div(kh.mul(float(1).add(kh.mul(kh).mul(0.16)))).min(1.1)
    return g.xy.div(slow).mul(sin(this.angle(0, s)).mul(reach))
  }
}
