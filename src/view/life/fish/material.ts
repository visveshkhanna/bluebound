import { CustomBlending, DoubleSide, MeshPhongNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, ZeroFactor, type DataArrayTexture, type DataTexture, type Node } from 'three/webgpu'
import { attribute, cameraPosition, cos, cross, dot, float, Fn, int, ivec2, max, mix, normalize, positionWorld, pow, select, sin, smoothstep, sqrt, texture, textureLoad, transformNormalToView, varyingProperty, vec3, vec4, vertexIndex } from 'three/tsl'
import { PIVOT } from '../../../life/fish/shoals'
import { EYE, PAIR, SIDE, TAIL, TEXELS } from './shape'

type Float = Node<'float'>
type Vec3 = Node<'vec3'>
type Vec4 = Node<'vec4'>

/** Cover at which a texel counts as solid. What is thinner is laid over the picture afterwards. */
const SOLID = 0.96

/**
 * `solid` draws the body and whatever of the fins hides what is behind it, and `thin` the rest.
 * `far` draws everything as solid.
 */
export function fishMaterial(table: DataTexture, pictures: DataArrayTexture, pass: 'solid' | 'thin' | 'far'): MeshPhongNodeMaterial {
  const material = new MeshPhongNodeMaterial({ side: DoubleSide })
  const facing = varyingProperty('vec4', 'fishFacing')
  const at = varyingProperty('vec4', 'fishAt')

  material.positionNode = Fn(() => {
    const place = attribute('place', 'vec4') as unknown as Vec4
    const lie = attribute('lie', 'vec4') as unknown as Vec4
    const stroke = attribute('stroke', 'vec4') as unknown as Vec4
    const look = attribute('look', 'vec4') as unknown as Vec4
    const row = int(look.x.add(0.5)).toVar()
    const load = (n: number) => textureLoad(table, ivec2(int(vertexIndex), row.mul(TEXELS).add(n))) as unknown as Vec4
    const first = load(0).toVar()
    const second = load(1).toVar()
    const third = load(2).toVar()
    const part = first.w
    const fins = look.z
    const supple = look.w
    const side = third.w
    const p = first.xyz.toVar()
    const n = vec3(second.xyz).toVar()
    const isBody = part.lessThan(0.5).or(part.greaterThan(EYE - 0.5))

    const spread = select(part.greaterThan(PAIR - 0.5), mix(float(0.2), float(1), fins), select(part.greaterThan(TAIL - 0.5), mix(float(0.84), float(1.03), fins), mix(float(0.5), float(1), fins)))
    const swing = mix(float(0.1), mix(float(0.55), float(0.62), sin(stroke.z)), smoothstep(0.02, 0.5, stroke.w))
    const sweep = swing.add(sin(stroke.z).mul(0.42).mul(stroke.w)).add(second.w.mul(cos(stroke.z)).mul(-0.3).mul(stroke.w))
    const open = mix(float(0.42), float(0.95), smoothstep(0.05, 0.6, stroke.w))
    const back = vec3(cos(sweep).mul(0.94), float(-0.3), sin(sweep).mul(side)).toVar()
    const twist = cos(stroke.z).mul(0.45).mul(stroke.w)
    const up = normalize(vec3(float(0.3).add(twist.mul(sin(sweep))), float(1), twist.mul(cos(sweep)).mul(side).negate())).toVar()
    const isSide = part.greaterThan(SIDE - 0.5).and(part.lessThan(SIDE + 0.5))
    const sideFin = back.mul(second.x).add(up.mul(second.y).mul(open))
    const flutter = sin(stroke.z.mul(1.7).add(p.x.mul(17))).mul(0.006).mul(second.w).mul(fins)
    p.addAssign(select(isBody, vec3(0), select(isSide, sideFin, second.xyz.mul(spread).add(vec3(0, 0, flutter)))))
    // The sides of a body already carry light from above in their photographs, so its relief is eased.
    n.assign(select(isBody, normalize(n.mul(vec3(1, 0.62, 1))), select(isSide, normalize(cross(back, up)), vec3(0, 0, 1))))

    // The swimming wave grows towards the tail. Tips of the tail fin trail behind its middle.
    const beat = stroke.y
    const late = select(part.greaterThan(TAIL - 0.5).and(part.lessThan(TAIL + 0.5)), second.w.mul(0.55), float(0))
    const sway = (s: Float) => {
      const stiff = pow(max(s.sub(0.34), 0).div(0.66), 1.8).mul(0.12)
      const loose = s.mul(s).mul(0.1).add(0.014)
      const wave = sin(stroke.x.sub(s.mul(mix(float(3.2), float(6), supple))).sub(late))
      const turned = s.sub(PIVOT)
      return wave.mul(mix(stiff, loose, supple)).mul(beat).add(turned.mul(turned).mul(lie.w).mul(0.62))
    }
    const s = p.x.toVar()
    const slope = sway(s.add(0.02)).sub(sway(s.sub(0.02))).div(0.04).toVar()
    const c = float(1).div(sqrt(slope.mul(slope).add(1))).toVar()
    const d = slope.mul(c).toVar()
    const bent = vec3(s.sub(PIVOT).sub(p.z.mul(d)), p.y, sway(s).add(p.z.mul(c))).mul(place.w).toVar()
    const leant = vec3(n.x.mul(c).sub(n.z.mul(d)), n.y, n.x.mul(d).add(n.z.mul(c))).toVar()

    const sines = sin(lie.xyz).toVar()
    const cosines = cos(lie.xyz).toVar()
    const turn = (v: Vec3) => {
      const rolled = vec3(v.x, v.y.mul(cosines.z).sub(v.z.mul(sines.z)), v.z.mul(cosines.z).add(v.y.mul(sines.z))).toVar()
      const x = rolled.x.mul(cosines.y).add(rolled.y.mul(sines.y)).toVar()
      const y = rolled.y.mul(cosines.y).sub(rolled.x.mul(sines.y)).toVar()
      return vec3(x.mul(sines.x).sub(rolled.z.mul(cosines.x)), y, x.mul(cosines.x).add(rolled.z.mul(sines.x)))
    }
    // The tint comes along with the normal.
    facing.assign(vec4(turn(leant), look.y))
    at.assign(vec4(third.xy, select(third.z.greaterThan(0.5), float(row), float(pictures.image.depth - 1)), part))
    return turn(bent).add(place.xyz)
  })() as unknown as Node<'vec3'>

  const sample = texture(pictures, at.xy).depth(int(at.z.add(0.5))) as unknown as Vec4
  const colour = sample.toVar()
  const shade = mix(vec3(0.86, 0.87, 0.9), vec3(1.1, 1.08, 1.03), facing.w)
  material.colorNode = colour.rgb.mul(shade)
  const eye = at.w.greaterThan(EYE - 0.2)
  const isBody = at.w.lessThan(0.2).or(eye)
  // A fin is lit alike from both sides, much as the flank it grows from.
  const normal = normalize(facing.xyz)
  const view = normalize(cameraPosition.sub(positionWorld))
  const towards = select(dot(normal, view).lessThan(0), normal.negate(), normal)
  material.normalNode = transformNormalToView(select(isBody, normalize(normal.add(view.mul(0.55))), normalize(towards.add(vec3(0, 0.22, 0)))))
  // Skin under water hardly shines, for water and skin bend light alike.
  material.specularNode = select(eye, vec3(0.5), vec3(0.035))
  material.shininessNode = select(eye, float(160), float(22))
  material.opacityNode = colour.a
  if (pass === 'thin') {
    material.transparent = true
    material.depthWrite = false
    // The alpha beneath says how deep things lie, for the water surface to read.
    material.blending = CustomBlending
    material.blendSrc = SrcAlphaFactor
    material.blendDst = OneMinusSrcAlphaFactor
    material.blendSrcAlpha = ZeroFactor
    material.blendDstAlpha = OneFactor
    material.maskNode = colour.a.lessThan(SOLID).and(colour.a.greaterThan(0.02))
  } else material.maskNode = colour.a.greaterThan(pass === 'far' ? 0.4 : SOLID)
  return material
}
