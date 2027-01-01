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
  RGBAFormat,
  SphereGeometry,
  Texture,
  type Node,
} from 'three/webgpu'
import { asin, atan, cameraPosition, dot, float, mix, normalize, positionLocal, positionWorld, smoothstep, step, texture, vec2, vec3, vec4 } from 'three/tsl'
import type { Medium } from './medium'
import { SUN } from './water/sun'

const FAR = 7000
/** These three match scripts/bake-sky.py. */
const PEAK = 3
const LOWEST = (-4 * Math.PI) / 180
const SPAN = (94 * Math.PI) / 180
const SUN_HEADING = Math.atan2(SUN.x, -SUN.z)

/** A photographed sky, its sun lined up with the game's. */
export class SkyLight {
  private readonly photo = new Texture()
  /** Pixels of the photo in one radian. */
  readonly texels = 4096 / (2 * Math.PI)
  /** The sky as surroundings for shiny materials. The sun is left out: the lamp adds it. */
  readonly surroundings = new DataTexture(new Float32Array(128 * 64 * 4), 128, 64, RGBAFormat, FloatType)
  /** Average light falling on level ground from the whole sky. */
  readonly ambient = new Color(1, 1, 1)

  constructor() {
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
        const u = (((heading - SUN_HEADING) / (2 * Math.PI) + 0.5) % 1 + 1) % 1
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

  /** Light from a direction above the horizon. `blur` is a mipmap level. */
  radiance(direction: Node<'vec3'>, blur: Node<'float'> = float(0)): Node<'vec3'> {
    const heading = atan(direction.x, direction.z.negate()).sub(SUN_HEADING)
    const up = asin(direction.y.clamp(-1, 1))
    const at = vec2(heading.div(2 * Math.PI).add(0.5), float(1).sub(up.sub(LOWEST).div(SPAN)).clamp(0.001, 0.999))
    const light = texture(this.photo, at).level(blur).rgb.pow(2.2).mul(PEAK)
    // Sea air near the horizon is paler and bluer than over the land where this was taken.
    const low = smoothstep(0.16, 0, up)
    return mix(light, light.mul(vec3(0.95, 1.12, 1.2)).add(vec3(0.02, 0.07, 0.11)), low.mul(0.85))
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
  const towards = dot(direction, vec3(SUN.x, SUN.y, SUN.z)).toVar()
  const disc = smoothstep(0.99986, 0.99993, towards).mul(60)
  const glare = towards.max(0).pow(900).mul(1.6).add(towards.max(0).pow(90).mul(0.12))
  material.positionNode = cameraPosition.add(normalize(positionLocal).mul(FAR))
  // The alpha marks everything in the picture with its height above the water, for refraction.
  const air = sky.radiance(direction).add(vec3(1, 0.93, 0.8).mul(disc.add(glare)))
  // Under water the surface hides the sky. What little shows past its far edge is more water.
  material.outputNode = vec4(mix(medium.beyond(direction), air, step(0, medium.lensHeight(direction))), 100)
  const mesh = new Mesh(new SphereGeometry(1, 48, 32), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  return mesh
}
