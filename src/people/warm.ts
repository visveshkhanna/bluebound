import type { Node, Texture } from 'three/webgpu'
import { abs, clamp, cos, float, fract, length, max, mix, smoothstep, step, texture, vec2, vec3 } from 'three/tsl'
import type { Member } from './cast'
import { Chance } from './chance'

type Float = Node<'float'>
type Vec3 = Node<'vec3'>

/** Values of a top's pattern that stand for whole outfits. */
export const PARKA = 6
export const DRYSUIT = 7

const COATS: readonly Member['top'][] = [[0.5, 0.035, 0.02], [0.62, 0.3, 0.02], [0.02, 0.09, 0.26], [0.56, 0.13, 0.015], [0.02, 0.17, 0.19], [0.5, 0.035, 0.02], [0.035, 0.05, 0.08]]
const TROUSERS: readonly Member['top'][] = [[0.018, 0.02, 0.024], [0.03, 0.036, 0.05], [0.05, 0.052, 0.05]]
const KNITS: readonly Member['top'][] = [[0.3, 0.05, 0.05], [0.5, 0.45, 0.36], [0.03, 0.07, 0.17], [0.55, 0.33, 0.06], [0.07, 0.08, 0.09], [0.05, 0.2, 0.17]]
const PANELS: readonly Member['top'][] = [[0.55, 0.06, 0.015], [0.02, 0.13, 0.36], [0.6, 0.4, 0.03], [0.1, 0.12, 0.13]]

/** The same people dressed for a landing in the ice: most in parkas, and a few in dry suits for the water. */
export function wrapUp(cast: readonly Member[], seed: number, ashore = 11, divers = 8): Member[] {
  const from = new Chance(seed ^ 0x1ce)
  const fit = cast.filter((m) => !m.guard && m.age < 0.6 && m.full < 0.5)
  const wet = new Set(fit.slice(0, divers))
  const dry = new Set(cast.filter((m) => !wet.has(m)).slice(0, ashore))
  return cast.filter((m) => wet.has(m) || dry.has(m)).map((m) => {
    const swims = wet.has(m)
    return {
      ...m, warm: swims ? 'dry' : 'parka', dressed: false, guard: false, chair: false, snorkel: false, glasses: !swims && from.next() < 0.6,
      trunks: 'short', onePiece: false, sleeve: 0, hat: swims ? undefined : 'beanie', tint: 0, softness: 1,
      top: from.pick(swims ? PANELS : COATS), topPattern: swims ? DRYSUIT : PARKA, bottom: from.pick(TROUSERS), bottomPattern: 0, accent: from.pick(KNITS),
    } satisfies Member
  })
}

interface Body {
  /** A point of the body as modelled, in metres. */
  p: Vec3
  /** 1 for a man's body. */
  man: Float
  /** Middle of the eyes: height, and how far forward along z. */
  eye: Float
  front: Float
}

function zones({ p, man, eye, front }: Body) {
  const x = abs(p.x).toVar()
  const tall = mix(float(1.72), float(1.8), man).toVar()
  const neck = tall.sub(mix(float(0.29), float(0.266), man)).toVar()
  const arm = x.add(float(1.4).sub(p.y).mul(0.27)).toVar()
  const sleeve = mix(float(0.595), float(0.65), man)
  const onArm = smoothstep(0.24, 0.3, arm).mul(step(0.62, p.y)).toVar()
  const glove = step(sleeve, arm).mul(onArm).toVar()
  const oval = length(vec2(x.div(0.06), p.y.sub(eye.sub(0.028)).div(0.084)))
  const face = smoothstep(1.04, 0.96, oval).mul(step(p.z, front.add(0.06))).toVar()
  return { x, tall, neck, arm, sleeve, onArm, glove, face }
}

/** How far outfits stand off the body, in metres. */
export function bulk(body: Body, kind: Float): Float {
  const { p } = body
  const { neck, onArm, glove, face, arm, sleeve } = zones(body)
  const coat = smoothstep(0.765, 0.785, p.y).mul(smoothstep(neck.add(0.066), neck.add(0.056), p.y))
  const puff = abs(cos(mix(p.y, arm, onArm).mul(44))).mul(0.006)
  const jacket = coat.mul(mix(float(0.034), float(0.02), onArm).add(puff)).mul(float(1).sub(glove))
  const cuffs = glove.mul(smoothstep(sleeve.add(0.03), sleeve, arm).mul(0.012).add(0.005))
  const boot = smoothstep(0.31, 0.3, p.y).mul(0.016)
  const legs = smoothstep(0.785, 0.765, p.y).mul(0.016).mul(float(1).sub(onArm))
  const parka = max(max(jacket, cuffs), max(legs, boot))
  const hood = smoothstep(neck.sub(0.02), neck.add(0.02), p.y)
  const loose = mix(float(0.012), float(0.005), max(hood, glove)).mul(float(1).sub(face))
  const suit = max(loose, smoothstep(0.13, 0.12, p.y).mul(0.012))
  return mix(float(0), mix(parka, suit, step(DRYSUIT - 0.5, kind)), step(PARKA - 0.5, kind)) as Float
}

/** What is seen of an outfit: its colour, how much of the body it hides, and how rough it is. */
export function outfit(body: Body, kind: Float, main: Vec3, second: Vec3, noise: Texture, seed: Float) {
  const { p } = body
  const { x, neck, arm, sleeve, onArm, glove, face } = zones(body)
  const line = (d: Float, wide: number) => smoothstep(wide, wide * 0.3, abs(d))
  const worn = texture(noise, vec2(p.x.add(p.z).mul(1.3).add(seed), p.y.mul(1.1))).toVar()
  const black = vec3(0.014, 0.016, 0.019)

  // A quilted coat to the hips, with a standing collar, over waterproof trousers and rubber boots.
  const along = mix(p.y, arm, onArm)
  const quilt = abs(cos(along.mul(44))).toVar()
  const tuck = smoothstep(0.0, 0.34, quilt).mul(0.42).add(0.58).mul(fract(along.mul(14.006).add(0.5)).mul(0.28).add(0.84))
  const zip = line(x, 0.007).mul(step(p.z, 0))
  const yoke = step(neck.sub(0.13), p.y).mul(float(1).sub(onArm))
  const coat = mix(mix(main.mul(tuck), main.mul(0.55), yoke.mul(0.5)), black, max(zip, line(p.y.sub(0.79), 0.012)))
  const onCoat = step(0.775, p.y).mul(float(1).sub(glove))
  const boot = step(p.y, 0.305)
  const legs = mix(second.mul(line(x.sub(0.15), 0.004).mul(0.5).add(1)), mix(black, vec3(0.05, 0.055, 0.03), step(0.5, seed)), boot)
  const parka = mix(mix(legs, coat, onCoat), black, glove)
  const parkaCover = smoothstep(neck.add(0.062), neck.add(0.058), p.y)

  // A membrane suit with a hood that leaves the face free.
  const shoulders = smoothstep(neck.sub(0.19), neck.sub(0.185), p.y.sub(x.mul(0.16))).mul(step(p.y, neck.sub(0.015)))
  const flank = smoothstep(0.135, 0.14, x.sub(p.y.sub(1.1).mul(0.12))).mul(float(1).sub(onArm)).mul(step(0.5, p.y))
  const diagonal = line(p.y.sub(neck.sub(0.2)).sub(p.x.mul(0.75)), 0.008).mul(step(p.z, 0)).mul(step(x, 0.17))
  const band = max(line(arm.sub(sleeve.sub(0.17)), 0.014).mul(onArm), line(p.y.sub(0.47), 0.016).mul(float(1).sub(onArm)))
  const cuff = max(line(arm.sub(sleeve), 0.018).mul(onArm), line(p.y.sub(neck), 0.02))
  const shell = mix(vec3(0.03, 0.035, 0.043), main, max(shoulders, flank.mul(0.9)))
  const suit = mix(mix(mix(shell, vec3(0.42, 0.44, 0.44), band), vec3(0.15, 0.13, 0.06), diagonal), black, max(max(glove, cuff), max(step(neck, p.y), step(p.y, 0.13))))
  const dry = step(DRYSUIT - 0.5, kind)
  const on = step(PARKA - 0.5, kind)
  const cover = on.mul(mix(parkaCover, float(1).sub(face), dry)).toVar()
  const colour = mix(parka, suit, dry).mul(worn.b.sub(0.5).mul(0.3).add(1))
  return { cover: clamp(cover) as Float, colour: colour as Vec3, creases: worn.rg.sub(0.5).mul(mix(float(0.5), float(0.85), dry)).mul(cover) }
}
