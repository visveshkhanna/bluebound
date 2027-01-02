import type { Node, Texture } from 'three/webgpu'
import { abs, float, mix, smoothstep, texture, vec2, vec3 } from 'three/tsl'
import type { SiteInfo } from '../../site/site'

type Float = Node<'float'>
type Vec2 = Node<'vec2'>
type Vec3 = Node<'vec3'>
type Vec4 = Node<'vec4'>

/** What sets one rock apart from another. */
export interface Kind {
  /** Share of the bedding of laid-down ash and sand, 0 for rock that has only joints. */
  beds: number
  /** Share of the life that marks the tide on rock by the sea. */
  shells: number
}

export function kindOf({ land, reef, waters, polar }: Pick<SiteInfo, 'land' | 'reef' | 'waters' | 'polar'>): Kind {
  const fresh = !!waters?.body && waters.body !== 'sea'
  const hard = !!polar || reef.growth === 'granite' || land.pictures?.rock_face_03 === 'granite'
  return {
    beds: hard ? 0 : land.lava ? 0.4 : land.lush > 0.7 ? 0.6 : 1,
    shells: fresh || polar ? 0 : reef.growth === 'cold' ? 1 : 0.4,
  }
}

/** Height within the beds, which dip and sag a little. One unit is the whole run of layers before they repeat. */
export const level = (p: Vec3, broad: Vec4): Float => p.y.add(p.x.mul(0.11)).sub(p.z.mul(0.06)).add(broad.b.mul(3.4)).div(31)

/** Layers of rock of uneven thickness, and how they stand out. Their pictures are filtered, so they never shimmer from afar. */
export function layers(p: Vec3, broad: Vec4, noise: Texture, { beds }: Kind): { shade: Vec3; ledge: Float } {
  const at = texture(noise, vec2(p.x.add(p.z).div(260), level(p, broad))).toVar()
  const hard = smoothstep(0.36, 0.64, at.b).toVar()
  const group = smoothstep(0.38, 0.62, at.a)
  const shade = mix(vec3(0.82, 0.78, 0.74), vec3(1.2, 1.17, 1.12), hard).mul(mix(vec3(0.95, 0.88, 0.81), vec3(1.05, 1.06, 1.07), group))
  return { shade: mix(vec3(1), shade, beds), ledge: at.g.sub(0.5).mul(1.9 * beds + 0.3) }
}

/** Joints that run down a face and the streaks that water leaves below them. `along` is how far along the wall, in metres. */
export function joints(along: Float, y: Float, broad: Vec4, noise: Texture, away: Float): { shade: Float; slope: Float } {
  const at = texture(noise, vec2(along.div(19).add(broad.b.mul(0.13)), y.div(83).add(broad.a.mul(0.05)))).toVar()
  const near = smoothstep(95, 25, away)
  // Only where the noise changes along the wall, or a crack would close into a ring.
  const upright = smoothstep(0.1, 0.24, abs(at.r.sub(0.5)))
  const crack = smoothstep(0.022, 0.004, abs(at.b.sub(0.47))).mul(upright).mul(near)
  const streak = smoothstep(0.44, 0.66, at.a)
  return { shade: crack.mul(0.5).oneMinus().mul(streak.mul(-0.24).add(1.12)), slope: at.r.sub(0.5).mul(1.3) }
}

/**
 * What the sea does to rock: a dark crust in the splash, pale shells between the tides and weed below.
 * `y` is height above the middle of the tide and `at` a place on the face in metres.
 */
export function shoreline(stone: Vec3, y: Float, at: Vec2, fine: Vec4, broad: Vec4, noise: Texture, { shells }: Kind, away: Float): Vec3 {
  if (!shells) return stone
  const h = y.add(fine.b.add(broad.a).sub(1).mul(1.5)).toVar()
  const spots = texture(noise, at.mul(3.4)).toVar()
  const crust = smoothstep(0.1, 0.5, h).mul(smoothstep(2.5, 1.1, h.add(spots.a.sub(0.5).mul(1.4))))
  const dark = mix(stone, stone.mul(vec3(0.3, 0.31, 0.32)), crust.mul(0.82))
  // Single shells are lost in the distance, and only their mean paleness stays.
  const close = smoothstep(16, 5, away)
  const shell = mix(float(0.34), smoothstep(0.53, 0.62, spots.b), close).mul(smoothstep(-0.25, 0.1, h)).mul(smoothstep(0.95, 0.5, h))
  const pale = mix(dark, stone.mul(0.6).add(vec3(0.21, 0.2, 0.175)), shell.mul(shells * 0.6 + 0.2))
  const weed = smoothstep(0.22, -0.2, h.add(spots.a.sub(0.5).mul(0.7)))
  return mix(pale, mix(vec3(0.075, 0.07, 0.022), vec3(0.17, 0.12, 0.04), spots.b), weed.mul(0.45 + 0.35 * shells))
}
