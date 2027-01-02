import { bulk, outfit, DRYSUIT } from './warm'
import { neoprene } from '../view/character/gearSuit'
import {
  CustomBlending, DoubleSide, FrontSide, MaxEquation, MeshPhysicalNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, PhysicalLightingModel, SrcAlphaFactor, ZeroFactor, type DataArrayTexture, type LightingModelDirectInput, type Node, type NodeBuilder, type Texture,
} from 'three/webgpu'
import {
  abs, attribute, cameraPosition, cameraViewMatrix, clamp, cos, dFdx, dFdy, dot, float, floor, Fn, fract, fwidth, If, int, ivec2, length, max, mix,
  normalize, normalLocal, normalMap, normalView, normalGeometry, normalViewGeometry, positionGeometry, positionView, positionViewDirection, positionWorld, pow, select, sin, smoothstep, step,
  texture, textureLoad, uv, varying, varyingProperty, vec2, vec3, vec4, atan,
} from 'three/tsl'
import { BUILD_REACH } from './fuller'
import { FIELD, FIRST_BONE, type Field, type Table } from './table'

/** What a mesh is made of. `skin` covers bodies and heads with any painted clothes. `fringe` is the see-through edge of `hair`. */
export type Stuff = 'skin' | 'cards' | 'hair' | 'fringe' | 'shorts'

export interface Pictures {
  /** Colour and detail of bodies, by layer. A plain texture means there is only one. */
  body?: Texture | DataArrayTexture
  bodyDetail?: Texture | DataArrayTexture
  mask?: Texture | DataArrayTexture
  head?: Texture | DataArrayTexture
  headDetail?: Texture | DataArrayTexture
  strands?: Texture
  noise: Texture
}

export interface Tones {
  body?: readonly number[]
  /** Skin that belongs to a body but is painted on a head's picture. */
  chest?: readonly number[]
  chestLayer?: number
  /** In their own clothes, which are tinted rather than replaced. `cover` then holds how bright each half is. */
  dressed?: boolean
  /** Middles of the eyeballs as modelled, right then left, for eyes drawn in depth, and the colour of the iris. */
  eyes?: { at: readonly (readonly number[])[]; iris: readonly [number, number, number] }
  /** How far out from the middle the trunk is left out to the right and to the left, in metres, while the view is from these eyes and the body lies behind them. Else below 0. */
  behind?: Node<'vec2'>
  /** Height of the water around loose hair. */
  level?: Node<'float'>
  /** Metres that the mesh's extra shape spans: a smile on skin, clinging when wet on hair. */
  reach?: number
  /** Height up to which the spare shape of the player is a heavier body instead of a smile. */
  shoulders?: number
  /** One of the crowd, whose eyes, build and clothes are in the table. */
  crowd?: boolean
  /** How a woman's and a man's chest differ from their plain tone where a head joins it. */
  collar?: readonly (readonly number[])[]
  /** The extra shape is a heavier body. */
  builds?: boolean
  /** Somebody here may be dressed for the ice. */
  warm?: boolean
}

/** Where a shoulder is, which way the arm runs from it, and the cut round the neck, all as modelled. */
const FRAME = {
  man: { shoulder: [0.2104, 1.4281, 0.0254], arm: [0.6886, -0.6986, -0.194], neck: [1.5493, 0.42, 0.975] },
  woman: { shoulder: [0.1721, 1.38, 0.0605], arm: [0.73, -0.6567, -0.1888], neck: [1.461, 0.5, 0.985] },
} as const

/** How far inside a swim shirt a point of the body lies, its seams, and how far down the arm it is. */
function shirt(model: Vec3, man: Float, sleeve: Float): { cover: Float; seam: Float; print: Vec2 } {
  const of = (k: keyof (typeof FRAME)['man']) => mix(vec3(...(FRAME.woman[k] as [number, number, number])), vec3(...(FRAME.man[k] as [number, number, number])), man)
  const way = of('arm')
  const neck = of('neck')
  const from = vec3(abs(model.x), model.y, model.z).sub(of('shoulder')).toVar()
  const along = dot(from, way).toVar()
  const onArm = smoothstep(0.1, 0.085, length(from.sub(way.mul(along))))
  const edge = (d: Float) => smoothstep(-0.0012, 0.0012, d)
  const collar = neck.x.add(model.z.mul(neck.y)).sub(model.y).sub(0.021).toVar()
  const end = sleeve.sub(along).toVar()
  const hem = model.y.sub(neck.z)
  const line = (d: Float, at: number) => smoothstep(0.0016, 0.0004, abs(d.sub(at)))
  const cover = edge(collar).mul(edge(hem)).mul(max(edge(end), float(1).sub(onArm))).mul(step(0.01, sleeve)).toVar()
  const seam = max(max(line(collar, 0.014), line(hem, 0.016)), max(line(end, 0.014), line(along, 0.012)).mul(onArm)).mul(cover)
  // Prints run round the trunk and down each arm.
  const print = mix(vec2(atan(model.x, model.z.negate()).mul(1.75), model.y.mul(11)), vec2(model.z.mul(11), along.mul(11)), step(0.5, onArm).mul(step(0.02, along))) as Vec2
  return { cover, seam, print }
}

type Float = Node<'float'>
type Vec2 = Node<'vec2'>
type Vec3 = Node<'vec3'>
type Vec4 = Node<'vec4'>

/** Coverage from which hair is drawn solid. Below it, it is blended. */
const SOLID = 0.6
const LUMA = vec3(0.3, 0.59, 0.11)

interface Extra {
  /** 1 where light enters and spreads under the surface. */
  flesh?: Float
  soft?: Vec3
  /** 1 where the body is thin enough for light to come through. */
  thin?: Float
  strand?: { along: Vec3; shift: Float; tint: Vec3; wet: Float; shine: Float }
}

interface Direct {
  lightDirection: Vec3
  lightColor: Vec3
  reflectedLight: { directDiffuse: Vec3; directSpecular: Vec3 }
}

/** Light on skin spreads past the edge of a shadow, red furthest; light on hair runs along each strand. */
class PeopleLighting extends PhysicalLightingModel {
  constructor(private readonly extra: Extra) {
    super()
  }

  override direct(input: LightingModelDirectInput, builder: NodeBuilder): void {
    const { lightDirection, lightColor, reflectedLight } = input as unknown as Direct
    const { flesh, soft, strand, thin } = this.extra
    if (strand) {
      const { along, shift, tint, wet, shine } = strand
      const view = positionViewDirection
      const half = normalize(lightDirection.add(view))
      const streak = (offset: Float, sharp: Float) => {
        const t = normalize(along.add(normalView.mul(offset)))
        const s = dot(t, half)
        return pow(max(0, float(1).sub(s.mul(s))).sqrt(), sharp).mul(smoothstep(-1, 0, s))
      }
      const facing = dot(normalView, lightDirection)
      // Strands let light past, so a lock darkens slowly as it turns away from the sun.
      const around = clamp(facing.mul(0.62).add(0.38)).toVar()
      const through = pow(max(0, dot(view.negate(), lightDirection)), 5).mul(0.9)
      const diffuse = reflectedLight.directDiffuse as unknown as { addAssign(v: Vec3): void }
      const specular = reflectedLight.directSpecular as unknown as { addAssign(v: Vec3): void }
      const lit = lightColor.mul(0.318)
      const across = float(1).sub(pow(dot(along, lightDirection), 2)).mul(0.7).add(0.3).sqrt()
      const warm = pow(max(tint, 0.0001), vec3(0.85)) as unknown as Vec3
      diffuse.addAssign(lit.mul(tint.mul(pow(around, 1.4).mul(across)).mul(1.1).add(warm.mul(through))))
      const open = smoothstep(-0.25, 0.5, facing)
      const first = streak(shift.sub(0.14), mix(float(42), float(94), wet)).mul(mix(float(0.031), float(0.056), wet).mul(shine))
      const second = streak(shift.add(0.16), mix(float(11), float(26), wet)).mul(shine.mul(0.23))
      specular.addAssign(lit.mul(vec3(1).mul(first).add(warm.mul(second))).mul(open))
      return
    }
    if (flesh && soft) {
      const diffuse = reflectedLight.directDiffuse as unknown as { addAssign(v: Vec3): void }
      const spread = vec3(0.32, 0.19, 0.13).mul(flesh)
      const bend = mix(normalView, soft, flesh.mul(0.8))
      const facing = vec3(dot(bend, lightDirection), dot(mix(normalView, soft, flesh.mul(0.4)), lightDirection), dot(normalView, lightDirection))
      const wrapped = clamp(facing.add(spread).div(spread.add(1))).toVar()
      const plain = clamp(dot(normalView, lightDirection))
      // Only the light that plain shading misses, since the rest is added below.
      diffuse.addAssign(max(wrapped.mul(wrapped.mul(0.25).add(0.75)).sub(plain), 0).mul(lightColor).mul(this.albedo).mul(0.318))
      if (thin) diffuse.addAssign(lightColor.mul(this.albedo).mul(vec3(1, 0.3, 0.16)).mul(thin.mul(clamp(dot(soft, lightDirection).negate().add(0.25))).mul(0.3)))
    }
    super.direct(input, builder)
  }

  albedo: Vec3 = vec3(1)
}

class PeopleMaterial extends MeshPhysicalNodeMaterial {
  extra: Extra = {}
  albedoNode: Vec3 | undefined

  override setupLightingModel(): PeopleLighting {
    const model = new PeopleLighting(this.extra)
    if (this.albedoNode) model.albedo = this.albedoNode
    return model
  }
}

const bytes = (name: string) => attribute<'vec4'>(name, 'vec4').mul(255).add(0.5).floor()

/** Everything a person's shaders need from their row of the table. */
function person(table: Table) {
  const row = attribute<'float'>('person', 'float')
  const at = (row_: Float, x: Node<'int'>) => textureLoad(table.texture, ivec2(x, int(row_.add(0.5)))) as unknown as Vec4
  const flat = varying(row) as unknown as Float & { setInterpolation(kind: string): unknown }
  return { row, at, field: (name: Field) => at(flat, int(FIELD[name])) }
}

/** Skins the mesh on the GPU, and keeps the normal in step. */
export function place(table: Table, grow?: (p: Vec3, n: Vec3) => Vec3, strand?: Vec3): Vec3 {
  const { row, at } = person(table)
  return Fn(() => {
    const bones = bytes('bones').toVar()
    const weights = attribute<'vec4'>('weights', 'vec4').toVar()
    const rows = [vec4(0).toVar(), vec4(0).toVar(), vec4(0).toVar()] as const
    for (const k of ['x', 'y', 'z', 'w'] as const) {
      const first = int(bones[k]).mul(3).add(FIRST_BONE).toVar()
      rows.forEach((r, i) => r.addAssign(at(row, first.add(i)).mul(weights[k])))
    }
    const n0 = normalGeometry.toVar()
    const start = positionGeometry.mul(1.2).add(vec3(0, 0.95, 0))
    const p = vec4(grow ? grow(start, n0) : start, 1).toVar()
    const body = vec4(dot(rows[0], p), dot(rows[1], p), dot(rows[2], p), 1).toVar()
    const n = vec3(dot(rows[0].xyz, n0), dot(rows[1].xyz, n0), dot(rows[2].xyz, n0)).toVar()
    const root = [0, 1, 2].map((i) => at(row, int(i)).toVar())
    if (strand) {
      const packed = attribute<'vec4'>('marks', 'vec4').xy.mul(2).sub(1).toVar() as unknown as Vec2
      const up = float(1).sub(abs(packed.x)).sub(abs(packed.y)).toVar()
      const fold = max(up.negate(), 0)
      const s = vec3(packed.sub(packed.sign().mul(fold)), up).toVar()
      const t = vec3(dot(rows[0].xyz, s), dot(rows[1].xyz, s), dot(rows[2].xyz, s)).toVar()
      const world = vec3(dot(root[0]!.xyz, t), dot(root[1]!.xyz, t), dot(root[2]!.xyz, t))
      strand.assign(normalize(cameraViewMatrix.mul(vec4(world, 0)).xyz))
    }
    normalLocal.assign(normalize(vec3(dot(root[0]!.xyz, n), dot(root[1]!.xyz, n), dot(root[2]!.xyz, n))))
    return vec3(dot(root[0]!, body), dot(root[1]!, body), dot(root[2]!, body))
  })() as unknown as Vec3
}

const isArray = (t: Texture): t is DataArrayTexture => 'isDataArrayTexture' in t
const look = (t: Texture, at: Vec2, layer: Float): Vec4 =>
  (isArray(t) ? texture(t, at).depth(int(layer.add(0.5))) : texture(t, at)) as unknown as Vec4

/** A printed hibiscus and leaf pattern, repeating across cloth. `at` counts flowers. */
function aloha(at: Vec2): Float {
  return Fn(() => {
    const soft = clamp(length(dFdx(at)).add(length(dFdy(at))), 0.012, 0.3).toVar()
    const turned = (shift: number) => {
      const moved = at.add(shift)
      const turn = fract(sin(dot(floor(moved), vec2(127.1, 311.7)).add(shift)).mul(43758.5)).toVar()
      return { p: fract(moved).sub(0.5).add(vec2(turn.sub(0.5), fract(turn.mul(7)).sub(0.5)).mul(0.16)).toVar(), turn }
    }
    const { p, turn } = turned(0)
    const r = length(p).toVar()
    const a = atan(p.y, p.x).add(turn.mul(6.28)).toVar()
    const petal = abs(cos(a.mul(2.5))).sqrt().mul(0.16).add(0.15).toVar()
    const flower = smoothstep(petal.add(soft), petal.sub(soft), r).toVar()
    const vein = smoothstep(0.1, 0.3, r).mul(0.3).add(0.7)
    const heart = smoothstep(0.035, 0.065, r).mul(0.8).add(0.2)
    const { p: q, turn: lean } = turned(0.5)
    const b = lean.mul(6.28)
    const u = q.x.mul(cos(b)).add(q.y.mul(sin(b))).toVar()
    const w = q.y.mul(cos(b)).sub(q.x.mul(sin(b))).toVar()
    const blade = float(0.11).mul(float(1).sub(u.mul(u).mul(6.5))).sub(abs(w))
    const leaf = smoothstep(soft.negate(), soft, blade).mul(smoothstep(0, soft.mul(0.6).add(0.01), abs(w)).mul(0.5).add(0.5)).mul(0.5)
    return max(flower.mul(vein).mul(heart), leaf.mul(float(1).sub(flower)))
  })() as unknown as Float
}

/** 0 plain, 1 stripes, 2 flowers, 3 dark side panels, 4 fading from top to bottom, 5 as painted. */
function cloth(colour: Vec3, kind: Float, at: Vec3, accent: Vec3, spread?: Vec2): Vec3 {
  const round = spread ?? vec2(atan(at.x, at.z.negate()).mul(1.75), at.y.mul(11))
  const stripes = smoothstep(0.3, 0.36, abs(fract(at.y.mul(17)).sub(0.5)))
  const sides = smoothstep(0.55, 0.62, abs(normalGeometry.x))
  const is = (n: number) => max(0, float(1).sub(abs(kind.sub(n)).mul(2)))
  const mark = is(1).mul(stripes).add(is(2).mul(aloha(round))).add(is(3).mul(sides)).add(is(4).mul(smoothstep(1.05, 0.6, at.y)))
  return mix(colour, accent, clamp(mark)) as Vec3
}

export function personMaterial(stuff: Stuff, table: Table, pics: Pictures, tones: Tones = {}): PeopleMaterial {
  const material = new PeopleMaterial()
  const { field } = person(table)
  const marks = attribute<'vec4'>('marks', 'vec4')
  const part = varying(marks.x.mul(255)) as unknown as Float
  // Coverage samples can lie outside a sliver of a triangle, where these would run far past their range.
  const held = (mark: Float) => clamp(varying(mark) as unknown as Float) as Float
  const onBody = step(positionGeometry.y.mul(1.2).add(0.95), tones.shoulders ?? 0) as unknown as Float
  // On a body this number belongs to its heavier shape.
  const eye = tones.builds ? float(0) : held((tones.eyes ? marks.y.mul(onBody.oneMinus()) : marks.y) as Float)
  const shade = held(marks.z)
  const rim = held(marks.w)
  const at = uv()
  const model = varying(positionGeometry.mul(1.2).add(vec3(0, 0.95, 0))) as unknown as Vec3
  const cover = field('cover').toVar()
  const bodyWet = field('skin').w
  // Water runs down in streaks, so it ends in a ragged line and dries in patches.
  const runs = stuff === 'skin' ? (texture(pics.noise, vec2(model.x.add(model.z.mul(0.8)).mul(5.3), model.y.mul(0.9))).b.toVar() as Float) : (float(0.5).toVar() as Float)
  const wet = smoothstep(0.03, -0.03, model.y.sub(cover.w).add(runs.sub(0.5).mul(0.16))).mul(smoothstep(0, 0.45, bodyWet.mul(1.45).sub(runs.mul(0.9)))).toVar()
  const layers = field('layers').toVar()
  const seed = layers.w
  const strand = varyingProperty('vec3', 'vStrand') as unknown as Vec3
  const loose = stuff === 'hair' || stuff === 'fringe'
  const shapeBy = (amount: Float) => (p: Vec3) => p.add(attribute<'vec4'>('morph', 'vec4').xyz.mul(amount.mul(tones.reach!))) as Vec3
  const build = field('build').toVar()
  const heavier = (p: Vec3, n: Vec3) => {
    const step_ = attribute<'vec4'>('morph', 'vec4')
    const full = field('build').x
    ;(n as unknown as { addAssign(v: Vec3): void }).addAssign(vec3(marks.y.mul(2).sub(1), attribute<'vec4'>('normal', 'vec4').w, step_.w).mul(full) as Vec3)
    return p.add(step_.xyz.mul(full.mul(tones.reach!))) as Vec3
  }
  /** The player's one spare shape is a smile on the head and a heavier build below it. */
  const both = (p: Vec3, n: Vec3) => {
    const spare = attribute<'vec4'>('morph', 'vec4')
    const full = field('build').x.mul(onBody)
    ;(n as unknown as { addAssign(v: Vec3): void }).addAssign(vec3(marks.y.mul(2).sub(1), attribute<'vec4'>('normal', 'vec4').w, spare.w).mul(full) as Vec3)
    return p.add(spare.xyz.mul(mix(field('head').w.mul(tones.reach!), full.mul(BUILD_REACH), onBody))) as Vec3
  }
  // Wet locks draw together and hang straighter. Under water their strands drift apart.
  const cling = mix(field('skin').w.mul(field('hat').w).mul(0.85), float(-0.4), field('layers').x)
  const shaped = tones.builds ? heavier : tones.eyes ? both : tones.reach ? shapeBy(loose ? cling : field('head').w) : undefined
  // The player's own suit is a number beside the body's layers, everyone else's a pattern of their clothes.
  const wears = (tones.eyes ? step(2.5, layers.y).mul(DRYSUIT) : field('top').w) as Float
  const [brow, front] = tones.eyes ? [float(tones.eyes.at[0]![1]!), float(tones.eyes.at[0]![2]!)] : [field('eyes').y, field('eyes').z]
  const man = (tones.eyes ? step(1.75, abs(layers.z)) : build.z) as Float
  const padded = (p: Vec3, n: Vec3) => {
    const shape = shaped ? shaped(p, n) : p
    return shape.add(n.mul(bulk({ p, man, eye: brow, front }, wears))) as Vec3
  }
  material.positionNode = place(table, stuff === 'skin' && (tones.warm || tones.eyes) ? padded : shaped, loose ? strand : undefined)

  if (loose || stuff === 'cards') {
    const hair = field('hair')
    const s = (loose ? texture(pics.strands!, at) : look(pics.head!, at, layers.z)).toVar() as unknown as Vec4
    const grain = texture(pics.noise, at.mul(vec2(3, 0.7))).b
    const damp = loose ? bodyWet.mul(field('hat').w).toVar() : bodyWet.mul(smoothstep(1.5, 1.6, cover.w))
    const painted = loose ? vec3(1) : s.rgb
    // Short hairs share the picture's lower quarter; its second and third cells are brows and lashes.
    const short = step(0.752, at.y)
    const dark = mix(float(1), mix(float(0.65), float(0.08), step(0.5, at.x)), short.mul(step(0.25, at.x)).mul(step(at.x, 0.75)))
    const shadeOf = loose
      ? mix(float(0.18), float(1.58), s.r).mul(rim.mul(0.94).add(0.53)).mul(mix(float(0.62), float(1.1), max(short, smoothstep(0, 0.7, s.b)))).mul(dark)
      : mix(float(0.8), float(1.1), grain)
    const base = (loose ? hair.rgb : mix(painted, hair.rgb.mul(dot(painted, LUMA).mul(build.y.mul(14).add(4)).add(build.y.mul(0.12))), hair.w)) as Vec3
    // Sun-lightened ends.
    const ends = loose ? mix(vec3(1), vec3(1.35, 1.22, 1.1), smoothstep(0.3, 1, s.b).mul(s.g.mul(0.7).add(0.3)).mul(float(1).sub(short))) : vec3(1)
    const colour = base.mul(ends).mul(shadeOf).mul(mix(float(1), float(0.33), damp)).mul(loose ? shade.mul(0.7).add(0.3) : shade.mul(0.4).add(0.6)).toVar() as Vec3
    // A strand about a pixel wide would be cut into steps, so it stays blended up to nearly full cover.
    // The surface of the water hides everything blended behind it.
    const level = tones.level ?? float(0)
    const seen = step(0, cameraPosition.y.sub(level).mul(positionWorld.y.sub(level).sub(0.01)))
    const solid = mix(float(SOLID), float(0.94), clamp(fwidth(s.a).mul(4)).mul(seen)).toVar()
    material.colorNode = vec4(colour, stuff === 'fringe' ? s.a.div(solid) : s.a)
    material.roughnessNode = mix(float(0.62), float(0.24), damp)
    material.specularIntensityNode = mix(float(loose ? 0.1 : 0.03), float(loose ? 0.34 : 0.12), damp)
    material.aoNode = shade
    // Light finds its way between strands, so hair never falls wholly into its own shadow.
    material.receivedShadowNode = Fn(([shadow]: [Vec3]) => mix(vec3(0.38), vec3(1), shadow)) as never
    if (stuff === 'fringe') {
      // What is too thin to hide what lies behind it, laid over the picture after the water.
      material.transparent = true
      material.forceSinglePass = true
      material.depthWrite = false
      material.alphaTest = 0.03
      // The solid pass has already drawn the rest.
      material.maskNode = s.a.lessThan(solid) as never
      material.blending = CustomBlending
      material.blendSrc = SrcAlphaFactor
      material.blendDst = OneMinusSrcAlphaFactor
      material.blendSrcAlpha = ZeroFactor
      material.blendDstAlpha = OneFactor
    } else {
      // Long and short hair get their soft edge from the fringe, which coverage dots would spoil.
      // Being solid, it also leaves its true height for the water to read.
      if (loose) material.maskNode = s.a.greaterThanEqual(solid) as never
      else material.alphaTest = 0.42
      material.alphaToCoverage = !loose
    }
    if (stuff === 'cards') {
      // Alpha is how much of each pixel a lock covers. In the picture it must read as height above
      // the water instead, so the larger of the two is kept, which is above it.
      material.blending = CustomBlending
      material.blendSrc = OneFactor
      material.blendDst = ZeroFactor
      material.blendSrcAlpha = OneFactor
      material.blendDstAlpha = OneFactor
      material.blendEquationAlpha = MaxEquation
    }
    material.side = DoubleSide
    // Both faces of a strip belong to the same rounded lock.
    if (loose) material.normalNode = normalViewGeometry
    const px = dFdx(positionView), py = dFdy(positionView), ux = dFdx(at), uy = dFdy(at)
    const along = loose ? normalize(strand) : normalize(py.mul(ux.x).sub(px.mul(uy.x)).mul(select(ux.x.mul(uy.y).sub(ux.y.mul(uy.x)).greaterThan(0), float(1), float(-1))).add(vec3(0, 1e-6, 0)))
    const shift = loose ? s.g.sub(0.5).mul(0.26).add(rim.sub(0.5).mul(0.12)) : dot(painted, LUMA).sqrt().add(grain.mul(0.5)).sub(0.55).mul(0.7)
    const shine = loose ? mix(float(1), float(0.4), short).mul(float(1).sub(layers.x.mul(0.66))) : float(0.4)
    material.extra = { strand: { along, shift, tint: colour, wet: damp, shine } }
    return material
  }

  const top = field('top').toVar()
  const bottom = field('bottom').toVar()
  const grainUV = vec2(at.x.mul(0.84).sub(at.y.mul(0.54)), at.x.mul(0.54).add(at.y.mul(0.84))).toVar()
  const fuzz = texture(pics.noise, grainUV.mul(37)).toVar()

  if (stuff === 'shorts') {
    const close = smoothstep(7, 1.5, length(positionView)).toVar()
    const weave = texture(pics.noise, vec2(at.x.mul(47), at.y.mul(23))).toVar()
    const print = cloth(bottom.rgb, bottom.w, model, field('hat').rgb, vec2(at.x.mul(8), at.y.mul(4.6)) as Vec2)
    const band = smoothstep(0.075, 0.065, at.y)
    const hem = smoothstep(0.004, 0.0, abs(at.y.sub(0.955)).sub(0.002))
    const colour = mix(print, bottom.rgb.mul(0.8), band).mul(float(1).sub(hem.mul(0.35))).mul(weave.b.sub(0.5).mul(close).mul(0.08).add(1)).mul(mix(float(1), float(0.56), wet))
    material.colorNode = vec4(colour, 1)
    material.roughnessNode = mix(float(0.86), float(0.5), wet)
    material.specularIntensityNode = mix(float(0.24), float(0.42), wet)
    const drape = texture(pics.noise, vec2(at.x.mul(2.6).add(seed), at.y.mul(0.35).add(at.x.mul(0.5)))).rg.sub(0.5)
    material.normalNode = normalMap(vec3(drape.mul(smoothstep(0, 0.5, at.y).mul(0.7).add(0.25)).add(weave.rg.sub(0.5).mul(close.mul(0.1))).mul(0.5).add(0.5), 1) as never)
    material.aoNode = shade
    material.side = DoubleSide
    return material
  }

  // Skin, with whatever is painted or worn tight on it.
  const skin = field('skin').rgb
  const onHead = part.greaterThan(0.5)
  const headLayer = tones.chestLayer === undefined ? layers.y : float(tones.chestLayer)
  const wornLayer = tones.crowd ? build.w : layers.x
  const full = tones.crowd ? clamp(build.x) : float(0)
  const age = tones.crowd ? build.y : float(0)
  const sampled = pics.body
    ? select(onHead, look(pics.head!, at, headLayer), look(pics.body, at, layers.x))
    : look(pics.head!, at, headLayer)
  const soft = cover.z
  const blurred = pics.body && isArray(pics.body)
    ? (texture(pics.body, at).depth(int(layers.x.add(0.5))).bias(float(4.5)) as unknown as Vec4).rgb
    : tones.eyes && pics.body ? (texture(pics.body, at).bias(float(3.5)) as unknown as Vec4).rgb : sampled.rgb
  const raw = mix(sampled.rgb, blurred, soft.mul(tones.eyes ? 0.6 : 0.25).add(full.mul(0.5)).mul(select(onHead, float(0), float(1)))).toVar() as Vec3
  const detail = (pics.body
    ? select(onHead, look(pics.headDetail!, at, headLayer), look(pics.bodyDetail!, at, wornLayer))
    : look(pics.headDetail!, at, headLayer)).toVar() as unknown as Vec4
  const headTint = tones.chest ? skin.div(vec3(...(tones.chest as [number, number, number]))) : field('head').rgb
  const bodyTint = tones.body ? skin.div(vec3(...(tones.body as [number, number, number]))) : vec3(1)
  const hairy = detail.b.mul(select(onHead, float(1), float(0))).mul(float(1).sub(eye)).toVar()
  const hair = field('hair')
  const bare = raw.mul(select(onHead, headTint, bodyTint))
  const luma = dot(raw, LUMA)
  // The shade of a man's nape and ears is painted much like his hair, and must not take its colour.
  const up = model.y.sub(field('eyes').y)
  const neckOrEar = max(smoothstep(-0.05, -0.075, up), smoothstep(0.077, 0.082, abs(model.x)).mul(smoothstep(0.012, 0, up)))
  const scalp = tones.crowd ? float(1).sub(neckOrEar.mul(build.z)) : float(1)
  const dyed = mix(raw, hair.rgb.mul(clamp(luma, 0, age.mul(-0.13).add(0.2)).mul(age.mul(7).add(4)).add(age.mul(0.1))), hair.w.mul(smoothstep(0.3, 0.8, hairy)).mul(scalp))
  // Uneven blood and sun under the surface keeps large areas from looking like plastic.
  const mottling = texture(pics.noise, model.xy.add(model.zz.mul(vec2(0.65, -0.77))).mul(3.7).add(seed)).toVar()
  const blotch = mottling.a.sub(0.5).add(mottling.b.sub(0.5).mul(0.6))
  const flushed = bare.mul(vec3(1).add(vec3(0.1, -0.055, -0.09).mul(blotch).mul(age.mul(1.2).add(1))))
  const [hers, his] = (tones.collar ?? []).map((c) => vec3(...(c as [number, number, number])))
  let colour = mix(tones.eyes ? flushed : mix(flushed, hers && his ? skin.mul(mix(hers, his, build.z)) : skin, rim), dyed, hairy) as Vec3
  // The upper lid and lashes shade the top of the eye, which keeps it from staring.
  const { eyes, crowd } = tones
  const ball = (eyes || (crowd && !tones.builds)) && (Fn(() => {
    const seen = vec4(0, 0, 0, 1).toVar()
    If(eye.greaterThan(0.01), () => {
      const own = field('eyes')
      const [right, left] = eyes ? eyes.at.map((p) => vec3(p[0]!, p[1]!, p[2]!)) : [own.xyz, own.xyz.mul(vec3(-1, 1, 1))]
      const iris = eyes ? vec3(...eyes.iris) : mix(vec3(0.04, 0.017, 0.008), vec3(0.1, 0.15, 0.18), own.w)
      seen.assign(eyeball(right as Vec3, left as Vec3, iris as Vec3, model, pics.noise))
    })
    return seen
  })().toVar() as unknown as Vec4)
  colour = mix(colour, ball ? ball.rgb : raw.mul(0.62), eye) as Vec3

  // Firefox refuses to mix plain numbers in a shader.
  let fabric: Float = float(0).toVar()
  let folds: Float = float(1)
  // Fade out the fine ribs before a thread becomes narrower than a pixel.
  const ribs = () => {
    const thread = grainUV.x.mul(540).toVar()
    const visible = smoothstep(0.5, 0.24, abs(dFdx(thread)).add(abs(dFdy(thread))))
    return fuzz.b.mul(0.22).add(0.89).add(cos(thread.mul(6.283)).mul(visible).mul(0.065))
  }
  let creased: Vec2 | undefined
  /** How much of the body's own relief still shows. */
  let through: Float | undefined
  if (crowd && !tones.dressed) {
    const over = shirt(model, build.z, cover.y)
    // On a head, only the end of the neck can be under a shirt, not a pony tail.
    const covered = (pics.mask ? over.cover : over.cover.mul(smoothstep(0, 0.1, rim))).toVar()
    through = float(1).sub(covered.mul(0.85))
    const m = pics.mask ? (look(pics.mask as DataArrayTexture, at, build.w).toVar() as unknown as Vec4) : undefined
    const suit = m ? (smoothstep(0.35, 0.65, m.r).mul(select(onHead, float(0), float(1))) as Float) : float(0)
    const print = (piece: Vec4, spread?: Vec2) => cloth(piece.rgb, piece.w, model, field('hat').rgb, spread)
    fabric = max(suit, covered).toVar()
    const isTop = max(smoothstep(1.055, 1.075, model.y), covered)
    if (m) folds = mix(m.g.mul(1.275), float(1), covered)
    // A swim shirt pulls in long soft creases across the body.
    const pull = texture(pics.noise, vec2(model.x.add(model.z).mul(0.7).add(seed), model.y.mul(1.5).add(model.x.mul(0.8)))).toVar()
    creased = pull.rg.sub(0.5).mul(covered).mul(0.5) as unknown as Vec2
    const worn = mix(print(bottom), print(top, over.print), isTop).mul(folds).mul(ribs()).mul(float(1).sub(over.seam.mul(0.35))).mul(pull.b.sub(0.5).mul(covered).mul(0.16).add(1))
    colour = mix(colour, worn, fabric) as Vec3
  } else if (pics.mask) {
    const m = (isArray(pics.mask) ? look(pics.mask, at, wornLayer) : texture(pics.mask, at)).toVar() as unknown as Vec4
    const body = select(onHead, float(0), float(1))
    if (tones.dressed) {
      fabric = smoothstep(0.5, 0.85, max(m.r, m.g)).mul(body).toVar()
      const shadeBy = (mean: Float) => clamp(luma.div(max(mean, 0.02)), 0.25, 1.9)
      const worn = mix(raw, mix(top.rgb.mul(shadeBy(cover.x)), bottom.rgb.mul(shadeBy(cover.y)), m.g), bottom.w)
      colour = mix(colour, worn, fabric) as Vec3
    } else {
      if (tones.eyes) folds = mix(float(1), m.a.mul(1.275), step(0.01, m.a))
      const upper = smoothstep(1.055, 1.075, model.y)
      const long = mix(m.r, m.g, cover.x)
      fabric = clamp(max(long, m.b.mul(cover.y))).mul(body).toVar()
      const isTop = max(upper, m.b.mul(cover.y).mul(step01(long)))
      const plain = mix(cloth(bottom.rgb, bottom.w, model, field('hat').rgb), cloth(top.rgb, top.w, model, field('hat').rgb), isTop)
      const kept = clamp(luma.mul(3.2), 0.2, 2.2)
      const worn = mix(plain, plain.mul(kept), m.r.mul(smoothstep(4.5, 5, max(top.w, bottom.w))))
      const seam = smoothstep(0.5, 0.2, abs(fabric.sub(0.5)))
      colour = mix(colour, worn.mul(float(1).sub(seam.mul(tones.eyes ? 0.1 : 0.3))).mul(folds).mul(ribs()), smoothstep(0.3, 0.6, fabric)) as Vec3
      fabric = smoothstep(0.3, 0.6, fabric)
    }
  }
  if (tones.eyes) {
    const suit = neoprene(model, layers.y, abs(layers.z), step(layers.z, 0))
    colour = mix(colour, suit.colour.mul(fuzz.b.mul(0.14).add(0.93)), suit.cover) as Vec3
    fabric = max(fabric, suit.cover)
  }
  if (tones.warm || tones.eyes) {
    const own = outfit({ p: model, man, eye: brow, front }, wears, tones.eyes ? vec3(0.55, 0.06, 0.015) : top.rgb, bottom.rgb, pics.noise, seed)
    colour = mix(colour, own.colour, own.cover) as Vec3
    fabric = max(fabric, own.cover)
    creased = (creased ? creased.mul(float(1).sub(own.cover)).add(own.creases) : own.creases) as Vec2
    through = (through ?? float(1)).mul(float(1).sub(own.cover)) as Float
  }
  const isSkin = clamp(float(1).sub(fabric).sub(hairy).sub(eye)).toVar()
  const darker = mix(mix(float(0.48), float(0.56), fabric), float(0.72), isSkin)
  const final = max(colour.mul(mix(float(1), darker, wet)).mul(mix(vec3(0.68, 0.63, 0.6), vec3(1), smoothstep(0, 0.75, shade))), 0.001).toVar() as Vec3
  material.colorNode = vec4(final, 1)
  material.albedoNode = final

  const sunk = tones.eyes ? layers.x : float(0)
  const film = wet.mul(float(1).sub(sunk)).toVar()
  const near = smoothstep(5, 1, length(positionView))
  const drops = texture(pics.noise, at.mul(vec2(34, 29)).add(seed)).toVar()
  const bead = smoothstep(0.69, 0.765, drops.b).mul(film).mul(isSkin).mul(near).toVar()
  const pores = fuzz.rg.sub(0.5).mul(mix(float(0.09), float(0.045), wet)).mul(near)
  const firm = crowd && !tones.dressed ? mix(mix(float(0.8), float(0.55), soft).mul(float(1).sub(full.mul(0.6))).add(age.mul(0.35)), float(0.84), fabric) : mix(mix(float(0.7), float(0.84), fabric.mul(tones.dressed ? 0 : 1)), float(0.38), soft.mul(float(1).sub(fabric)))
  const flat = firm.mul(float(1).sub(eye)).mul(through ?? 1)
  // The pictures count up as up, while their coordinates run down.
  const lines = detail.rg.sub(0.5).mul(vec2(2, -2)).mul(flat).add(pores.mul(float(1).sub(eye))).add(drops.rg.sub(0.5).mul(bead.mul(1.2)))
  const bump = creased ? lines.add(creased) : lines
  material.normalNode = normalMap(vec3(bump.mul(0.5).add(0.5), 1) as never)
  const shine = tones.eyes ? detail.a : crowd ? clamp(detail.a.mul(2).sub(1)) : float(0.5)
  const dry = float(0.69).sub(shine.mul(0.12))
  const sheen = smoothstep(0.27, 0.73, fuzz.a).toVar()
  // Where a streak runs the film is whole and mirrors the sky.
  const slick = smoothstep(0.42, 0.66, runs).mul(0.5).add(sheen.mul(0.5)).toVar()
  const skinRough = mix(dry, float(0.42).sub(slick.mul(0.24)), film).sub(bead.mul(0.1))
  const clothRough = float(0.88).sub(wet.mul(0.34))
  material.roughnessNode = mix(mix(mix(skinRough, clothRough, fabric), mix(float(0.68), float(0.34), film), hairy), float(0.14), eye)
  const strength = mix(float(0.48), slick.mul(0.9).add(0.6), film).add(bead.mul(0.4))
  const specular = mix(mix(strength, wet.mul(0.2).add(0.22), fabric), film.mul(0.2).add(0.08), hairy)
  material.specularIntensityNode = mix(specular, ball ? ball.a : float(0.6), eye).mul(sunk.mul(-0.6).add(1)).mul(smoothstep(0.1, 0.7, shade))
  material.aoNode = shade
  if (tones.behind) {
    // A chest level with the eyes would only graze the view, as long slivers of skin.
    const trunk = step(abs(model.x), select(model.x.greaterThan(0), tones.behind.x, tones.behind.y)).mul(step(0.8, model.y)).mul(step(length(positionView), 0.5))
    material.maskNode = trunk.lessThan(0.5) as never
  }
  material.side = FrontSide
  material.extra = { flesh: isSkin, soft: normalViewGeometry as unknown as Vec3, ...(tones.eyes ? { thin: rim.mul(isSkin) as Float } : {}) }
  return material
}

/** A wet eyeball: veined white, a dark-rimmed iris of fine threads, and the shadow of the lid above it. Alpha is how lit it is. */
function eyeball(right: Vec3, left: Vec3, tone: Vec3, model: Vec3, noise: Texture): Vec4 {
  const side = model.x.sign()
  const from = model.sub(select(side.greaterThan(0), right, left)).toVar()
  const d = normalize(from).toVar()
  const ahead = normalize(vec3(side.mul(0.11), 0.005, -1))
  const r = length(d.sub(ahead)).mul(length(from)).div(0.0059).toVar()
  const a = atan(d.y.sub(ahead.y), d.x.sub(ahead.x))
  const threads = texture(noise, vec2(a.mul(1.6), r.mul(0.12))).level(float(0)).b
  const ring = smoothstep(1.02, 0.78, r)
  const inner = smoothstep(0.62, 0.4, r)
  // Light crosses the clear front of the eye and lands on the far side of the iris.
  const lit = mix(float(1.35), float(0.6), smoothstep(-0.005, 0.004, from.y))
  const coloured = mix(tone, tone.mul(vec3(1.5, 1.15, 0.75)), inner).mul(threads.mul(1.1).add(0.45)).mul(ring.mul(0.82).add(0.18)).mul(lit).mul(smoothstep(0.3, 0.38, r))
  const veins = smoothstep(0.62, 0.8, texture(noise, d.xy.mul(3)).level(float(0)).b).mul(0.16)
  const corner = smoothstep(0.35, 0.72, abs(d.x.sub(ahead.x)))
  const white = mix(vec3(0.5, 0.44, 0.4), vec3(0.42, 0.2, 0.16), corner.mul(0.55).add(veins))
  const open = smoothstep(0.0048, 0.0008, from.y).mul(0.72).add(0.28).toVar()
  const sides = smoothstep(0.85, 0.45, abs(d.x.sub(ahead.x))).mul(0.45).add(0.55)
  return vec4(mix(coloured, white, smoothstep(0.94, 1.06, r)).mul(open).mul(sides), open) as Vec4
}

const step01 = (v: Float) => float(1).sub(smoothstep(0.3, 0.6, v)) as unknown as Float
