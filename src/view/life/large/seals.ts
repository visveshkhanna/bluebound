import { MeshStandardNodeMaterial, type Texture } from 'three/webgpu'
import { abs, clamp, float, length, max, mix, normalGeometry, normalView, positionGeometry, positionWorld, smoothstep, step, texture, varying, vec2, vec3 } from 'three/tsl'
import { CLOSE } from '../../shadows'
import type { LoadKin } from './kin'
import { herdOf, loft, mirrored, ruffled, seal, Supple, type F, type Ring, type V3, type V4 } from './supple'

const { sin, PI } = Math
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

interface Plan {
  /** Cross-sections from the forehead to the ankles, and of the muzzle and the lower jaw ahead of them. */
  trunk: readonly Ring[]
  jaw: readonly Ring[]
  neck: number
  hinge: readonly [number, number]
  eye: readonly [number, number, number]
  eyeball: number
  /** Where the fore flipper grows from, how long and how broad it is. */
  shoulder: readonly [number, number, number]
  long: number
  broad: number
  coat: 'weddell' | 'crabeater' | 'leopard' | 'harbour' | 'ringed'
}

/** One unit from nose to hind toes, belly down. The mouth runs along the seam between trunk and jaw. */
const PLANS: Record<Exclude<Plan['coat'], 'ringed'>, Plan> = {
  // A small, blunt, cat-like head on a barrel.
  weddell: {
    trunk: [
      [0.5, 0.004, 0.012, 0.011, 0.004], [0.49, 0.006, 0.023, 0.018, 0.007], [0.468, 0.008, 0.031, 0.024, 0.009], [0.44, 0.011, 0.039, 0.033, 0.018], [0.405, 0.01, 0.045, 0.04, 0.032], [0.36, 0.006, 0.052, 0.046, 0.046], [0.3, 0, 0.073, 0.062, 0.067],
      [0.2, -0.002, 0.108, 0.09, 0.098], [0.08, -0.002, 0.131, 0.11, 0.12], [-0.06, -0.002, 0.132, 0.108, 0.118], [-0.19, 0, 0.108, 0.086, 0.092], [-0.3, 0.004, 0.068, 0.055, 0.056], [-0.375, 0.006, 0.038, 0.032, 0.032], [-0.41, 0.006, 0.03, 0.022, 0.022],
    ],
    jaw: [[0.488, -0.003, 0.009, 0.002, 0.006], [0.47, -0.003, 0.02, 0.003, 0.012], [0.435, -0.002, 0.029, 0.005, 0.02], [0.4, 0, 0.032, 0.008, 0.026]],
    neck: 0.33, hinge: [0.001, 0.415], eye: [0.0335, 0.023, 0.446], eyeball: 0.0098, shoulder: [0.083, -0.045, 0.215], long: 0.145, broad: 0.032, coat: 'weddell',
  },
  // Slim, with a long snout that turns up a little.
  crabeater: {
    trunk: [
      [0.5, 0.008, 0.011, 0.01, 0.004], [0.486, 0.008, 0.021, 0.016, 0.007], [0.455, 0.007, 0.028, 0.021, 0.009], [0.42, 0.009, 0.037, 0.032, 0.018], [0.385, 0.008, 0.042, 0.038, 0.032], [0.34, 0.003, 0.049, 0.043, 0.045], [0.28, -0.001, 0.068, 0.058, 0.063],
      [0.18, -0.002, 0.096, 0.082, 0.088], [0.07, -0.002, 0.109, 0.093, 0.1], [-0.06, -0.001, 0.103, 0.086, 0.093], [-0.19, 0.001, 0.082, 0.067, 0.072], [-0.3, 0.004, 0.054, 0.045, 0.046], [-0.375, 0.006, 0.034, 0.028, 0.028], [-0.41, 0.006, 0.027, 0.02, 0.02],
    ],
    jaw: [[0.488, 0.001, 0.009, 0.002, 0.007], [0.46, 0, 0.018, 0.003, 0.012], [0.42, -0.001, 0.027, 0.005, 0.019], [0.385, 0, 0.03, 0.008, 0.026]],
    neck: 0.31, hinge: [0.001, 0.4], eye: [0.032, 0.021, 0.425], eyeball: 0.009, shoulder: [0.073, -0.04, 0.2], long: 0.175, broad: 0.034, coat: 'crabeater',
  },
  // Round head with a short, dog-like muzzle, on a plump body.
  harbour: {
    trunk: [
      [0.5, 0.004, 0.014, 0.012, 0.004], [0.488, 0.006, 0.026, 0.019, 0.007], [0.462, 0.007, 0.034, 0.026, 0.009], [0.432, 0.012, 0.045, 0.043, 0.019], [0.395, 0.012, 0.053, 0.05, 0.036], [0.345, 0.006, 0.058, 0.052, 0.05], [0.285, 0, 0.076, 0.066, 0.07],
      [0.19, -0.002, 0.107, 0.091, 0.098], [0.07, -0.002, 0.125, 0.106, 0.114], [-0.06, -0.002, 0.121, 0.101, 0.109], [-0.19, 0, 0.097, 0.08, 0.085], [-0.3, 0.004, 0.063, 0.052, 0.053], [-0.375, 0.006, 0.037, 0.031, 0.031], [-0.41, 0.006, 0.03, 0.022, 0.022],
    ],
    jaw: [[0.486, -0.001, 0.011, 0.002, 0.007], [0.462, -0.001, 0.024, 0.003, 0.014], [0.43, 0, 0.033, 0.005, 0.022], [0.392, 0.002, 0.037, 0.008, 0.03]],
    neck: 0.32, hinge: [0.003, 0.408], eye: [0.0385, 0.031, 0.437], eyeball: 0.0116, shoulder: [0.08, -0.045, 0.21], long: 0.13, broad: 0.034, coat: 'harbour',
  },
  // A great flat head, a mouth that goes back past the eyes, a neck, and long fore flippers.
  leopard: {
    trunk: [
      [0.5, 0.002, 0.015, 0.011, 0.003], [0.487, 0.002, 0.028, 0.017, 0.006], [0.455, 0.002, 0.037, 0.023, 0.007], [0.415, 0.003, 0.046, 0.031, 0.009], [0.375, 0.002, 0.052, 0.036, 0.02], [0.33, -0.002, 0.05, 0.038, 0.04], [0.28, -0.002, 0.053, 0.046, 0.05],
      [0.2, -0.002, 0.08, 0.07, 0.076], [0.1, -0.002, 0.097, 0.085, 0.092], [-0.04, -0.001, 0.09, 0.078, 0.084], [-0.18, 0.001, 0.069, 0.058, 0.062], [-0.29, 0.004, 0.046, 0.039, 0.04], [-0.375, 0.006, 0.031, 0.026, 0.026], [-0.41, 0.006, 0.026, 0.019, 0.019],
    ],
    jaw: [[0.491, -0.004, 0.013, 0.002, 0.007], [0.46, -0.004, 0.028, 0.003, 0.013], [0.415, -0.004, 0.039, 0.004, 0.02], [0.37, -0.003, 0.045, 0.007, 0.029], [0.345, -0.003, 0.045, 0.01, 0.034]],
    neck: 0.3, hinge: [-0.002, 0.368], eye: [0.0415, 0.021, 0.423], eyeball: 0.0078, shoulder: [0.068, -0.03, 0.17], long: 0.235, broad: 0.04, coat: 'leopard',
  },
}

const RINGED: Plan = { ...PLANS.harbour, coat: 'ringed' }

function shape({ trunk, jaw, neck, shoulder, long, broad }: Plan, fine: boolean) {
  const around = fine ? 30 : 12, between = fine ? 4 : 1
  const head = (z: number) => smooth(neck - 0.1, neck + 0.09, z)
  const body = loft(trunk, around, between, (_, __, z) => [0, head(z), smooth(0.02, -0.46, z), 0], 2.1)
  const chin = loft(jaw, fine ? 20 : 8, fine ? 4 : 1, (_, __, z) => [0, head(z), 0, 2], 2.1)
  const flipper = loft([[0, 0, 0.45, 0.022, 0.022], [0.2, 0, 0.62, 0.015, 0.015], [0.45, 0, 0.9, 0.01, 0.01], [0.7, 0, 1, 0.007, 0.007], [0.9, 0, 0.72, 0.005, 0.005], [1, 0, 0.28, 0.002, 0.002]], fine ? 14 : 6, fine ? 4 : 1, () => [0, 0, 0, 0])
  const w = flipper.getAttribute('position'), r = flipper.getAttribute('rig')
  for (let i = 0; i < w.count; i++) {
    const out = w.getZ(i)
    w.setXYZ(i, shoulder[0] + out * long, shoulder[1] + w.getY(i), shoulder[2] - w.getX(i) * broad - 0.1 * long * out * out)
    r.setXYZW(i, 0.1 + 0.9 * out, 0, 0, 0)
  }
  // Hind flippers, sole to sole behind, each a fan with long outer toes.
  const hind = loft([[0, 0, 0.011, 0.024, 0.024], [0.25, 0, 0.009, 0.03, 0.03], [0.6, 0, 0.006, 0.047, 0.047], [0.9, 0, 0.004, 0.061, 0.061], [1, 0, 0.002, 0.06, 0.06]], fine ? 16 : 6, fine ? 3 : 1, () => [0, 0, 0, 0])
  const h = hind.getAttribute('position'), q = hind.getAttribute('rig')
  for (let i = 0; i < h.count; i++) {
    const back = h.getZ(i), y = h.getY(i)
    h.setXYZ(i, 0.017 + back * 0.016 + h.getX(i), 0.006 + y, -0.385 - back * (0.085 + 0.032 * Math.min(1, Math.abs(y) / 0.05)))
    q.setXYZW(i, 0, 0, smooth(0.02, -0.46, h.getZ(i)), 0)
  }
  return seal([body, chin, flipper, mirrored(flipper), hind, mirrored(hind)])
}

function coat(plan: Plan, noise: Texture) {
  const material = new MeshStandardNodeMaterial()
  const p = varying(positionGeometry) as unknown as V3
  const n = varying(normalGeometry) as unknown as V3
  const looks = Supple.looks().toVar() as V4
  const part = Supple.parts().toVar() as V4
  const shift = looks.y.mul(7)
  // Two looks at the picture, from the side and from above, so that nothing is drawn out.
  const sample = (scale: number): V4 => {
    const upper = smoothstep(0.35, 0.75, abs(n.y))
    return mix(texture(noise, p.zy.mul(scale).add(shift)), texture(noise, p.zx.mul(scale).add(shift)), upper) as unknown as V4
  }
  const broad = sample(1.3).toVar(), spots = sample(4.3).toVar(), small = sample(9.5).toVar(), hair = sample(31).toVar()
  const limb = max(step(0.05, abs(part.x)), smoothstep(-0.37, -0.4, p.z)).toVar()
  const up = p.y.add(broad.b.sub(0.5).mul(0.05)).toVar()
  let colour: V3
  if (plan.coat === 'weddell') {
    const back = mix(vec3(0.045, 0.05, 0.06), vec3(0.11, 0.115, 0.125), broad.a)
    const belly = vec3(0.34, 0.34, 0.33)
    const pale = smoothstep(0.6, 0.72, spots.b.mul(0.62).add(small.a.mul(0.38)).add(smoothstep(0.03, -0.08, up).mul(0.12)))
    const dark = smoothstep(0.58, 0.7, small.b.mul(0.6).add(spots.a.mul(0.4)))
    colour = mix(mix(back, belly, smoothstep(0.02, -0.07, up)), vec3(0.46, 0.46, 0.44), pale.mul(0.8)) as V3
    colour = mix(colour, vec3(0.06, 0.065, 0.075), dark.mul(smoothstep(0.02, -0.06, up)).mul(0.7)) as V3
  } else if (plan.coat === 'crabeater') {
    const silver = mix(vec3(0.46, 0.42, 0.36), vec3(0.62, 0.59, 0.53), broad.a)
    const ring = smoothstep(0.52, 0.66, spots.b).mul(smoothstep(-0.12, 0.05, p.z.negate())).mul(0.5)
    colour = mix(mix(silver, vec3(0.3, 0.26, 0.21), smoothstep(0.02, 0.09, up).mul(0.5)), vec3(0.24, 0.2, 0.16), ring) as V3
    // Long old scars, two by two.
    const slant = p.z.add(p.y.mul(0.9)).add(looks.y.mul(0.3)).sub(0.12)
    const scar = smoothstep(0.0035, 0.0012, abs(abs(slant).sub(0.014))).mul(smoothstep(0.075, 0.03, abs(p.y.sub(0.01)))).mul(step(0.35, looks.y)).mul(small.b.mul(0.6).add(0.5))
    colour = mix(colour, vec3(0.74, 0.7, 0.66), scar.mul(0.75)) as V3
  } else if (plan.coat === 'harbour') {
    // Some are pale with dark spots and some are dark with pale rings.
    const dark = step(0.62, looks.y)
    const ground = mix(mix(vec3(0.3, 0.29, 0.26), vec3(0.43, 0.41, 0.36), broad.a), mix(vec3(0.07, 0.07, 0.07), vec3(0.12, 0.118, 0.11), broad.a), dark)
    const fleck = smoothstep(0.57, 0.66, small.b.mul(0.65).add(spots.a.mul(0.35))).mul(smoothstep(-0.07, 0.03, up).mul(0.7).add(0.3))
    colour = mix(mix(ground, vec3(0.52, 0.5, 0.44), smoothstep(0, -0.08, up).mul(0.55)), mix(vec3(0.07, 0.068, 0.062), vec3(0.36, 0.35, 0.31), dark), fleck.mul(0.85)) as V3
  } else if (plan.coat === 'ringed') {
    const back = mix(vec3(0.1, 0.1, 0.1), vec3(0.16, 0.155, 0.15), broad.a)
    const loop = smoothstep(0.07, 0.03, abs(spots.b.sub(0.56))).mul(smoothstep(-0.05, 0.01, up))
    colour = mix(mix(back, vec3(0.5, 0.49, 0.45), smoothstep(0.005, -0.06, up)), vec3(0.48, 0.47, 0.43), loop.mul(0.75)) as V3
  } else {
    const back = mix(vec3(0.075, 0.082, 0.095), vec3(0.16, 0.17, 0.19), broad.a)
    const throat = mix(vec3(0.52, 0.53, 0.54), vec3(0.66, 0.66, 0.65), broad.a)
    const line = smoothstep(0.012, -0.022, up)
    const dark = smoothstep(0.6, 0.67, small.b.mul(0.7).add(spots.a.mul(0.3)))
    const light = smoothstep(0.63, 0.72, spots.b.mul(0.5).add(small.a.mul(0.5)))
    colour = mix(mix(back, vec3(0.36, 0.38, 0.4), light.mul(0.6)), mix(throat, vec3(0.05, 0.055, 0.065), dark.mul(0.9)), line) as V3
  }
  colour = mix(colour, colour.mul(0.42), limb.mul(0.8)) as V3
  // The inside of the mouth shows once the jaw drops.
  const [ex, ey, ez] = plan.eye
  const lower = step(1.5, part.w)
  const [hy, hz] = plan.hinge
  const inside = max(lower.mul(smoothstep(0.55, 0.8, n.y)), step(n.y, -0.55).mul(step(hz - 0.01, p.z)).mul(step(part.w, 1.5)).mul(step(abs(p.y.sub(hy)), 0.012))).mul(smoothstep(0.03, 0.14, looks.w)).toVar()
  const teeth = smoothstep(0.72, 0.86, abs(p.x).div(max(float(0.01), smoothstep(0.5, hz, p.z).mul(0.03).add(0.012)))).mul(inside)
  colour = mix(colour, mix(vec3(0.42, 0.13, 0.13), vec3(0.68, 0.64, 0.52), teeth.mul(0.8)), inside) as V3
  // Nostrils, a dark line for the lips, and wet black eyes in a darker mask.
  const nostril = smoothstep(0.0062, 0.0042, length(vec2(abs(p.x).sub(0.0066), p.y.sub(hy + 0.011)).mul(vec2(1.5, 1)))).mul(step(0.49, p.z))
  const lips = smoothstep(0.0045, 0.0015, abs(p.y.sub(hy - 0.002))).mul(smoothstep(hz - 0.02, hz + 0.02, p.z)).mul(float(1).sub(inside))
  const eye = length(vec3(abs(p.x).sub(ex), p.y.sub(ey), p.z.sub(ez))).toVar()
  const whisker = smoothstep(0.0024, 0.0012, length(vec2(p.y.sub(hy + 0.009).mul(160).fract().sub(0.5), p.z.mul(150).fract().sub(0.5)).mul(0.005))).mul(step(0.466, p.z)).mul(step(p.z, 0.492)).mul(step(hy + 0.002, p.y)).mul(step(p.y, hy + 0.016)).mul(step(part.w, 1.5))
  colour = mix(colour, colour.mul(0.35), max(smoothstep(plan.eyeball * 2.1, plan.eyeball, eye).mul(0.8), whisker)) as V3
  const ball = smoothstep(plan.eyeball, plan.eyeball * 0.9, eye).toVar()
  colour = mix(mix(colour, vec3(0.012), max(nostril, lips.mul(0.8))), vec3(0.01, 0.007, 0.006), ball) as V3
  const wet = smoothstep(0.35, 0, positionWorld.y).toVar() as F
  material.colorNode = colour.mul(clamp(looks.x, 0.8, 1.2)).mul(hair.b.mul(0.36).add(0.82)).mul(mix(float(1.12), float(0.72), wet))
  material.roughnessNode = mix(mix(float(0.74), float(0.34), wet).add(hair.b.sub(0.5).mul(0.2)), float(0.06), max(ball, inside.mul(0.6)))
  material.normalNode = ruffled(normalView as unknown as V3, hair.rgb as unknown as V3, mix(float(0.24), float(0.09), wet).mul(float(1).sub(ball)))
  return material
}

const kin = (plan: Plan): LoadKin => (_, stage) => {
  const supple = new Supple(
    [{ shape: shape(plan, true), until: 24 }, { shape: shape(plan, false), until: 300 }], 12,
    { shoulder: plan.shoulder, neck: [0, plan.neck - 0.05], hinge: plan.hinge, hip: [0, 0, 0] }, coat(plan, stage.noise),
  )
  supple.object.traverse((o) => o.layers.enable(CLOSE))
  const leopard = plan.coat === 'leopard'
  const coastal = plan.coat === 'harbour'
  return herdOf(supple, (a, b, at, turn, { time }) => {
    const { pose, beat } = a
    const t = time + b.seed * 30
    const up = 1 - pose.moving
    b.jaw = a.jaw * (leopard ? 1.05 : 0.6)
    if (up) {
      // At rest on the belly or on one side, heavy and slack.
      b.full = 1 + 0.018 * pose.stretch
      b.flat = 0.42
      b.sweep = 1.15 - pose.shift * 0.9
      b.flap = -0.35 - 0.55 * pose.shift * sin(t * 7)
      b.nod = pose.neck * (0.62 + 0.06 * sin(t * 0.8)) - 0.13 * (1 - pose.neck) + 0.02 * sin(t * 0.9) + a.jaw * 0.25
      b.turn = pose.look * (0.3 + 0.7 * pose.neck) + pose.neck * 0.12 * sin(t * 0.5)
      b.swayY = -0.04 + 0.07 * smooth(0.6, 0.95, sin(t * 0.21)) + 0.03 * pose.neck
      b.swayX = 0.02 * sin(t * 0.3)
      if (a.plan === 'crawl') {
        b.swayY = 0.05 - 0.16 * pose.arch
        b.flap = -0.2 - 0.5 * pose.arch
        b.full = 1 + 0.05 * pose.arch
        b.nod += 0.2 * pose.arch
        at.y += 0.035 * a.length * pose.arch
      } else if (coastal) {
        // Head and tail in the air, like a banana.
        b.swayY = Math.max(b.swayY, 0.1 + 0.05 * sin(t * 0.17))
        b.nod += 0.3
      }
      turn.z += 0.03 * sin(t * 0.13)
      return
    }
    // True seals drive themselves with the hind flippers, side to side.
    const work = 0.25 + 0.75 * pose.effort
    b.swayX = (0.062 * sin(beat) * work - a.turning * 0.05) * (1 - 0.6 * pose.breath)
    b.turn = -0.1 * sin(beat - 1.2) * work + Math.max(-0.5, Math.min(0.5, a.turning * 0.45))
    turn.y += 0.05 * sin(beat - PI / 2) * work
    b.nod = pose.breath * 0.5 + 0.05 * sin(t * 0.7)
    // The leopard seal flies with its long fore flippers as well.
    const row = leopard ? sin(beat * 0.55) * 0.5 * work : 0.06 * sin(t)
    b.flap = row - 0.1 + Math.abs(a.roll) * 0.3
    b.sweep = leopard ? 0.75 + 0.3 * Math.cos(beat * 0.55) * work : 1.2 - Math.min(0.7, Math.abs(a.turning) * 0.9) - pose.breath * 0.4
  })
}

export const weddells = kin(PLANS.weddell)
export const crabeaters = kin(PLANS.crabeater)
export const leopards = kin(PLANS.leopard)
export const harbours = kin(PLANS.harbour)
export const ringed = kin(RINGED)
