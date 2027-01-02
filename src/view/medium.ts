import { Vector2, Vector3, type DirectionalLight, type Material, type Node, type NodeBuilder, type NodeFrame, type PerspectiveCamera } from 'three/webgpu'
import {
  abs,
  cameraPosition,
  dot,
  exp,
  float,
  Fn,
  If,
  fract,
  length,
  max,
  min,
  mix,
  normalize,
  normalWorld,
  output,
  select,
  positionWorld,
  pow,
  reflect,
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
import type { RiverInfo } from '../site/river'
import type { WaterLook } from '../site/site'
import type { Sea } from '../sim/waves'
import type { Ground } from './ground'
import type { SkyLight } from './sky'
import type { Ripples } from './water/ripples'
import type { Shore } from './water/shore'
import { SwellNodes } from './water/swell'

type Rgb = readonly [number, number, number]

/** Warm water over a reef. Red goes first. */
export const TROPICAL: WaterLook = {
  clear: [7, 20],
  look: [0.3, 0.045, 0.026],
  down: [0.24, 0.042, 0.027],
  glow: [[0.04, 0.2, 0.25], [0.01, 0.09, 0.2]],
  beam: [0.14, 0.5 / 0.93, 0.6 / 0.82],
  ripple: 1,
}

/** Marks the skin of a large animal, `size` metres long. See `bulk` in the medium. */
export function makeBulky(material: Material, size: number): void {
  const key = material.customProgramCacheKey.bind(material)
  material.userData.bulk = size
  material.customProgramCacheKey = () => `${key()} bulk`
}

/**
 * Air and water between the eye and whatever is drawn. It is worked out per pixel along the view
 * ray, so a half-submerged view needs no special case and crossing the surface cannot flash.
 */
export class Medium {
  readonly clarity = uniform(1)
  readonly silt = uniform(0)
  readonly swell: SwellNodes
  /** Water surface height at the eye. */
  readonly eyeLevel = uniform(0)
  /** Seabed height below the eye. */
  private readonly eyeGround = uniform(0)
  /** How much of the sky above the eye is hidden by plants, 0 to 1. */
  readonly canopy = uniform(0)
  /** 0 to 1, how far the eye is in under a sheet of ice. */
  readonly iced = uniform(0)
  /** Where the eye is. */
  readonly eye = cameraPosition
  /** How much light plants let in at a place on the surface, where there are any. */
  openAbove?: (at: Node<'vec2'>) => Node<'float'>
  /** Share of daylight at the eye, which is less in a cave. */
  readonly eyeOpen = uniform(1)
  /** The dive torch. */
  torch?: { torch: Node<'float'>; source: Node<'vec3'>; aim: Node<'vec3'> }
  /** How the water slopes at the eye, along x and z. */
  private readonly eyeSlope = uniform(new Vector2())
  private readonly forward = uniform(new Vector3())
  private readonly near = uniform(0.08)
  /**
   * Length of the large animal being drawn. Most light lost to haze is only bent a little, which
   * blurs small things away but leaves a large shape standing long after its markings are gone.
   */
  private readonly bulk = uniform(1).onObjectUpdate(({ material }: NodeFrame) => material!.userData.bulk as number)
  readonly time = uniform(0)
  /** Heights of the bed and of the water at what is drawn. Kept, so that each corner works them out once and not for every use. */
  private readonly bed: Node<'float'>
  private readonly surface: Node<'float'>
  /** Share of brown river water at what is drawn and at the eye, in a river. */
  private readonly brown: Node<'float'> | undefined
  private readonly eyeBrown = uniform(0)
  /** Share of daylight at what is drawn, where there are caves. */
  private readonly daylit: Node<'float'> | undefined

  constructor(
    private readonly ground: Ground,
    sea: Sea,
    readonly sky: SkyLight,
    private readonly ripples: Ripples,
    private readonly shore: Shore,
    readonly water: WaterLook,
  ) {
    this.swell = new SwellNodes(sea)
    const at = positionWorld.xz
    const bed = ground.height(at).toVar()
    this.bed = varying(bed)
    this.surface = varying(this.swell.height(at, bed))
    // Spring water fills the shafts, and the river slides over it.
    if (ground.river) this.brown = varying(ground.brown(at).mul(smoothstep(-7, -5, positionWorld.y)), 'vBrown')
    if (ground.site.caves) this.daylit = varying(ground.daylight(positionWorld), 'vDaylit')
  }

  update(time: number, camera: PerspectiveCamera, eyeLevel: number, eyeGround: number, slope: { x: number; z: number }): void {
    this.swell.setTime(time)
    this.sky.setTime(time)
    this.eyeLevel.value = eyeLevel
    this.eyeGround.value = eyeGround
    this.eyeSlope.value.set(slope.x, slope.z)
    this.near.value = camera.near
    this.eyeOpen.value = this.ground.site.caves?.openAt(camera.position.x, camera.position.y, camera.position.z) ?? 1
    this.time.value = time % 1000
    if (this.ground.river) this.eyeBrown.value = this.ground.river.brownAt(camera.position.x, camera.position.z, camera.position.y)
    camera.getWorldDirection(this.forward.value)
  }

  /**
   * How far above the water the glass of the lens is, where a view in this direction passes it.
   * Each pixel belongs to air or water by this, so the water line runs across the picture.
   */
  lensHeight(direction: Node<'vec3'>, eye: Node<'vec3'> = cameraPosition): Node<'float'> {
    const glass = direction.mul(this.near.div(max(dot(direction, this.forward), 0.05))).toVar()
    const along = glass.x.sub(glass.z).mul(70).toVar()
    const wobble = sin(along.add(this.time.mul(2.3)))
      .add(sin(along.mul(2.37).sub(this.time.mul(3.7))).mul(0.5))
      .add(sin(along.mul(5.13).add(this.time.mul(5.9))).mul(0.16))
      .mul(0.0007)
    return eye.y.add(glass.y).sub(this.eyeLevel).sub(dot(glass.xz, this.eyeSlope)).add(wobble)
  }

  /** Endless water in this direction. */
  beyond(direction: Node<'vec3'>): Node<'vec3'> {
    const end = cameraPosition.add(direction.mul(900)).toVar()
    const sunk = max(this.lensHeight(direction).negate(), 0)
    return this.seen(vec3(0), end, end.y.add(sunk), this.eyeGround, undefined, this.eyeBrown)
  }

  /** Light scattered back by a long stretch of water, seen from `depth` metres down. */
  glow(depth: Node<'float'>, ground: Node<'float'>, brown?: Node<'float'>): Node<'vec3'> {
    const open = smoothstep(1, 12, this.swell.level.sub(ground))
    const shallow = this.stained(this.water.glow[0], (s) => s.glow[0], brown)
    const colour = mix(shallow, this.stained(this.water.glow[1], (s) => s.glow[1], brown), open)
    return colour.mul(this.sky.light.water).mul(exp(this.stained(this.water.down, (s) => s.down, brown).mul(depth.negate())))
  }

  /** A property of the water, where part of it is brown. */
  private stained(clear: Rgb, of: (stain: RiverInfo['stain']) => Rgb, brown?: Node<'float'>): Node<'vec3'> {
    const { river } = this.ground
    return river && brown ? mix(vec3(...clear), vec3(...of(river.info.stain)), brown) : vec3(...clear)
  }

  /** Metres at which things disappear into the blue. */
  private clear(ground: Node<'float'>, brown?: Node<'float'>): Node<'float'> {
    const clear = mix(float(this.water.clear[0]), float(this.water.clear[1]), smoothstep(1.5, 9, this.swell.level.sub(ground))).mul(this.clarity).mul(this.silt.oneMinus().pow(2).mul(0.97).add(0.03))
    const { river } = this.ground
    // Halfway to brown is most of the way to murky.
    return river && brown ? float(1).div(mix(float(1).div(clear), float(1 / river.info.stain.clear), brown)) : clear
  }

  /** Tint of the light in a cave, where `open` of the daylight gets in. Most of it has come through the water. */
  dim(open: Node<'float'>): Node<'vec3'> {
    return vec3(pow(open, 1.5), pow(open, 1.12), pow(open, 0.95))
  }

  /**
   * Colour as it reaches the eye. `level` and `ground` are the water and seabed heights at the
   * thing seen, which lies in air where it is above `level`.
   */
  seen(colour: Node<'vec3'>, position: Node<'vec3'>, level: Node<'float'>, ground: Node<'float'>, open?: Node<'float'>, there = this.brown, bulk?: Node<'float'>): Node<'vec3'> {
    return Fn(() => {
      const ray = position.sub(cameraPosition).toVar()
      const distance = length(ray).toVar()
      const direction = ray.div(max(distance, 1e-3)).toVar()
      const eye = this.lensHeight(direction).toVar()
      const end = position.y.sub(level).toVar()
      const above = step(0, eye).toVar()
      const eyeDepth = max(eye.negate(), 0).toVar()
      const endDepth = max(end.negate(), 0).toVar()
      const wet = distance.mul(eyeDepth.add(endDepth)).div(max(abs(eye).add(abs(end)), 1e-4)).toVar()

      // From the air only the water at the far end is looked through, from below all there is on the way.
      // Far off, the water near the eye has the last word.
      const brown = there && mix(there, mix(this.eyeBrown, there, smoothstep(12, 46, distance).oneMinus().mul(0.5)), step(eye, 0)).toVar()
      const byEye = exp(max(eye, 0).negate()).toVar()
      const visibility = mix(this.clear(ground, brown), this.clear(this.eyeGround, brown), byEye.mul(0.5)).toVar()
      // Seen from the air, scattered light still carries the shape of the bottom.
      const range = visibility.mul(mix(float(1), float(2.4), smoothstep(0, 4, eye))).toVar()
      const reach = min(wet.div(range), 1).toVar()
      const murk = pow(wet.div(bulk ? range.mul(bulk.sqrt().mul(0.62).add(1).min(3.2)) : range), 1.4).mul(3.2)
      const passed = exp(this.stained(this.water.look, (s) => s.look, brown).mul(wet).add(murk).negate())
      // Beyond the range only water near the eye is seen, so the distance settles on one colour.
      const column = mix(ground, this.eyeGround, byEye.mul(mix(float(0.5), float(1), reach)))
      const lit = mix(eyeDepth, endDepth, min(range.mul(0.5).div(max(wet, 1e-3)), 1))
      // Water glows brighter overhead than below, which tells a diver which way is up, and brighter towards the sun.
      const { sun, night } = this.sky.light
      const towards = max(dot(direction, sun).mul(night.mul(-2).add(1)), 0)
      const lean = direction.y.mul(0.8).add(1).add(pow(towards, 4).mul(0.5))
      const shade = vec3(1).toVar()
      if (this.ground.site.caves) {
        const sunny = open ?? float(1)
        If(this.eyeOpen.mul(sunny).lessThan(0.999), () => {
          // A cave too far off to be seen does not darken the water in front of it.
          shade.assign(this.dim(this.eyeOpen.mul(mix(sunny, max(sunny, this.eyeOpen), reach)).sqrt()))
        })
      }
      // Little of the glow leaves the water again, so from the air the deep looks dark.
      const scattered = this.glow(eyeDepth.add(lit).mul(0.5), column, brown).mul(mix(mix(float(1), lean, reach), float(0.34), above.mul(smoothstep(0, 1.5, eye))))
        .mul(shade)
        // Under plants the water is dim, and the light that is left has come through brown leaves.
        .mul(mix(vec3(1), vec3(0.8, 0.62, 0.42), this.canopy.mul(night.mul(-0.85).add(1))))
        .mul(mix(vec3(1), vec3(0.3, 0.5, 0.6), this.iced))
      const sunlit = colour.mul(exp(this.stained(this.water.down, (s) => s.down, there).mul(endDepth.negate())))

      const air = max(distance.sub(wet), 0)
      const haze = float(1).sub(exp(pow(air.div(this.sky.light.visibility), 1.3).negate()))
      const horizon = vec3(0).toVar()
      If(air.greaterThan(8), () => {
        horizon.assign(this.sky.haze(direction))
        if (open) horizon.mulAssign(this.dim(open))
      })
      const fromAir = mix(mix(scattered, sunlit, passed), horizon, haze)
      const fromWater = mix(scattered, mix(sunlit, horizon, haze), passed)
      // A trace of noise hides banding in the smooth blues.
      const grain = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5)
      return mix(fromWater, fromAir, above).mul(grain.mul(0.016).add(1))
    })() as unknown as Node<'vec3'>
  }

  /** How much light the sides of an animal get. Far under, it falls steeply through the surface, and over deep water little comes back up. */
  private belly(level: Node<'float'>, ground: Node<'float'>): Node<'float'> {
    const over = exp(positionWorld.y.sub(ground).max(0).mul(-0.3)).oneMinus()
    const under = smoothstep(0.2, 3, level.sub(positionWorld.y))
    const torch = this.torch?.torch ?? float(0)
    const up = normalWorld.y
    const shade = smoothstep(-0.9, 0.2, up).mul(0.44).add(smoothstep(0.1, 0.9, up).mul(1.2)).add(0.38)
    return mix(float(1), shade, over.mul(under).mul(torch.oneMinus()))
  }

  /** Applied to every ordinary material through scene.fogNode. */
  fog(): Node<'vec4'> {
    return Fn((builder: NodeBuilder) => {
      const at = positionWorld.xz
      const ground = this.bed.toVar()
      const level = this.surface.toVar()
      const colour = output.rgb.toVar()
      const open = float(1).toVar()
      if (this.ground.site.caves) {
        // For each corner and not each pixel, which would take one texture too many on people.
        // At the rim of a triangle that can overshoot, and a power of less than 0 is no colour at all.
        open.assign(this.daylit!.clamp(0, 1))
        If(open.lessThan(0.999), () => {
          const lit = this.dim(open).toVar()
          if (this.torch) {
            const { torch, source, aim } = this.torch
            const beam = positionWorld.sub(source).toVar()
            lit.assign(mix(lit, vec3(1), smoothstep(0.93, 0.98, dot(normalize(beam), aim)).mul(torch)))
          }
          colour.mulAssign(lit)
        })
      }

      // Sand the last wave reached is darker, and shines until it dries.
      const view = normalize(cameraPosition.sub(positionWorld)).toVar()
      const low = smoothstep(0.07, 0.02, positionWorld.y.sub(ground)).mul(smoothstep(1.6, 1, positionWorld.y.sub(this.swell.level)))
      const wet = this.shore.wet(at).mul(low).mul(smoothstep(0.7, 0.93, normalWorld.y)).mul(smoothstep(-0.06, 0, positionWorld.y.sub(level))).mul(open).mul(this.ground.river ? 0.3 : 1).toVar()
      colour.mulAssign(mix(vec3(1), vec3(0.5, 0.46, 0.44), smoothstep(0, 0.45, wet)))
      If(wet.greaterThan(0.35), () => {
        const normal = normalize(mix(vec3(0, 1, 0), normalWorld, 0.35)).toVar()
        const fresnel = pow(float(1).sub(max(dot(view, normal), 0)), 5).mul(0.9).add(0.03)
        const mirror = reflect(view.negate(), normal).toVar()
        const sheen = this.sky.radiance(vec3(mirror.x, max(mirror.y, 0.02), mirror.z), float(3.5))
        colour.assign(mix(colour, sheen, fresnel.mul(smoothstep(0.35, 0.95, wet)).mul(0.85)))
      })

      const bulky = builder.material?.userData.bulk !== undefined
      if (bulky) colour.mulAssign(this.belly(level, ground))
      const shown = this.seen(colour, positionWorld, level, ground, open, undefined, bulky ? this.bulk : undefined)
      // Solid things leave their height above the water in the alpha, so the surface knows what it covers.
      const opaque = (builder as unknown as { isOpaque(): boolean }).isOpaque()
      const height = positionWorld.y.sub(level)
      // Leaves and hair also need it for how much of the pixel they cover, of which 1 or more is all.
      const covered = builder.material?.alphaToCoverage ? select(output.a.greaterThan(0.99), max(height, 1), output.a) : output.a
      return vec4(shown, opaque ? height : covered)
    })() as unknown as Node<'vec4'>
  }

  /** Makes the sun ripple over everything under water. */
  dapple(lamp: DirectionalLight): void {
    const light = Fn(() => {
      const at = positionWorld.xz
      const depth = this.surface.sub(positionWorld.y).max(0).toVar()
      const { below, direct } = this.sky.light
      const entry = at.sub(below.xz.mul(depth.div(below.y.negate())))
      const strength = smoothstep(0.02, 0.9, depth).mul(exp(depth.mul(-0.035))).toVar()
      const sunlit = direct.mul(mix(float(1), this.ripples.light(entry, depth), strength))
      // Rock overhead keeps the sun out, which is more than the maps of shadows know.
      return this.ground.site.caves?.deep ? sunlit.mul(smoothstep(0.55, 0.95, this.daylit!)) : sunlit
    })
    ;(lamp as DirectionalLight & { colorNode?: Node }).colorNode = light() as unknown as Node
  }
}
