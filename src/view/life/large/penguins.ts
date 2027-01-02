import { MeshStandardNodeMaterial } from 'three/webgpu'
import { abs, clamp, float, length, max, mix, normalGeometry, normalView, positionGeometry, smoothstep, step, texture, varying, vec2, vec3 } from 'three/tsl'
import { CLOSE } from '../../shadows'
import type { LoadKin } from './kin'
import { herdOf, loft, mirrored, ruffled, seal, Supple, type Ring, type V3, type V4 } from './supple'

const { sin, PI, min } = Math
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** A gentoo from bill to tail is one unit, swimming, with its back up. */
const NECK = 0.27
const EYE = [0.043, 0.014, 0.392] as const

function shape(fine: boolean) {
  const around = fine ? 28 : 12, between = fine ? 4 : 1
  const head = (z: number) => smooth(NECK - 0.07, NECK + 0.06, z)
  const body = loft([
    [0.44, -0.001, 0.008, 0.012, 0.01], [0.428, 0.001, 0.028, 0.03, 0.022], [0.405, 0.002, 0.044, 0.046, 0.036], [0.37, 0, 0.053, 0.056, 0.047], [0.325, -0.003, 0.052, 0.057, 0.052],
    [0.275, -0.004, 0.06, 0.062, 0.062], [0.21, -0.004, 0.09, 0.082, 0.09], [0.12, -0.006, 0.122, 0.104, 0.118], [0.02, -0.008, 0.14, 0.116, 0.134],
    [-0.1, -0.008, 0.142, 0.114, 0.136], [-0.2, -0.004, 0.126, 0.1, 0.118], [-0.28, 0.004, 0.092, 0.074, 0.08], [-0.335, 0.012, 0.052, 0.04, 0.04], [-0.37, 0.016, 0.034, 0.018, 0.016], [-0.5, 0.012, 0.022, 0.005, 0.005],
  ] satisfies Ring[], around, between, (_, __, z) => [0, head(z), smooth(-0.2, -0.45, z), 0])
  const upper = loft([[0.5, -0.006, 0.0025, 0.003, 0.002], [0.487, 0.001, 0.0062, 0.006, 0.004], [0.46, 0.004, 0.009, 0.009, 0.005], [0.428, 0.006, 0.014, 0.015, 0.007], [0.41, 0.006, 0.016, 0.016, 0.008]], fine ? 12 : 6, fine ? 3 : 1, () => [0, 1, 0, 0])
  const lower = loft([[0.487, -0.006, 0.003, 0.002, 0.003], [0.46, -0.005, 0.0076, 0.003, 0.006], [0.42, -0.005, 0.014, 0.004, 0.011], [0.4, -0.005, 0.015, 0.004, 0.012]], fine ? 12 : 6, fine ? 2 : 1, () => [0, 1, 0, 2])
  // A flipper is stiff, and broadest past the elbow.
  const long = 0.34
  const wing = loft([[0, 0, 0.018, 0.012, 0.012], [0.12, 0, 0.034, 0.011, 0.011], [0.34, 0, 0.042, 0.0085, 0.0085], [0.62, 0, 0.037, 0.0065, 0.0065], [0.86, 0, 0.025, 0.0045, 0.0045], [0.97, 0, 0.012, 0.003, 0.003], [1, 0, 0.003, 0.001, 0.001]], fine ? 14 : 6, fine ? 3 : 1, () => [0, 0, 0, 0])
  const w = wing.getAttribute('position'), r = wing.getAttribute('rig')
  for (let i = 0; i < w.count; i++) {
    const out = w.getZ(i), broad = w.getX(i)
    // Swept back a little towards the tip.
    w.setXYZ(i, 0.088 + out * long, 0.02 + w.getY(i), 0.15 - broad - 0.07 * out * out)
    r.setXYZW(i, 0.1 + 0.9 * out, 0, 0, 0)
  }
  const foot = loft([[0, 0, 0.012, 0.012, 0.012], [0.3, 0, 0.014, 0.01, 0.01], [0.5, 0, 0.022, 0.008, 0.007], [0.8, 0, 0.042, 0.0055, 0.005], [1, 0, 0.05, 0.003, 0.003]], fine ? 14 : 6, 2, () => [0, 0, 0, 1])
  const f = foot.getAttribute('position')
  for (let i = 0; i < f.count; i++) {
    const out = f.getZ(i)
    const toes = out > 0.9 ? 0.012 * Math.cos((f.getX(i) / 0.05) * PI * 3) : 0
    f.setXYZ(i, 0.052 + f.getX(i), -0.045 + f.getY(i), -0.285 - out * 0.125 - toes)
  }
  const bits = [body, upper, lower, wing, mirrored(wing), foot, mirrored(foot)]
  return seal(bits)
}

function plumage(noise: Parameters<typeof texture>[0]) {
  const material = new MeshStandardNodeMaterial()
  const p = varying(positionGeometry) as unknown as V3
  const n = varying(normalGeometry) as unknown as V3
  const part = Supple.parts().toVar() as V4
  const looks = Supple.looks().toVar() as V4
  const chick = looks.z
  const wing = step(0.05, abs(part.x)).toVar()
  const foot = step(0.5, abs(part.w)).mul(step(abs(part.w), 1.2)).toVar()
  const grain = texture(noise, vec2(p.x.add(p.y).mul(9), p.z.mul(5))).toVar() as unknown as V4
  const fleck = texture(noise, vec2(p.x.sub(p.y).mul(33), p.z.mul(14))).toVar() as unknown as V4
  const ragged = grain.b.sub(0.5).mul(0.012)

  const black = mix(vec3(0.012, 0.014, 0.019), vec3(0.03, 0.036, 0.048), fleck.b)
  const white = vec3(0.86, 0.86, 0.83).mul(fleck.b.mul(0.14).add(0.9))
  // White from the throat to the tail, with the line of the back along the flanks.
  const side = p.y.add(smoothstep(0.1, 0.27, p.z).mul(0.03)).sub(smoothstep(-0.2, -0.36, p.z).mul(0.045)).add(ragged)
  const belly = smoothstep(0.016, 0.006, side).mul(smoothstep(0.276, 0.262, p.z.add(ragged).sub(p.y.mul(0.35))))
  let colour = mix(black, white, belly)
  // A band over the head that widens to a patch above each eye, and a few white flecks behind it.
  const up = p.y.sub(0.018)
  const band = smoothstep(0.003, -0.003, abs(p.z.sub(0.377)).sub(mix(float(0.02), float(0.008), smoothstep(0.018, 0.05, up)))).mul(smoothstep(0, 0.006, up))
  const flecks = smoothstep(0.66, 0.78, fleck.a).mul(smoothstep(0.3, 0.33, p.z)).mul(smoothstep(0.37, 0.35, p.z)).mul(smoothstep(0.01, 0.03, p.y))
  colour = mix(colour, white, max(band, flecks.mul(0.5)).mul(step(p.z, 0.415)))
  // White rings and a dark brown eye.
  const eye = length(vec3(abs(p.x).sub(EYE[0]), p.y.sub(EYE[1]), p.z.sub(EYE[2]))).toVar()
  colour = mix(colour, vec3(0.62, 0.62, 0.6), smoothstep(0.0098, 0.0088, eye))
  const ball = smoothstep(0.0076, 0.0068, eye).toVar()
  colour = mix(colour, vec3(0.018, 0.009, 0.005), ball)
  // An orange bill, dark along its top and at its tip.
  const bill = smoothstep(0.427, 0.433, p.z.add(smoothstep(0.012, 0, abs(p.y)).mul(0.006))).toVar()
  const horn = mix(vec3(0.72, 0.115, 0.022), vec3(0.02, 0.016, 0.018), max(smoothstep(0.0075, 0.011, p.y), smoothstep(0.486, 0.493, p.z)))
  colour = mix(colour, mix(horn, vec3(0.1, 0.06, 0.05), chick.mul(0.7)), bill)
  // Orange feet.
  colour = mix(colour, mix(vec3(0.66, 0.16, 0.045), vec3(0.3, 0.1, 0.05), fleck.b), foot)
  // Flippers: dark above with a white hem behind, pale below.
  const out = abs(p.x).sub(0.088).div(0.34)
  const hem = smoothstep(0.02, 0.026, float(0.15).sub(p.z).sub(out.mul(out).mul(0.07)))
  colour = mix(colour, mix(mix(black, white, hem.mul(0.9)), mix(white, vec3(0.45, 0.25, 0.22), 0.2), step(n.y, -0.15)), wing)
  // Chicks wear grey down above and white below until they are nearly grown.
  const down = mix(vec3(0.2, 0.21, 0.225), vec3(0.72, 0.72, 0.7), smoothstep(0.03, -0.02, p.y.sub(smoothstep(0.26, 0.3, p.z).mul(0.03)))).mul(fleck.b.mul(0.5).add(0.72))
  colour = mix(colour, down, chick.mul(float(1).sub(max(max(bill, ball), foot))))
  material.colorNode = colour.mul(clamp(looks.x, 0.8, 1.15))
  material.roughnessNode = mix(mix(float(0.86), float(0.95), chick), float(0.12), ball).sub(bill.mul(0.25))
  material.normalNode = ruffled(normalView as unknown as V3, fleck.rgb as unknown as V3, mix(float(0.16), float(0.5), chick).mul(float(1).sub(max(ball, bill))))
  return material
}

/** Gentoo penguins, modelled here. */
export const gentoos: LoadKin = (_, stage) => {
  const supple = new Supple(
    [{ shape: shape(true), until: 26 }, { shape: shape(false), until: 620 }], 130,
    { shoulder: [0.088, 0.02, 0.14], neck: [-0.004, NECK], hinge: [-0.003, 0.405], hip: [0.05, -0.04, -0.285] }, plumage(stage.noise),
  )
  supple.object.traverse((o) => o.layers.enable(CLOSE))
  return herdOf(supple, (a, b, at, turn, { time }) => {
    const { pose, beat } = a
    const up = 1 - pose.moving
    const upright = up * (1 - pose.lift * 0.86) * (1 - pose.shift)
    const resting = up * pose.lift
    b.kind = Number(a.nest === 'chick')
    b.full = b.kind ? 1.3 : a.nest ? 1.07 : 1
    // Leans back a little to balance, and rocks from foot to foot.
    const pace = min(1, a.speed * 2.4) * upright
    const rock = sin(beat) * 0.13 * pace
    turn.x -= upright * (1.4 - 0.06 * pace + 0.05 * sin(time * 0.7 + b.seed * 9)) + resting * 0.12
    turn.z += rock
    at.y += Math.abs(Math.cos(beat)) * 0.012 * pace - resting * 0.26 * a.length
    b.stand = up * (1 - pose.shift)
    b.step = Math.cos(beat) * pace
    const preen = pose.dive * upright
    const call = pose.stretch * upright
    b.nod = -upright * 1.32 * (1 - call) - resting * 0.12 + call * 0.14 + 0.05 * sin(time * 1.3 + b.seed * 20) * up + pose.breath * 0.75
    b.nod -= preen * 0.5
    b.turn = pose.look * (1 - pose.moving * 0.8) + preen * (1.25 + 0.35 * sin(time * 3.1 + b.seed * 7)) * (b.seed > 0.5 ? 1 : -1)
    // Wings row both ways under water. On land they hang, and go out for balance and in a display.
    const row = sin(beat) * 0.72 * (0.25 + 0.75 * pose.effort) * pose.moving * (1 - pose.breath * 0.8)
    b.flap = row + up * (0.1 + 0.32 * pace + 0.55 * call + 0.1 * sin(beat) * pace - 0.5 * pose.effort * sin(time * 16)) - pose.breath * 0.15
    b.sweep = up * (1.28 - 0.25 * pace - 0.3 * call) + pose.moving * (0.35 + 0.18 * Math.cos(beat)) + pose.breath * 0.55
    b.swayY = pose.moving * 0.02 * sin(beat - 1) + upright * 0.03
    b.jaw = a.jaw * 0.4
    b.flat = pose.shift * 0.5 + resting * 0.35
  })
}
