import {
  CustomBlending, DoubleSide, FrontSide, MaxEquation, MeshPhysicalNodeMaterial, OneFactor, PhysicalLightingModel, ZeroFactor, type DataArrayTexture, type LightingModelDirectInput, type Node, type NodeBuilder, type Texture,
} from 'three/webgpu'
import {
  abs, attribute, cameraViewMatrix, clamp, cos, dFdx, dFdy, dot, float, floor, Fn, fract, int, ivec2, length, max, mix,
  normalize, normalLocal, normalMap, normalView, normalGeometry, normalViewGeometry, positionGeometry, positionView, positionViewDirection, pow, select, sin, smoothstep,
  texture, textureLoad, transformNormalToView, uv, varying, varyingProperty, vec2, vec3, vec4, atan,
} from 'three/tsl'
import { FIELD, FIRST_BONE, type Field, type Table } from './table'

/** What a mesh is made of. `skin` covers bodies and heads with any painted clothes. */
export type Stuff = 'skin' | 'cards' | 'hair' | 'shorts'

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
}

type Float = Node<'float'>
type Vec2 = Node<'vec2'>
type Vec3 = Node<'vec3'>
type Vec4 = Node<'vec4'>

const LUMA = vec3(0.3, 0.59, 0.11)

interface Extra {
  /** 1 where light enters and spreads under the surface. */
  flesh?: Float
  soft?: Vec3
  strand?: { along: Vec3; shift: Float; tint: Vec3; wet: Float; shine: number }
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
    const { flesh, soft, strand } = this.extra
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
      const around = clamp(facing.mul(0.6).add(0.4)).toVar()
      const through = pow(max(0, dot(view.negate(), lightDirection)), 4).mul(0.55)
      const diffuse = reflectedLight.directDiffuse as unknown as { addAssign(v: Vec3): void }
      const specular = reflectedLight.directSpecular as unknown as { addAssign(v: Vec3): void }
      const lit = lightColor.mul(0.318)
      diffuse.addAssign(lit.mul(tint).mul(around.mul(around).mul(0.9).add(through)))
      const gloss = mix(float(0.07 * shine), float(0.4 * shine), wet)
      const first = streak(shift.sub(0.12), mix(float(70), float(160), wet)).mul(gloss)
      const second = streak(shift.add(0.14), float(14)).mul(0.75 * shine)
      specular.addAssign(lit.mul(vec3(1).mul(first).add(tint.mul(second).mul(1.6))).mul(smoothstep(-0.2, 0.4, facing)))
      return
    }
    if (flesh && soft) {
      const diffuse = reflectedLight.directDiffuse as unknown as { addAssign(v: Vec3): void }
      const spread = vec3(0.17, 0.11, 0.08).mul(flesh)
      const bend = mix(normalView, soft, vec3(0.75, 0.45, 0.25).mul(flesh).x)
      const facing = vec3(dot(bend, lightDirection), dot(mix(normalView, soft, flesh.mul(0.4)), lightDirection), dot(normalView, lightDirection))
      const wrapped = clamp(facing.add(spread).div(spread.add(1)))
      const plain = clamp(dot(normalView, lightDirection))
      // Only the light that plain shading misses, since the rest is added below.
      diffuse.addAssign(max(wrapped.mul(wrapped.mul(0.25).add(0.75)).sub(plain), 0).mul(lightColor).mul(this.albedo).mul(0.318))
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
function place(table: Table, grow?: (p: Vec3, n: Vec3) => Vec3, strand?: Vec3): Vec3 {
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

/** A printed hibiscus and leaf pattern, repeating across cloth. */
function aloha(at: Vec2): Float {
  return Fn(() => {
    const cell = floor(at)
    const turn = fract(sin(dot(cell, vec2(127.1, 311.7))).mul(43758.5)).toVar()
    const p = fract(at).sub(0.5).add(vec2(turn.sub(0.5), fract(turn.mul(7)).sub(0.5)).mul(0.25)).toVar()
    const r = length(p).toVar()
    const a = atan(p.y, p.x).add(turn.mul(6.28)).toVar()
    const petal = float(0.25).add(cos(a.mul(5)).mul(0.1)).add(cos(a.mul(25)).mul(0.008))
    const flower = smoothstep(petal.add(0.02), petal.sub(0.02), r)
    const heart = smoothstep(0.05, 0.07, r)
    const leafs = smoothstep(0.03, 0, abs(sin(a.mul(2.5))).mul(0.12).sub(float(0.46).sub(r).mul(0.4))).mul(smoothstep(0.48, 0.44, r)).mul(0.45)
    return max(flower.mul(heart.mul(0.75).add(0.25)), leafs.mul(float(1).sub(flower)))
  })() as unknown as Float
}

/** 0 plain, 1 stripes, 2 flowers, 3 dark side panels, 4 fading from top to bottom, 5 as painted. */
function cloth(colour: Vec3, kind: Float, at: Vec3, accent: Vec3): Vec3 {
  const round = vec2(atan(at.x, at.z.negate()).mul(2.3), at.y.mul(11))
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
  const eye = varying(marks.y) as unknown as Float
  const shade = varying(marks.z) as unknown as Float
  const rim = varying(marks.w) as unknown as Float
  const at = uv()
  const model = varying(positionGeometry.mul(1.2).add(vec3(0, 0.95, 0))) as unknown as Vec3
  const cover = field('cover').toVar()
  const bodyWet = field('skin').w
  const wet = smoothstep(0.04, -0.04, model.y.sub(cover.w)).mul(bodyWet).toVar()
  const layers = field('layers').toVar()
  const seed = layers.w
  const strand = varyingProperty('vec3', 'vStrand') as unknown as Vec3
  material.positionNode = place(table, stuff === 'hair' ? (p, n) => {
    // Wet hair clings together in thinner locks.
    const held = smoothstep(0.1, 0.4, uv().y).mul(field('skin').w).mul(field('hat').w)
    return p.sub(n.mul(held.mul(0.008))) as Vec3
  } : undefined, stuff === 'hair' ? strand : undefined)

  if (stuff === 'hair' || stuff === 'cards') {
    const hair = field('hair')
    const s = (stuff === 'hair' ? texture(pics.strands!, at) : look(pics.head!, at, layers.z)).toVar() as unknown as Vec4
    const grain = texture(pics.noise, at.mul(vec2(3, 0.7))).b
    const damp = stuff === 'hair' ? bodyWet.mul(field('hat').w) : bodyWet.mul(smoothstep(1.5, 1.6, cover.w))
    const painted = stuff === 'cards' ? s.rgb : vec3(1)
    const shadeOf = stuff === 'hair' ? mix(float(0.3), float(1.3), s.r).mul(rim.mul(0.6).add(0.72)).mul(mix(float(0.55), float(1.12), smoothstep(0, 0.9, at.y))) : mix(float(0.8), float(1.1), grain)
    const base = (stuff === 'hair' ? hair.rgb : mix(painted, hair.rgb.mul(dot(painted, LUMA)).mul(4), hair.w)) as Vec3
    // Sun-lightened ends.
    const ends = stuff === 'hair' ? mix(vec3(1), vec3(1.5, 1.3, 1.1), smoothstep(0.35, 1, at.y).mul(s.g)) : vec3(1)
    const colour = base.mul(ends).mul(shadeOf).mul(mix(float(1), float(0.45), damp)).mul(stuff === 'hair' ? shade.mul(0.75).add(0.25) : shade.mul(0.4).add(0.6)) as Vec3
    material.colorNode = vec4(colour, s.a)
    material.roughnessNode = mix(float(0.62), float(0.3), damp)
    material.specularIntensityNode = float(stuff === 'hair' ? 0.1 : 0.03)
    material.aoNode = shade
    material.alphaTest = 0.42
    material.alphaToCoverage = true
    // Alpha is how much of each pixel a lock covers. In the picture it must read as height above
    // the water instead, so the larger of the two is kept, which is above it.
    material.blending = CustomBlending
    material.blendSrc = OneFactor
    material.blendDst = ZeroFactor
    material.blendSrcAlpha = OneFactor
    material.blendDstAlpha = OneFactor
    material.blendEquationAlpha = MaxEquation
    material.side = DoubleSide
    const px = dFdx(positionView), py = dFdy(positionView), ux = dFdx(at), uy = dFdy(at)
    const along = stuff === 'hair' ? normalize(strand) : normalize(py.mul(ux.x).sub(px.mul(uy.x)).mul(select(ux.x.mul(uy.y).sub(ux.y.mul(uy.x)).greaterThan(0), float(1), float(-1))).add(vec3(0, 1e-6, 0)))
    material.extra = { strand: { along, shift: stuff === 'hair' ? s.g.sub(0.5).mul(0.22) : dot(painted, LUMA).sqrt().add(grain.mul(0.5)).sub(0.55).mul(0.7), tint: colour, wet: damp, shine: stuff === 'hair' ? 1 : 0.4 } }
    return material
  }

  const top = field('top').toVar()
  const bottom = field('bottom').toVar()
  const fuzz = texture(pics.noise, at.mul(23)).toVar()

  if (stuff === 'shorts') {
    const weave = texture(pics.noise, vec2(at.x.mul(31), at.y.mul(9))).toVar()
    const print = cloth(bottom.rgb, bottom.w, model, field('hat').rgb)
    const band = smoothstep(0.075, 0.065, at.y)
    const hem = smoothstep(0.004, 0.0, abs(at.y.sub(0.955)).sub(0.002))
    const colour = mix(print, bottom.rgb.mul(0.55), band).mul(float(1).sub(hem.mul(0.35))).mul(weave.b.mul(0.16).add(0.92)).mul(mix(float(1), float(0.5), wet))
    material.colorNode = vec4(colour, 1)
    material.roughnessNode = mix(float(0.82), float(0.35), wet)
    material.normalNode = normalize(normalView.add(transformNormalToView(vec3(weave.rg.sub(0.5).mul(0.3), 0))))
    material.aoNode = shade
    material.side = DoubleSide
    return material
  }

  // Skin, with whatever is painted or worn tight on it.
  const skin = field('skin').rgb
  const onHead = part.greaterThan(0.5)
  const headLayer = tones.chestLayer === undefined ? layers.y : float(tones.chestLayer)
  const sampled = pics.body
    ? select(onHead, look(pics.head!, at, headLayer), look(pics.body, at, layers.x))
    : look(pics.head!, at, headLayer)
  const soft = cover.z
  const blurred = pics.body && isArray(pics.body)
    ? (texture(pics.body, at).depth(int(layers.x.add(0.5))).bias(float(4.5)) as unknown as Vec4).rgb
    : sampled.rgb
  const raw = mix(sampled.rgb, blurred, soft.mul(select(onHead, float(0), float(0.8)))).toVar() as Vec3
  const detail = (pics.body
    ? select(onHead, look(pics.headDetail!, at, headLayer), look(pics.bodyDetail!, at, layers.x))
    : look(pics.headDetail!, at, headLayer)).toVar() as unknown as Vec4
  const headTint = tones.chest ? skin.div(vec3(...(tones.chest as [number, number, number]))) : field('head').rgb
  const bodyTint = tones.body ? skin.div(vec3(...(tones.body as [number, number, number]))) : vec3(1)
  const hairy = detail.b.mul(select(onHead, float(1), float(0))).mul(float(1).sub(eye)).toVar()
  const hair = field('hair')
  const bare = raw.mul(select(onHead, headTint, bodyTint))
  const luma = dot(raw, LUMA)
  const dyed = mix(raw, hair.rgb.mul(clamp(luma, 0, 0.2)).mul(4), hair.w)
  // Uneven blood and sun under the surface keeps large areas from looking like plastic.
  const blotch = texture(pics.noise, model.xy.add(model.zz).mul(2.3).add(seed)).a.sub(0.5)
  const flushed = bare.mul(vec3(1).add(vec3(0.03, -0.01, -0.02).mul(blotch).mul(2)))
  let colour = mix(mix(flushed, skin, rim), dyed, hairy) as Vec3
  colour = mix(colour, raw.mul(0.82), eye) as Vec3

  let fabric: Float = float(0)
  if (pics.mask) {
    const m = (isArray(pics.mask) ? look(pics.mask, at, layers.x) : texture(pics.mask, at)).toVar() as unknown as Vec4
    const body = select(onHead, float(0), float(1))
    if (tones.dressed) {
      fabric = max(m.r, m.g).mul(body).toVar()
      const shadeBy = (mean: Float) => clamp(luma.div(max(mean, 0.02)), 0.25, 1.9)
      const worn = mix(raw, mix(top.rgb.mul(shadeBy(cover.x)), bottom.rgb.mul(shadeBy(cover.y)), m.g), bottom.w)
      colour = mix(colour, worn, fabric) as Vec3
    } else {
      const upper = smoothstep(1.0, 1.02, model.y)
      const long = mix(m.r, m.g, cover.x)
      fabric = clamp(max(long, m.b.mul(cover.y))).mul(body).toVar()
      const isTop = max(upper, m.b.mul(cover.y).mul(step01(long)))
      const plain = mix(cloth(bottom.rgb, bottom.w, model, field('hat').rgb), cloth(top.rgb, top.w, model, field('hat').rgb), isTop)
      const kept = clamp(luma.mul(3.2), 0.2, 2.2)
      const worn = mix(plain, plain.mul(kept), m.r.mul(smoothstep(4.5, 5, max(top.w, bottom.w))))
      const seam = smoothstep(0.5, 0.2, abs(fabric.sub(0.5)))
      colour = mix(colour, worn.mul(float(1).sub(seam.mul(0.3))).mul(fuzz.b.mul(0.16).add(0.9)), smoothstep(0.3, 0.6, fabric)) as Vec3
      fabric = smoothstep(0.3, 0.6, fabric)
    }
  }
  const isSkin = clamp(float(1).sub(fabric).sub(hairy).sub(eye)).toVar()
  const darker = mix(mix(float(0.55), float(0.5), fabric), float(0.86), isSkin)
  const final = max(colour.mul(mix(float(1), darker, wet)).mul(mix(vec3(0.68, 0.63, 0.6), vec3(1), smoothstep(0, 0.75, shade))), 0.001).toVar() as Vec3
  material.colorNode = vec4(final, 1)
  material.albedoNode = final

  // Fine pores near by, drops of water when wet.
  const away = smoothstep(7, 2, length(positionView))
  const drops = texture(pics.noise, at.mul(9)).toVar()
  const bead = smoothstep(0.6, 0.72, drops.b).mul(wet).mul(isSkin)
  const pores = fuzz.rg.sub(0.5).mul(mix(float(0.09), float(0.04), wet)).mul(away)
  const flat = mix(float(0.85), float(0.35), max(soft, fabric.mul(tones.dressed ? 0 : 1)))
  const bump = detail.rg.sub(0.5).mul(2).mul(flat).add(pores.mul(float(1).sub(eye))).add(drops.rg.sub(0.5).mul(bead.mul(0.8)))
  const mapped = normalMap(vec3(bump.mul(0.5).add(0.5), 1) as never) as unknown as Vec3
  material.normalNode = mapped
  const oily = smoothstep(0.35, 0.7, fuzz.a).mul(0.08)
  const skinRough = mix(float(0.5).sub(oily), float(0.24), wet)
  material.roughnessNode = mix(mix(mix(skinRough, float(0.8).sub(wet.mul(0.45)), fabric), mix(float(0.62), float(0.3), wet), hairy), float(0.06), eye)
  material.specularIntensityNode = mix(float(0.75), float(1), max(wet, eye)).mul(smoothstep(0.1, 0.7, shade)).mul(float(1).sub(hairy.mul(0.92)))
  material.aoNode = shade
  material.side = FrontSide
  material.extra = { flesh: isSkin, soft: normalViewGeometry as unknown as Vec3 }
  return material
}

const step01 = (v: Float) => float(1).sub(smoothstep(0.3, 0.6, v)) as unknown as Float
