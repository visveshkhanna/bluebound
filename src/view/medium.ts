import { Vector3, Vector4 } from 'three/webgpu'
import type { Node } from 'three/webgpu'
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  Fn,
  fract,
  length,
  max,
  min,
  mix,
  output,
  positionWorld,
  pow,
  screenCoordinate,
  sin,
  smoothstep,
  step,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { WAVES } from '../sim/waves'
import type { Ground } from './ground'

export const SUN = new Vector3(-0.55, 0.74, 0.4).normalize()

/** TSL twin of waveScale in sim/waves.ts. */
function scaleNode(ground: Node<'float'>): Node<'float'> {
  const t = clamp(ground.negate().div(6), 0, 1).toVar()
  return t.mul(t).mul(float(3).sub(t.mul(2))).mul(0.8).add(min(1, t.mul(6)).mul(0.2))
}

/**
 * Air and water between the eye and whatever is drawn. It is worked out per pixel along the view
 * ray, so a half-submerged view needs no special case and crossing the surface cannot flash.
 */
export class Medium {
  readonly sun = uniform(SUN)
  /** Phase of each wave now, wrapped on the CPU so long sessions keep their precision. */
  private readonly phases = uniform(new Vector4())
  /** Water surface height at the eye. */
  private readonly eyeLevel = uniform(0)
  /** Seabed height below the eye. */
  private readonly eyeGround = uniform(0)

  constructor(private readonly ground: Ground) {}

  update(time: number, eyeLevel: number, eyeGround: number): void {
    const p = WAVES.map((w) => (w.phase - w.omega * time) % (2 * Math.PI))
    this.phases.value.set(p[0]!, p[1]!, p[2]!, p[3]!)
    this.eyeLevel.value = eyeLevel
    this.eyeGround.value = eyeGround
  }

  private angle(i: number, xz: Node<'vec2'>): Node<'float'> {
    const w = WAVES[i]!
    return dot(xz, vec2(w.dx * w.k, w.dz * w.k)).add(this.phases[(['x', 'y', 'z', 'w'] as const)[i]!])
  }

  /** Height of the water surface, the same as surfaceHeight in sim/waves.ts. */
  level(xz: Node<'vec2'>, ground: Node<'float'>): Node<'float'> {
    let y: Node<'float'> = float(0)
    WAVES.forEach((w, i) => (y = y.add(sin(this.angle(i, xz)).mul(w.amplitude))))
    return y.mul(scaleNode(ground))
  }

  /** Slope of the water surface along x and z. Short waves fade out before they alias. */
  slope(xz: Node<'vec2'>, ground: Node<'float'>, distance: Node<'float'>): Node<'vec2'> {
    let s: Node<'vec2'> = vec2(0)
    WAVES.forEach((w, i) => {
      const steep = cos(this.angle(i, xz)).mul(exp(distance.mul(-w.k / 200)))
      s = s.add(vec2(w.dx, w.dz).mul(steep.mul(w.amplitude * w.k)))
    })
    return s.mul(scaleNode(ground))
  }

  sky(direction: Node<'vec3'>): Node<'vec3'> {
    const up = max(direction.y, 0)
    const towardsSun = max(dot(direction, this.sun), 0).toVar()
    const base = mix(vec3(0.52, 0.73, 0.92), vec3(0.06, 0.2, 0.56), pow(up, 0.55))
    return base.add(vec3(1, 0.86, 0.62).mul(pow(towardsSun, 24).mul(0.12)))
  }

  /** Light scattered back by a deep column of water, seen from `depth` metres down. */
  private glow(depth: Node<'float'>, ground: Node<'float'>): Node<'vec3'> {
    const open = smoothstep(1, 14, ground.negate())
    const colour = mix(vec3(0.09, 0.44, 0.47), vec3(0.012, 0.17, 0.34), open)
    return colour.mul(exp(vec3(0.17, 0.05, 0.03).mul(depth.negate())))
  }

  /** What the underside of the surface reflects outside the window to the sky. */
  underside(ground: Node<'float'>): Node<'vec3'> {
    return this.glow(float(1.5), ground).mul(1.15)
  }

  /** Colour as it reaches the eye. `level` and `ground` are the water and seabed heights there. */
  seen(
    colour: Node<'vec3'>,
    position: Node<'vec3'>,
    level: Node<'float'>,
    ground: Node<'float'>,
    hazy: Node<'float'> = float(1),
  ): Node<'vec3'> {
    return Fn(() => {
      const ray = position.sub(cameraPosition).toVar()
      const distance = length(ray).toVar()
      const eye = cameraPosition.y.sub(this.eyeLevel).toVar()
      const end = position.y.sub(level).toVar()
      const eyeDepth = max(eye.negate(), 0).toVar()
      const endDepth = max(end.negate(), 0).toVar()
      const wet = distance.mul(eyeDepth.add(endDepth)).div(max(abs(eye).add(abs(end)), 1e-4)).toVar()

      const clear = (g: Node<'float'>) => mix(float(7), float(20), smoothstep(1.5, 9, g.negate()))
      const byEye = exp(max(eye, 0).negate()).toVar()
      const visibility = mix(clear(ground), clear(this.eyeGround), byEye.mul(0.5)).toVar()
      // Seen from the air, scattered light still carries the shape of the bottom.
      const range = visibility.mul(mix(float(1), float(2.4), smoothstep(0, 5, eye))).toVar()
      const reach = min(wet.div(range), 1).toVar()
      const murk = pow(wet.div(range), 1.4).mul(3.2)
      const passed = exp(vec3(0.16, 0.02, 0.012).mul(wet).add(murk).negate())
      // Beyond the range only water near the eye is seen, so the distance settles on one colour.
      const column = mix(ground, this.eyeGround, byEye.mul(mix(float(0.5), float(1), reach)))
      const lit = mix(eyeDepth, endDepth, min(range.mul(0.5).div(max(wet, 1e-3)), 1))
      // Water glows brighter overhead than below, which tells a diver which way is up.
      const lean = mix(float(1), ray.y.div(max(distance, 1e-3)).mul(0.5).add(0.95), step(eye, 0).mul(reach))
      const scattered = this.glow(eyeDepth.add(lit).mul(0.5), column).mul(lean)
      const sunlit = colour.mul(exp(vec3(0.2, 0.035, 0.025).mul(endDepth.negate())))

      const air = max(distance.sub(wet), 0).mul(hazy)
      const haze = float(1).sub(exp(pow(air.div(3800), 1.6).negate()))
      const horizon = this.sky(vec3(ray.x, 0, ray.z).div(max(length(ray.xz), 1e-3)))
      const fromAir = mix(mix(scattered, sunlit, passed), horizon, haze)
      const fromWater = mix(scattered, mix(sunlit, horizon, haze), passed)
      // A trace of noise hides banding in the smooth blues.
      const grain = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5)
      return mix(fromWater, fromAir, step(0, eye)).mul(grain.mul(0.022).add(1))
    })() as unknown as Node<'vec3'>
  }

  /** Applied to every ordinary material through scene.fogNode. */
  fog(): Node<'vec4'> {
    const ground = varying(this.ground.height(positionWorld.xz))
    const level = varying(this.level(positionWorld.xz, this.ground.height(positionWorld.xz)))
    return vec4(this.seen(output.rgb, positionWorld, level, ground), output.a)
  }
}
