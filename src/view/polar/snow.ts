import type { Node, Texture } from 'three/webgpu'
import { abs, cameraPosition, clamp, dot, float, floor, fract, max, mix, sin, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl'
import type { PolarPlan } from '../../site/polar'

type F = Node<'float'>
type V2 = Node<'vec2'>
type V3 = Node<'vec3'>
type V4 = Node<'vec4'>

/** Height of a line that runs from west to east, given by its corners. */
function along(x: F, line: readonly (readonly [number, number])[]): F {
  let z: F = float(line[0]![1])
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1]!, [c, d] = line[i]!
    z = z.add(clamp(x.sub(a).div(c - a), 0, 1).mul(d - b)) as F
  }
  return z
}

/** Metres from a trodden way. */
export function besideWay(p: V2, way: readonly (readonly [number, number])[]): F {
  let near: F = float(1e3)
  for (let i = 1; i < way.length; i++) {
    const [a, b] = way[i - 1]!, [c, d] = way[i]!
    const u = c - a, v = d - b
    const from = p.sub(vec2(a, b))
    const t = clamp(dot(from, vec2(u, v)).div(u * u + v * v), 0, 1)
    near = near.min(from.sub(vec2(u, v).mul(t)).length()) as F
  }
  return near
}

/** How much a face looks north or south rather than east or west. */
const facing = (tilt: V2): F => smoothstep(0.35, 0.65, abs(tilt.x).div(max(abs(tilt.x).add(abs(tilt.y)), 0.01))) as F

/** A picture laid on a steep face. Both ways of laying it are read, as sliding from one to the other would smear it into rings. */
function onFace(noise: Texture, p: V2, turn: F, lay: (side: F) => V2): V4 {
  return mix(texture(noise, lay(p.x as F)), texture(noise, lay(p.y as F)), turn).toVar() as unknown as V4
}

/** Gullies that run down a mountain face, which hold snow. */
function wallish(p: V2, y: F, turn: F, noise: Texture): F {
  const wide = onFace(noise, p, turn, (side) => vec2(side.div(210), y.div(900)))
  const tight = onFace(noise, p, turn, (side) => vec2(side.div(61).add(y.div(160)), y.div(330)))
  return wide.b.mul(0.5).add(tight.a.mul(0.5)) as F
}

/** Blue of old ice, by how much of the light has come through it. */
export const ICE = { pale: [0.68, 0.83, 0.9], blue: [0.19, 0.52, 0.72], deep: [0.035, 0.22, 0.42] } as const

/** Snow as it is at arm's length: old grains, a thin crust that has broken in plates, and crystals that catch the sun as one moves. */
export function crust(noise: Texture, p: V2, away: F): { bump: V2; shade: F; spark: F } {
  const look = (at: V2) => texture(noise, at).toVar() as unknown as V4
  const turned = (size: number) => vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6))).div(size) as V2
  const cups = look(turned(3.3)), lumps = look(p.div(0.71) as V2), grain = look(turned(0.117))
  const near = smoothstep(26, 5, away).toVar(), close = smoothstep(11, 2, away).toVar(), closest = smoothstep(4.5, 1, away).toVar()
  const plate = smoothstep(0.47, 0.5, cups.b.mul(0.62).add(lumps.a.mul(0.38))).toVar()
  const bump = cups.rg.sub(0.5).mul(near.mul(0.75)).add(lumps.rg.sub(0.5).mul(close.mul(mix(float(1.05), float(0.5), plate)))).add(grain.rg.sub(0.5).mul(closest.mul(1.1))) as V2
  const shade = float(1).sub(near.mul(plate.oneMinus()).mul(0.05)).add(lumps.b.sub(0.5).mul(close).mul(0.2)).add(grain.b.sub(0.5).mul(closest).mul(0.34)) as F
  const glint = (size: number, far: number) => {
    const cell = p.div(size), id = floor(cell)
    const luck = fract(sin(dot(id, vec2(12.99, 78.23))).mul(43758.5))
    // Each crystal faces its own way, so it lights up and goes out as the eye passes.
    const faces = fract(luck.mul(57).add(dot(cameraPosition.xz.sub(p), vec2(0.83, 0.61))).add(cameraPosition.y))
    return smoothstep(0.34, 0.12, fract(cell).sub(0.5).length()).mul(smoothstep(0.93, 0.97, luck)).mul(smoothstep(0.55, 0.9, faces)).mul(smoothstep(far, far * 0.35, away))
  }
  return { bump, shade, spark: glint(0.0042, 3.2).add(glint(0.011, 9).mul(0.7)) as F }
}

interface Lie {
  p: V2
  y: F
  up: F
  tilt: V2
  fine: V4
  broad: V4
  grain: F
  baked: V4
  away: F
  noise: Texture
}

/** Snow over the land of a polar place, and the broken blue ice of its glacier. */
export function snowfield(plan: PolarPlan, from: number, { p, y, up, tilt, fine, broad, grain, baked, away, noise }: Lie) {
  const turn = facing(tilt).toVar() as unknown as F
  // High up, whatever is too steep for snow is rock.
  const low = smoothstep(95, 50, y.add(broad.b.mul(30)))
  const glacier = smoothstep(4, -14, p.y.sub(along(p.x, plan.glacier)).add(broad.b.sub(0.5).mul(26))).toVar()
  const vast = texture(noise, vec2(p.x.mul(0.83).add(p.y.mul(0.56)), p.y.mul(0.83).sub(p.x.mul(0.56))).div(337)).toVar() as unknown as V4
  // Wind and sun clear the rises and the sides first.
  const near = smoothstep(from, from + 2.6, y.add(grain.mul(2.4)).add(broad.a.sub(0.5).mul(3)))
  const lies = smoothstep(0.66, 0.8, up.add(grain.mul(0.1)).add(vast.b.sub(0.5).mul(0.14)).sub(baked.b.mul(0.22)))
  let bare: F = float(0)
  for (const n of plan.colony.nests) {
    bare = max(bare, smoothstep(n.r * 1.25, n.r * 0.55, p.sub(vec2(n.x, n.z)).length().add(broad.b.sub(0.5).mul(n.r)).add(fine.a.sub(0.5).mul(5)))) as F
  }
  bare = bare.toVar()
  const snow = near.mul(mix(smoothstep(0.58, 0.7, up.add(wallish(p, y, turn, noise).sub(0.5).mul(0.42))), lies, low.max(smoothstep(300, 60, away)))).mul(bare.mul(smoothstep(0.42, 0.6, broad.a.mul(0.6).add(fine.b.mul(0.4)).add(0.02))).oneMinus()).toVar()
  const cover = max(snow, glacier.mul(low)).toVar()

  // Blown snow lies in low, sharp ridges.
  const wind = texture(noise, vec2(p.x.mul(0.5).add(p.y.mul(0.17)), p.y.mul(1.5).sub(p.x.mul(0.5))).div(21)).toVar() as unknown as V4
  const ridges = wind.b.sub(0.5).mul(smoothstep(160, 20, away))
  const white = mix(vec3(0.79, 0.86, 0.95), vec3(0.93, 0.945, 0.96), smoothstep(0.3, 0.7, broad.a.mul(0.5).add(vast.a.mul(0.5)))).mul(ridges.mul(0.1).add(1)) as V3
  const skin = crust(noise, p, away)
  const snowy = white.mul(skin.shade).add(skin.spark.mul(0.6)).toVar()

  // Penguins keep to their own worn way, and stain it and the ground about their nests.
  const way = besideWay(p, plan.colony.way).add(fine.a.sub(0.5).mul(1.1)).toVar()
  const trodden = smoothstep(1, 0.35, way).mul(smoothstep(0.9, 1.4, y))
  const guano = max(trodden.mul(0.75), bare.mul(smoothstep(0.36, 0.64, fine.b.mul(0.6).add(broad.b.mul(0.4)))).mul(0.8)).toVar()
  snowy.assign(mix(snowy, vec3(0.5, 0.33, 0.26).mul(fine.a.mul(0.5).add(0.75)).mul(skin.shade), guano))

  // Faces of ice, seen side on: yearly layers, runnels, and the blue of cracks that hold their light.
  const broadly = onFace(noise, p, turn, (side) => vec2(side.div(53).add(y.div(190)), y.div(87)))
  const wall = mix(onFace(noise, p, turn, (side) => vec2(side.div(9), y.div(23)).add(broadly.rg.mul(0.5))), broadly, 0.38).toVar() as unknown as V4
  // Too small to see from afar, where it would only repeat.
  const flakes = mix(vec4(0.5), onFace(noise, p, turn, (side) => vec2(side.div(3.7).add(y.div(11)), y.div(4.3)).add(wall.ba.mul(0.9))), smoothstep(130, 25, away)).toVar() as V4
  const layers = sin(y.mul(1.9).add(broadly.b.mul(9)).add(wall.b.mul(4))).mul(0.5).add(0.5)
  const open = smoothstep(0.62, 0.3, baked.a).toVar()
  const sheer = smoothstep(0.86, 0.62, up.add(grain.mul(0.06))).mul(glacier).mul(low).toVar()
  const blue = clamp(open.mul(0.7).add(smoothstep(0.42, 0.72, wall.a.add(flakes.b.mul(0.35)).sub(0.14)).mul(0.62)).add(layers.mul(0.1)).add(smoothstep(9, 0, y).mul(0.2)), 0, 1)
  const ice = mix(mix(vec3(...ICE.pale), vec3(...ICE.blue), smoothstep(0, 0.65, blue)), vec3(...ICE.deep), smoothstep(0.62, 1, blue)).mul(flakes.a.mul(0.5).add(0.78)) as V3
  const colour = mix(snowy, ice, max(sheer, open.mul(glacier).mul(0.55))) as V3
  const bump = mix(vec2(ridges.mul(0.5), ridges.mul(-0.9)).add(fine.rg.sub(0.5).mul(0.2)).add(skin.bump), flakes.rg.sub(0.5).mul(1.5).add(wall.rg.sub(0.5)), sheer) as V2
  return { cover, colour, bump }
}
