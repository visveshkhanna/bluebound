import {
  BackSide,
  Color,
  DataTexture,
  EquirectangularReflectionMapping,
  FloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  NoColorSpace,
  RepeatWrapping,
  RedFormat,
  RGBAFormat,
  SphereGeometry,
  Texture,
  type Node,
} from 'three/webgpu'
import { asin, atan, cameraPosition, cos, dot, exp, float, Fn, If, luminance, max, mix, normalize, positionLocal, positionWorld, smoothstep, sqrt, step, texture, uniform, vec2, vec3, vec4 } from 'three/tsl'
import type { Medium } from './medium'
import { PHOTO, type Daylight } from './water/sun'

const FAR = 7000
/** These three match scripts/bake-sky.py. */
const PEAK = 3
const LOWEST = (-4 * Math.PI) / 180
const SPAN = (94 * Math.PI) / 180
/** Radians per second that the clouds turn. */
const WIND = 0.0009
/** Brightness of clear sky towards the sun, fitted to the photo: how its logarithm rises with the cosine of the angle. */
const GLOW = [
  [0.818, 0.849, 0.642],
  [1.077, 0.897, 0.611],
  [0, 0.082, 0.458],
  [0.98, 0.781, 0.419],
] as const
const PHOTO_HEADING = Math.atan2(PHOTO.x, -PHOTO.z)

/** A photographed sky, its sun lined up with the game's. */
export class SkyLight {
  private readonly photo = new Texture()
  /** Pixels of the photo in one radian. */
  readonly texels = 4096 / (2 * Math.PI)
  /** The sky as surroundings for shiny materials. The sun is left out: the lamp adds it. */
  readonly surroundings = new DataTexture(new Float32Array(128 * 64 * 4), 128, 64, RGBAFormat, FloatType)
  private readonly drift = uniform(0)
  /** Average light falling on level ground from the whole sky. */
  readonly ambient = new Color(1, 1, 1)

  constructor(readonly light: Daylight) {
    const { photo } = this
    photo.colorSpace = NoColorSpace
    photo.flipY = false
    photo.wrapS = RepeatWrapping
    photo.magFilter = LinearFilter
    photo.minFilter = LinearMipmapLinearFilter
    this.surroundings.mapping = EquirectangularReflectionMapping
    this.surroundings.minFilter = this.surroundings.magFilter = LinearFilter
  }

  async load(): Promise<void> {
    const response = await fetch(`${import.meta.env.BASE_URL}sky.webp`)
    if (!response.ok) throw new Error(`Could not load the sky (${response.status})`)
    const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    this.photo.image = image
    this.photo.needsUpdate = true
    this.measure(image)
  }

  /** Averages a tiny copy of the photo for the light that is not sunlight. */
  private measure(image: ImageBitmap): void {
    const canvas = new OffscreenCanvas(128, 34)
    const context = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true })!
    context.drawImage(image, 0, 0, 128, 34)
    const small = context.getImageData(0, 0, 128, 34).data
    const out = this.surroundings.image.data as Float32Array
    const sum = [0, 0, 0]
    let weight = 0
    const ground = [0.16, 0.2, 0.2]
    for (let j = 0, a = 0; j < 64; j++) {
      const up = ((j + 0.5) / 64 - 0.5) * Math.PI
      for (let i = 0; i < 128; i++, a += 4) {
        // Column i of an equirectangular map looks along (cos, sin) in x and z.
        const around = ((i + 0.5) / 128 - 0.5) * 2 * Math.PI
        const heading = Math.atan2(Math.cos(around), -Math.sin(around))
        const u = (((heading - PHOTO_HEADING) / (2 * Math.PI) + 0.5) % 1 + 1) % 1
        const v = 1 - (up - LOWEST) / SPAN
        const b = (Math.min(33, Math.max(0, Math.floor(v * 34))) * 128 + Math.floor(u * 128) % 128) * 4
        for (let c = 0; c < 3; c++) {
          const light = Math.min(1.6, PEAK * (small[b + c]! / 255) ** 2.2)
          out[a + c] = up > 0 ? light : ground[c]!
          if (up > 0) sum[c]! += light * Math.sin(up) * Math.cos(up)
        }
        out[a + 3] = 1
        if (up > 0) weight += Math.sin(up) * Math.cos(up)
      }
    }
    this.surroundings.needsUpdate = true
    this.ambient.setRGB(sum[0]! / weight, sum[1]! / weight, sum[2]! / weight)
  }

  setTime(time: number): void {
    this.drift.value = (time * WIND) % (2 * Math.PI)
  }

  /** Light from a direction above the horizon. `blur` is a mipmap level. */
  radiance(direction: Node<'vec3'>, blur: Node<'float'>, dome = false): Node<'vec3'> {
    const heading = atan(direction.x, direction.z.negate()).sub(PHOTO_HEADING).toVar()
    const up = asin(direction.y.clamp(-1, 1)).toVar()
    const turned = heading.sub(this.drift)
    const at = vec2(turned.div(2 * Math.PI).add(0.5), float(1).sub(up.sub(LOWEST).div(SPAN)).clamp(0.001, 0.999))
    const photo = texture(this.photo, at).level(max(blur, this.light.night.mul(1.6))).rgb.pow(2.2).mul(PEAK).toVar()
    // The clouds turn but the glow stays round the sun: take it out where it was photographed, put it where it is.
    const side = sqrt(float(1).sub(direction.y.mul(direction.y)).max(0)).mul(Math.sqrt(1 - PHOTO.y * PHOTO.y))
    const now = dot(direction, this.light.sun).clamp(-1, 1).toVar()
    const then = side.mul(cos(turned)).add(direction.y.mul(PHOTO.y)).clamp(-1, 1).toVar()
    const glow = vec3(...GLOW[0]).mul(now.sub(then))
      .add(vec3(...GLOW[1]).mul(now.mul(now).sub(then.mul(then))))
      .add(vec3(...GLOW[2]).mul(exp(now.sub(1).mul(9)).sub(exp(then.sub(1).mul(9)))))
      .add(vec3(...GLOW[3]).mul(exp(now.sub(1).mul(70)).sub(exp(then.sub(1).mul(70)))))
    const even = photo.mul(exp(glow)).toVar()
    // The photo was taken under duller air than the trade winds bring.
    const light = max(mix(vec3(luminance(even)), even, 1.22), vec3(0)).mul(1.08)
    // Sea air near the horizon is paler and bluer than over the land where this was taken.
    const low = smoothstep(0.16, 0, up)
    const blue = mix(light, light.mul(vec3(0.95, 1.12, 1.2)).add(vec3(0.02, 0.07, 0.11)), low.mul(0.85))
    const { horizon, zenith, blaze, night, daylight, moon } = this.light
    const rim = exp(max(up, 0).mul(-5.4)).toVar()
    const facing = exp(now.sub(1).mul(4)).toVar()
    const halo = exp(dot(direction, moon).sub(1).mul(12)).mul(night)
    const sky = mix(zenith, horizon, rim).add(blaze.mul(facing).mul(rim.add(0.09)))
      .add(vec3(0.028, 0.05, 0.092).mul(halo))
    const clouds = this.clouds(photo, up)
    const lining = horizon.mul(0.67).add(blaze.mul(facing.mul(0.59).add(0.12)))
    const air = mix(mix(sky, lining.mul(photo.g.min(1.4).add(0.18)), clouds), blue, daylight)
    const { ambient, cloud, rain } = this.light
    const visible = float(1).sub(clouds.mul(daylight.oneMinus()).mul(0.93)).mul(cloud.oneMinus().pow(3))
    const clear = dome ? air.add(this.celestial(direction, up, heading).mul(visible)) : air
    return Fn(() => {
      const colour = clear.toVar()
      If(cloud.greaterThan(0), () => {
        // Keep the photographed cloud detail under a lower, continuous layer.
        const high = texture(this.photo, at.add(vec2(0.43, -0.04))).level(max(blur, 3.5)).rgb
        const shade = photo.g.min(1.6).mul(0.25).sub(clouds.mul(0.11)).add(high.r.sub(high.b).mul(0.62))
        const silver = rim.mul(0.26).add(0.44).add(facing.mul(0.18)).add(shade).max(0.15)
        const overcast = vec3(0.76, 0.85, 0.95).mul(ambient).mul(silver).mul(rain.mul(-0.24).add(1))
        colour.assign(mix(colour, overcast, cloud))
      })
      return colour
    })() as unknown as Node<'vec3'>
  }

  private clouds(photo: Node<'vec3'>, up: Node<'float'>): Node<'float'> {
    const white = photo.r.div(photo.b.max(0.01))
    return smoothstep(0.49, 0.93, white).mul(smoothstep(0.015, 0.2, up))
  }

  private celestial(direction: Node<'vec3'>, up: Node<'float'>, heading: Node<'float'>): Node<'vec3'> {
    const { sun, moon, daylight, night, stars, direct } = this.light
    const towards = dot(direction, sun).clamp(0, 1).toVar()
    const disc = smoothstep(0.99986, 0.99993, towards).mul(60)
    const glare = towards.pow(900).mul(1.6).add(towards.pow(90).mul(0.12))
    const sunlight = mix(vec3(1, 0.36, 0.075), vec3(1, 0.93, 0.8), daylight)
      .mul(disc.add(glare)).mul(smoothstep(-0.018, 0.04, sun.y))

    const chart = vec2(heading.add(stars).div(2 * Math.PI), up.mul(2 / Math.PI))
    const points = texture(starField(), chart).r.mul(0.85).mul(smoothstep(0.01, 0.28, up))
    const angle = dot(direction, moon).clamp(0, 1).toVar()
    const face = smoothstep(0.99982, 0.99986, angle)
    const limb = smoothstep(0.99982, 1, angle).mul(0.64).add(0.56)
    const lunar = face.mul(limb).add(angle.pow(1100).mul(0.13))
    const moonlight = direct.mul(lunar.mul(9)).mul(night).add(vec3(0.8, 0.9, 1).mul(points).mul(night))
    return sunlight.add(moonlight)
  }

  /** The colour distant things fade to. */
  haze(direction: Node<'vec3'>): Node<'vec3'> {
    return this.radiance(vec3(direction.x, 0.03, direction.z), float(6))
  }
}

/** A dome that follows the eye. */
export function createSky(medium: Medium): Mesh {
  const { sky } = medium
  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false })
  const direction = normalize(positionWorld.sub(cameraPosition)).toVar()
  material.positionNode = cameraPosition.add(normalize(positionLocal).mul(FAR))
  // The alpha marks everything in the picture with its height above the water, for refraction.
  const air = sky.radiance(direction, float(0), true)
  // Under water the surface hides the sky. What little shows past its far edge is more water.
  material.outputNode = vec4(mix(medium.beyond(direction), air, step(0, medium.lensHeight(direction))), 100)
  const mesh = new Mesh(new SphereGeometry(1, 48, 32), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  return mesh
}

function starField(): DataTexture {
  const width = 4096
  const height = width / 4
  const data = new Uint8Array(width * height)
  let seed = 1207
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(random() * width)
    const y = Math.floor(Math.asin(random()) * height * 2 / Math.PI)
    data[y * width + x] = 18 + random() ** 5 * 237
  }
  const map = new DataTexture(data, width, height, RedFormat)
  map.wrapS = RepeatWrapping
  map.minFilter = map.magFilter = LinearFilter
  map.needsUpdate = true
  return map
}
