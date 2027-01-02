import { abs, clamp, cos, float, floor, Fn, fract, fwidth, max, min, mix, positionWorld, sin, smoothstep, step, texture, vec2, vec3 } from 'three/tsl'
import { MeshStandardNodeMaterial, type Node, type Texture } from 'three/webgpu'
import { laneAt, type PoolPlan } from '../../site/pool'
import type { Daylight } from '../water/sun'

type F = Node<'float'>
type V2 = Node<'vec2'>
type V3 = Node<'vec3'>

/** Share of a pixel that a joint covers, for joints every `size` metres that are `wide` across. Fades to its mean far off. */
const joints = (p: F, size: number, wide: number): F => {
  const w = max(fwidth(p), 1e-4).toVar()
  const at = abs(fract(p.div(size).sub(0.5)).sub(0.5)).mul(size)
  const near = smoothstep(w.mul(-0.5).add(wide / 2), w.mul(0.5).add(wide / 2), at).oneMinus()
  return mix(near, float(wide / size), clamp(w.div(size * 0.6), 0, 1))
}
const grid = (p: V2, size: number, wide: number) => max(joints(p.x, size, wide), joints(p.y, size, wide))

const chance = (p: V2) => fract(sin(p.x.mul(127.1).add(p.y.mul(311.7))).mul(43758.547))

/** 1 within `half` of a line, with a soft edge one pixel wide. */
const stripe = (d: F, half: number | F): F => {
  const w = max(fwidth(d), 0.002)
  return smoothstep(w.mul(-0.5), w.mul(0.5), (typeof half === 'number' ? float(half) : half).sub(abs(d)))
}

/** Glazed tiles of a pool: white with a breath of blue, dark lane lines on the floor and a band along the waterline. */
export function tiles(plan: PoolPlan, noise: Texture, light: Daylight, face: 'floor' | 'wall' | 'step'): MeshStandardNodeMaterial {
  const { basin, lanes } = plan
  const m = new MeshStandardNodeMaterial({ roughness: 0.28 })
  const p = positionWorld
  const wall = face === 'wall'
  const colour = Fn(() => {
    // Along a wall, the longer way is whichever one it runs.
    const flat: V2 = wall ? vec2(p.x.add(p.z), p.y) : p.xz
    const size = 0.125
    const cell = floor(flat.div(size))
    const far = clamp(max(fwidth(flat.x), fwidth(flat.y)).div(size * 1.4), 0, 1)
    const own = mix(chance(cell), float(0.5), far).toVar()
    const cloud = texture(noise, flat.div(9)).a
    const ground = mix(vec3(0.6, 0.735, 0.79), vec3(0.68, 0.79, 0.825), own).mul(cloud.mul(0.12).add(0.93)).toVar()
    const dark = vec3(0.012, 0.035, 0.12).mul(own.mul(0.5).add(0.8)).toVar()
    const mark = float(0).toVar()
    if (face === 'floor') {
      const wide = (basin.east - basin.west) / lanes
      const across = abs(fract(p.x.sub(basin.west).div(wide)).sub(0.5)).mul(wide).toVar()
      const last = 2
      const line = stripe(across, 0.125).mul(step(p.z, basin.south - last)).mul(step(basin.north + last, p.z))
      const cap = (z: number) => stripe(p.z.sub(z), 0.125).mul(stripe(across, 0.5))
      mark.assign(max(line, max(cap(basin.south - last), cap(basin.north + last))).mul(step(p.x, basin.east)))
    } else if (wall) {
      // A cross for each lane on the end walls, and a deep blue band by the surface.
      const wide = (basin.east - basin.west) / lanes
      const across = abs(fract(p.x.sub(basin.west).div(wide)).sub(0.5)).mul(wide)
      const ends = step(basin.south - 0.06, abs(p.z))
      const cross = max(stripe(across, 0.125).mul(step(-1.1, p.y)).mul(step(p.y, -0.15)), stripe(p.y.add(0.45), 0.125).mul(stripe(across, 0.25)))
      mark.assign(max(cross.mul(ends), smoothstep(-0.14, -0.13, p.y)))
    } else {
      mark.assign(0)
    }
    const band = wall ? smoothstep(-0.14, -0.13, p.y) : float(0)
    const blue = mix(dark, vec3(0.02, 0.13, 0.33).mul(own.mul(0.7).add(0.65)), band)
    const tile = mix(ground, blue, mark)
    const grout = grid(flat, size, 0.006)
    return mix(tile, mix(vec3(0.5, 0.56, 0.58), vec3(0.3, 0.36, 0.4), mark), grout.mul(0.8))
  })
  const shown = colour().toVar()
  m.colorNode = shown
  m.emissiveNode = shown.mul(lamps(plan, light))
  return m
}

/** Light from the lamps in the pool's walls after dark. */
export function lamps(plan: PoolPlan, light: Daylight): V3 {
  const { basin } = plan
  const p = positionWorld
  return Fn(() => {
    const along = abs(fract(p.z.sub(basin.north).div(10)).sub(0.5)).mul(10)
    const side = min(p.x.sub(basin.west), float(basin.east).sub(p.x)).max(0)
    const away = side.mul(side).add(along.mul(along)).add(p.y.add(0.9).pow(2)).toVar()
    const glow = float(1).div(away.mul(0.16).add(1)).add(0.16).mul(smoothstep(0.6, -0.2, p.y))
    return vec3(0.62, 0.95, 1).mul(glow).mul(light.night).mul(0.42)
  })()
}

/** Pale paving slabs, darker where people drip. */
export function paving(plan: PoolPlan, noise: Texture, light: Daylight): MeshStandardNodeMaterial {
  const { basin, steps } = plan
  const m = new MeshStandardNodeMaterial()
  const p = positionWorld
  const edge = (a: PoolPlan['basin']) => max(max(float(a.west).sub(p.x), p.x.sub(a.east)), max(float(a.north).sub(p.z), p.z.sub(a.south)))
  const near = min(edge(basin), edge(steps)).toVar()
  const fine = texture(noise, p.xz.div(1.7)).toVar()
  const broad = texture(noise, p.xz.div(23)).toVar()
  const wet = smoothstep(0.5, 0.72, broad.a.add(fine.b.mul(0.22)).sub(smoothstep(0.5, 3.4, near).mul(0.55)).add(0.14)).mul(0.85).toVar()
  const wetter = max(wet, light.rain.mul(0.8)).toVar()
  const slab = floor(p.xz.div(0.9))
  const own = chance(slab)
  const stone = mix(vec3(0.47, 0.44, 0.39), vec3(0.56, 0.53, 0.475), own).mul(fine.b.mul(0.34).add(0.83)).mul(broad.b.mul(0.2).add(0.9))
  const joint = grid(p.xz, 0.9, 0.009)
  // Ribbed tiles with a drain along the water's edge.
  const rim = smoothstep(0.42, 0.4, near).toVar()
  const ribs = joints(p.x.add(p.z), 0.05, 0.016).mul(0.14)
  const coping = vec3(0.72, 0.76, 0.77).mul(float(1).sub(ribs)).mul(float(1).sub(grid(p.xz, 0.25, 0.006).mul(0.4)))
  const drain = smoothstep(0.1, 0.085, abs(near.sub(0.53)))
  const slots = mix(vec3(0.66, 0.68, 0.68), vec3(0.03), joints(p.x.add(p.z), 0.024, 0.011))
  const dry = mix(mix(stone.mul(float(1).sub(joint.mul(0.55))), slots, drain), coping, rim)
  m.colorNode = dry.mul(mix(float(1), float(0.56), wetter.mul(rim.mul(-0.5).add(1))))
  m.roughnessNode = mix(float(0.9), float(0.16), wetter.mul(smoothstep(0.35, 0.6, fine.a.add(wetter.mul(0.3)))))
  m.emissiveNode = m.colorNode.mul(light.night).mul(vec3(1, 0.78, 0.5)).mul(cos(p.x.mul(0.31)).mul(cos(p.z.mul(0.31))).mul(0.5).add(0.6)).mul(0.07)
  return m
}

/** Middle of every rope between two lanes, and of the two outside. */
export const ropesOf = (plan: PoolPlan): number[] =>
  Array.from({ length: plan.lanes - 1 }, (_, n) => (laneAt(plan, n) + laneAt(plan, n + 1)) / 2)
