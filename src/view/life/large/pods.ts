import { MeshStandardNodeMaterial, type Texture } from 'three/webgpu'
import { abs, clamp, float, length, max, mix, normalGeometry, normalView, positionGeometry, positionWorld, smoothstep, step, texture, varying, vec2, vec3 } from 'three/tsl'
import { CLOSE } from '../../shadows'
import type { LoadKin } from './kin'
import { herdOf, loft, mirrored, ruffled, seal, Supple, type F, type Ring, type V3, type V4 } from './supple'

const { sin, min, abs: size } = Math
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

interface Plan {
  name: 'porpoise' | 'orca' | 'beluga'
  /** From the brow to the stock of the tail. */
  trunk: readonly Ring[]
  eye: readonly [number, number, number]
  eyeball: number
  /** The side fins: where they grow, how long and how broad. */
  shoulder: readonly [number, number, number]
  long: number
  broad: number
  /** The fin on the back: where it begins, its height, its breadth and how far its tip lies behind, if it has one. */
  fin?: readonly [z: number, high: number, broad: number, back: number]
  /** Half the span of the flukes, and how broad they are. */
  flukes: readonly [number, number]
}

/** One unit from the snout to the notch of the flukes. */
const PLANS: Record<Plan['name'], Plan> = {
  // Short and stout, with hardly any beak.
  porpoise: {
    name: 'porpoise',
    trunk: [
      [0.5, -0.008, 0.012, 0.01, 0.01], [0.488, -0.006, 0.03, 0.026, 0.024], [0.46, -0.003, 0.05, 0.05, 0.042], [0.41, 0, 0.071, 0.073, 0.063], [0.33, 0.001, 0.093, 0.096, 0.088], [0.21, 0.001, 0.109, 0.117, 0.109], [0.07, 0.002, 0.109, 0.121, 0.109],
      [-0.08, 0.004, 0.091, 0.106, 0.09], [-0.22, 0.008, 0.061, 0.08, 0.062], [-0.33, 0.01, 0.034, 0.052, 0.04], [-0.42, 0.01, 0.017, 0.03, 0.024], [-0.47, 0.01, 0.011, 0.016, 0.014],
    ],
    eye: [0.066, 0.001, 0.415], eyeball: 0.0065, shoulder: [0.075, -0.06, 0.26], long: 0.145, broad: 0.036, fin: [0.02, 0.085, 0.1, 0.085], flukes: [0.145, 0.055],
  },
  orca: {
    name: 'orca',
    trunk: [
      [0.5, -0.012, 0.014, 0.01, 0.01], [0.487, -0.01, 0.034, 0.024, 0.024], [0.455, -0.006, 0.052, 0.043, 0.04], [0.4, -0.001, 0.069, 0.064, 0.06], [0.32, 0, 0.087, 0.086, 0.082], [0.2, 0.001, 0.1, 0.105, 0.1], [0.06, 0.002, 0.099, 0.108, 0.099],
      [-0.09, 0.003, 0.082, 0.095, 0.083], [-0.22, 0.005, 0.057, 0.072, 0.06], [-0.33, 0.006, 0.034, 0.048, 0.04], [-0.42, 0.006, 0.018, 0.029, 0.024], [-0.47, 0.006, 0.012, 0.016, 0.014],
    ],
    eye: [0.0655, -0.006, 0.397], eyeball: 0.0042, shoulder: [0.072, -0.055, 0.27], long: 0.17, broad: 0.062, fin: [0.07, 0.15, 0.105, 0.06], flukes: [0.15, 0.06],
  },
  // A round brow, a neck, and a ridge in place of the fin.
  beluga: {
    name: 'beluga',
    trunk: [
      [0.5, -0.024, 0.01, 0.007, 0.007], [0.49, -0.022, 0.024, 0.016, 0.016], [0.472, -0.01, 0.038, 0.046, 0.032], [0.44, 0, 0.05, 0.061, 0.046], [0.39, 0, 0.056, 0.057, 0.054], [0.33, 0, 0.068, 0.064, 0.068], [0.2, 0.001, 0.099, 0.097, 0.1], [0.06, 0.002, 0.108, 0.109, 0.108],
      [-0.09, 0.003, 0.093, 0.097, 0.093], [-0.22, 0.005, 0.065, 0.073, 0.066], [-0.33, 0.006, 0.037, 0.048, 0.042], [-0.42, 0.006, 0.019, 0.029, 0.024], [-0.47, 0.006, 0.012, 0.016, 0.014],
    ],
    eye: [0.0545, -0.006, 0.415], eyeball: 0.0045, shoulder: [0.078, -0.055, 0.25], long: 0.115, broad: 0.05, flukes: [0.14, 0.06],
  },
}

const PLATE: readonly Ring[] = [[0, 0, 0.9, 0.019, 0.019], [0.2, 0, 1, 0.014, 0.014], [0.45, 0, 0.86, 0.009, 0.009], [0.7, 0, 0.6, 0.006, 0.006], [0.9, 0, 0.32, 0.003, 0.003], [1, 0, 0.1, 0.0012, 0.0012]]

function shape({ trunk, shoulder, long, broad, fin, flukes }: Plan, fine: boolean) {
  const hind = (z: number) => smooth(0.12, -0.5, z)
  const head = (z: number) => smooth(0.2, 0.42, z)
  const body = loft(trunk, fine ? 30 : 12, fine ? 4 : 1, (_, __, z) => [0, head(z), hind(z), 0])
  const plate = () => loft(PLATE, fine ? 14 : 6, fine ? 4 : 1, () => [0, 0, 0, 0])
  const arm = plate(), a = arm.getAttribute('position'), r = arm.getAttribute('rig')
  for (let i = 0; i < a.count; i++) {
    const out = a.getZ(i)
    a.setXYZ(i, shoulder[0] + out * long, shoulder[1] + a.getY(i) * 0.8, shoulder[2] - a.getX(i) * broad - 0.34 * long * out * out)
    r.setXYZW(i, 0.1 + 0.9 * out, 0, 0, 0)
  }
  const parts = [body, arm, mirrored(arm)]
  const tail = plate(), t = tail.getAttribute('position'), q = tail.getAttribute('rig')
  for (let i = 0; i < t.count; i++) {
    const out = t.getZ(i)
    const z = -0.445 - t.getX(i) * flukes[1] * 0.55 - 0.07 * out ** 1.5
    t.setXYZ(i, out * flukes[0], 0.006 + t.getY(i) * 0.6, z)
    q.setXYZW(i, 0, 0, hind(z), 0)
  }
  parts.push(tail, mirrored(tail))
  if (fin) {
    const [from, high, wide, back] = fin
    const blade = plate(), b = blade.getAttribute('position'), w = blade.getAttribute('rig')
    const ridge = trunk.find(([z]) => z < from)!
    for (let i = 0; i < b.count; i++) {
      const up = b.getZ(i)
      const z = from - wide / 2 - b.getX(i) * wide * 0.56 - back * up ** 1.4
      b.setXYZ(i, b.getY(i) * 0.75, ridge[1] + ridge[3] * 0.9 + up * high, z)
      w.setXYZW(i, 0, 0, hind(z), 0)
    }
    parts.push(blade)
  }
  return seal(parts)
}

function coat({ name, eye, eyeball }: Plan, noise: Texture) {
  const material = new MeshStandardNodeMaterial()
  const p = varying(positionGeometry) as unknown as V3
  const n = varying(normalGeometry) as unknown as V3
  const looks = Supple.looks().toVar() as V4
  const part = Supple.parts().toVar() as V4
  const shift = looks.y.mul(7)
  const look = (scale: number): V4 => mix(texture(noise, p.zy.mul(scale).add(shift)), texture(noise, p.zx.mul(scale).add(shift)), smoothstep(0.35, 0.75, abs(n.y))) as unknown as V4
  const broad = look(1.1).toVar(), small = look(7).toVar()
  const limb = step(0.05, abs(part.x)).toVar()
  const up = p.y.add(broad.b.sub(0.5).mul(0.02)).toVar()
  const spot = (z: number, y: number, a: number, b: number, lean = 0) => length(vec2(p.z.sub(z).add(p.y.sub(y).mul(lean)).div(a), p.y.sub(y).div(b)))
  let colour: V3
  if (name === 'orca') {
    const black = vec3(0.012, 0.013, 0.016), white = vec3(0.72, 0.72, 0.7)
    // The white of the belly is narrow between the side fins, and runs up each flank further back.
    const chin = smoothstep(-0.018, -0.03, up.add(smoothstep(0.42, 0.28, p.z).mul(0.032)))
    const chest = smoothstep(0.06, 0.05, abs(p.x)).mul(step(p.y, 0)).mul(smoothstep(-0.32, -0.28, p.z))
    const flank = smoothstep(1.05, 0.93, spot(-0.17, -0.032, 0.115, 0.032, 0.9)).mul(step(p.y, 0.01))
    const patch = smoothstep(1.06, 0.94, spot(0.34, 0.021, 0.05, 0.0155, -0.5))
    const under = step(n.y, -0.4).mul(smoothstep(-0.42, -0.44, p.z))
    const saddle = smoothstep(1.1, 0.75, spot(-0.085, 0.09, 0.075, 0.034, 0.6)).mul(0.9)
    colour = mix(black, vec3(0.2, 0.21, 0.22), saddle) as V3
    const pale = max(max(chin.mul(smoothstep(0.2, 0.3, p.z)), chest.mul(chin.max(step(p.z, 0.3)))), max(max(flank, patch), under)).mul(float(1).sub(limb))
    colour = mix(colour, white, pale) as V3
  } else if (name === 'beluga') {
    colour = mix(vec3(0.66, 0.67, 0.65), vec3(0.78, 0.79, 0.77), broad.a) as V3
    colour = mix(colour, colour.mul(vec3(0.8, 0.82, 0.8)), smoothstep(0.55, 0.75, small.b).mul(0.5)) as V3
  } else {
    const back = mix(vec3(0.05, 0.056, 0.064), vec3(0.08, 0.086, 0.094), broad.a)
    const side = vec3(0.25, 0.26, 0.27), belly = vec3(0.62, 0.62, 0.6)
    const line = up.sub(smoothstep(0.1, -0.3, p.z).mul(0.03)).toVar()
    colour = mix(mix(back, side, smoothstep(0.03, -0.02, line)), belly, smoothstep(-0.02, -0.06, line)) as V3
    // A dark stripe from the corner of the mouth to the fin.
    const stripe = smoothstep(0.011, 0.004, abs(p.y.sub(p.z.sub(0.26).mul(0.28)).add(0.058))).mul(step(0.27, p.z)).mul(step(p.z, 0.45))
    colour = mix(colour, back, max(stripe.mul(0.8), max(limb, smoothstep(-0.38, -0.43, p.z)))) as V3
  }
  const [ex, ey, ez] = eye
  const ball = smoothstep(eyeball, eyeball * 0.85, length(vec3(abs(p.x).sub(ex), p.y.sub(ey), p.z.sub(ez)))).toVar()
  const mouth = smoothstep(0.0028, 0.0012, abs(p.y.add(0.021).sub(p.z.sub(0.5).mul(-0.12)))).mul(smoothstep(0.415, 0.425, p.z)).mul(step(0.006, abs(p.x)))
  const hole = smoothstep(0.011, 0.007, length(vec2(p.x, p.z.sub(0.375)).mul(vec2(0.7, 1.4)))).mul(step(0.03, p.y))
  colour = mix(colour, colour.mul(name === 'beluga' ? 0.35 : 0.3), max(mouth, hole)) as V3
  colour = mix(colour, vec3(0.012, 0.01, 0.01), ball) as V3
  const wet = smoothstep(0.35, 0, positionWorld.y).toVar() as F
  material.colorNode = colour.mul(clamp(looks.x, 0.8, 1.2)).mul(small.b.mul(0.16).add(0.92))
  material.roughnessNode = mix(mix(float(0.3), float(0.2), wet).add(small.b.sub(0.5).mul(0.1)), float(0.05), ball)
  material.normalNode = ruffled(normalView as unknown as V3, small.rgb as unknown as V3, float(0.05).mul(float(1).sub(ball)))
  return material
}

const kin = (plan: Plan): LoadKin => (_, stage) => {
  const supple = new Supple(
    [{ shape: shape(plan, true), until: 26 }, { shape: shape(plan, false), until: 320 }], 8,
    { shoulder: plan.shoulder, neck: [0, 0.3], hinge: [0, 0.4], hip: [0, 0, 0] }, coat(plan, stage.noise),
  )
  supple.object.traverse((o) => o.layers.enable(CLOSE))
  const great = plan.name === 'orca'
  return herdOf(supple, (a, b, at, _turn, { time, dt }) => {
    const { pose, beat } = a
    const work = 0.25 + 0.75 * pose.effort
    // Up and down, as all whales swim. The back rounds as it rolls out of the water.
    b.swayY = 0.062 * sin(beat) * work - 0.1 * pose.arch
    b.nod = -0.07 * sin(beat - 0.9) * work - 0.2 * pose.arch
    b.swayX = -a.turning * 0.09
    b.turn = (plan.name === 'beluga' ? 0.9 : 0.35) * Math.max(-0.5, min(0.5, a.turning * 0.8)) + (plan.name === 'beluga' ? 0.16 * sin(time * 0.4 + b.seed * 9) : 0)
    b.flap = -0.34 + 0.1 * sin(beat - 1.5) * work
    b.sweep = 0.25 + size(a.turning) * 0.3
    b.kind = great ? a.length : 0
    const age = a.breathed === undefined ? Infinity : time - a.breathed
    const level = stage.waterAt(at.x, at.z)
    if (dt && at.y > level - a.length * 0.12) stage.wakes.touch(at.x, at.z, a.length * 0.05, 0.9 * dt, 0.3 * dt)
    if (a.spout && age >= 0 && age < (great ? 0.5 : 0.16) && dt) stage.spray.burst(a.spout.x, level + 0.1, a.spout.z, Math.max(1, Math.round((great ? 260 : 60) * dt)), great ? 3.6 : 1.1, sin(a.yaw) * 0.3, Math.cos(a.yaw) * 0.3, great ? 0.12 : 0.03)
  })
}

export const porpoises = kin(PLANS.porpoise)
export const orcas = kin(PLANS.orca)
export const belugas = kin(PLANS.beluga)
