import {
  Color,
  DirectionalLight,
  HemisphereLight,
  LinearSRGBColorSpace,
  Scene,
  Vector3,
  WebGPURenderer,
  type Object3D,
  type PerspectiveCamera,
} from 'three/webgpu'
import type { Site } from '../site/site'
import type { Sea } from '../sim/waves'
import { Ground } from './ground'
import { Lens } from './lens'
import { Medium } from './medium'
import { Motes } from './motes'
import { noiseTexture } from './noise'
import { Reef } from './reef/reef'
import { Shore as Coast } from './shore/shore'
import { createSky, SkyLight } from './sky'
import { TerrainView } from './terrain'
import { WaterView } from './water'
import { Ripples } from './water/ripples'
import { Shore } from './water/shore'
import { Spray } from './water/spray'
import { SUN } from './water/sun'
import { Surf } from './water/surf'
import { Wakes, type Bather } from './water/wakes'

/** What every part of the picture is told before a frame is drawn. */
export interface Frame {
  time: number
  dt: number
  camera: PerspectiveCamera
  /** The player. */
  focus: Vector3
}

/** A self-contained part of the picture, added with `stage.add`. */
export interface Layer {
  readonly object: Object3D
  update?(frame: Frame): void
  setQuality?(quality: Quality): void
}

export type Quality = 'low' | 'medium' | 'high'

/** Sharp displays stop here. Past this many pixels the eye gains little and the frame rate suffers. */
const MOST_PIXELS = 4.6e6

const QUALITY: Record<Quality, { pixels: number; reach: number; shadow: number; foam: number }> = {
  low: { pixels: 0.75, reach: 1.8, shadow: 1024, foam: 512 },
  medium: { pixels: 1, reach: 2.4, shadow: 2048, foam: 768 },
  high: { pixels: 2, reach: 3.2, shadow: 4096, foam: 1024 },
}
const SUNLIGHT = new Color(1, 0.93, 0.82)
const SUN_POWER = 4.1
/** Half the width of the square around the player that gets shadows. */
const SHADOW = 26

/** Owns the renderer and everything in the picture that is not a person. */
export class Stage {
  readonly scene = new Scene()
  readonly renderer: WebGPURenderer
  readonly ground: Ground
  readonly noise = noiseTexture()
  readonly reef: Reef
  private readonly medium: Medium
  private readonly terrain: TerrainView
  private readonly water: WaterView
  private readonly motes = new Motes()
  private readonly sky = new SkyLight()
  private readonly ripples = new Ripples()
  private readonly shore = new Shore()
  private readonly spray = new Spray()
  private readonly wakes = new Wakes(this.spray)
  private readonly surf: Surf
  private readonly lens: Lens
  private readonly sea: Sea
  private readonly sun = new DirectionalLight(SUNLIGHT, SUN_POWER)
  private readonly skylight = new HemisphereLight(new Color(1, 1, 1), new Color(0.3, 0.27, 0.2), 1)
  private readonly drift = { x: 0, z: 0 }
  /** Everyone who can splash, ring and foam the water. Set it whenever the cast changes. */
  bathers: Iterable<Readonly<Bather>> = []
  private readonly lightX = new Vector3()
  private readonly lightY = new Vector3()
  private readonly layers: Layer[] = []
  private quality: Quality = 'high'
  private time = 0

  constructor(site: Site, canvas: HTMLCanvasElement, forceWebGL: boolean) {
    this.renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL, reversedDepthBuffer: true, powerPreference: 'high-performance' })
    // The lens does its own tone mapping and encoding.
    this.renderer.outputColorSpace = LinearSRGBColorSpace
    this.renderer.shadowMap.enabled = true

    this.ground = new Ground(site.terrain)
    const fallback = forceWebGL || !('gpu' in navigator)
    this.sea = site.sea
    this.surf = new Surf(site.sea, this.groundAt, this.spray)
    this.medium = new Medium(this.ground, site.sea, this.sky, this.ripples, this.shore)
    this.shore.connect(this.ground, this.medium.swell, this.wakes)
    this.terrain = new TerrainView(this.ground, this.noise, fallback)
    this.water = new WaterView(this.ground, this.medium, this.ripples, this.shore, this.wakes, {
      sun: SUNLIGHT,
      sunlight: SUN_POWER,
      ambient: this.sky.ambient,
    })
    this.lens = new Lens(this.medium, this.ripples, 4)
    this.reef = new Reef(this.ground, fallback)
    this.add(this.reef)
    this.add(new Coast(this.ground, fallback))
    this.scene.fogNode = this.medium.fog()

    const { sun } = this
    sun.castShadow = true
    this.medium.dapple(sun, SUNLIGHT, SUN_POWER)
    const { camera } = sun.shadow
    camera.left = camera.bottom = -SHADOW
    camera.right = camera.top = SHADOW
    camera.near = 1
    camera.far = 120
    sun.shadow.normalBias = 0.012
    sun.shadow.bias = -0.0002
    this.lightX.set(0, 1, 0).cross(SUN).normalize()
    this.lightY.crossVectors(SUN, this.lightX)
    this.scene.add(
      this.terrain.mesh,
      createSky(this.medium),
      this.water.mesh,
      this.motes.mesh,
      this.spray.mesh,
      sun,
      sun.target,
      this.skylight,
    )
  }

  private pixels = 1

  async start(camera: PerspectiveCamera): Promise<void> {
    await Promise.all([this.renderer.init(), this.sky.load(), this.terrain.ready])
    this.skylight.color.copy(this.sky.ambient).multiplyScalar(0.72 * Math.PI)
    this.scene.environment = this.sky.surroundings
    this.scene.environmentIntensity = 0.4
    this.ripples.render(this.renderer, 0)
    this.renderer.setRenderTarget(this.lens.gathering)
    await this.renderer.compileAsync(this.scene, camera)
    this.renderer.setRenderTarget(null)
  }

  /** Builds the shaders of something new before it is shown, so that no frame waits for them. */
  async prepare(object: Object3D, camera: PerspectiveCamera): Promise<void> {
    const hidden: Object3D[] = []
    object.traverse((o) => {
      if (!o.visible) hidden.push(o)
      o.visible = true
    })
    this.renderer.setRenderTarget(this.lens.gathering)
    const ready = this.renderer.compileAsync(object, camera, this.scene)
    this.renderer.setRenderTarget(null)
    for (const o of hidden) o.visible = false
    await ready
  }

  get backend(): string {
    return 'isWebGPUBackend' in this.renderer.backend ? 'WebGPU' : 'WebGL 2'
  }

  add(layer: Layer): void {
    this.layers.push(layer)
    layer.setQuality?.(this.quality)
    this.scene.add(layer.object)
  }

  setQuality(quality: Quality): void {
    this.quality = quality
    for (const layer of this.layers) layer.setQuality?.(quality)
    const { pixels, reach, shadow, foam } = QUALITY[quality]
    this.pixels = pixels
    this.setDensity()
    this.terrain.setDetail(reach)
    this.shore.setPixels(foam)
    this.water.setDetail(quality !== 'low')
    this.wakes.enabled = quality !== 'low'
    this.lens.fancy = quality !== 'low'
    this.sun.shadow.mapSize.setScalar(shadow)
    this.sun.shadow.needsUpdate = true
  }

  /** Called again whenever the window moves to a display with another pixel density. */
  setDensity(): void {
    const { pixels } = this
    const most = Math.sqrt(MOST_PIXELS / Math.max(1, window.innerWidth * window.innerHeight))
    this.renderer.setPixelRatio(pixels < 1 ? pixels : Math.min(pixels, window.devicePixelRatio, Math.max(1, most)))
  }

  resize(width: number, height: number): void {
    this.setDensity()
    this.renderer.setSize(width, height, false)
  }

  waterAt = (x: number, z: number): number => this.sea.height(x, z, this.time, this.ground.heightAt(x, z))
  groundAt = (x: number, z: number): number => this.ground.heightAt(x, z)

  setTime(time: number): void {
    this.time = time
  }

  draw(camera: PerspectiveCamera, focus: Vector3, dt: number): void {
    const { x, y, z } = camera.position
    const { renderer, drift } = this
    const level = this.waterAt(x, z)
    const ground = this.groundAt(x, z)
    const d = 0.1
    const slope = { x: (this.waterAt(x + d, z) - level) / d, z: (this.waterAt(x, z + d) - level) / d }
    this.medium.update(this.time, camera, level, ground, slope)
    this.sea.flow(x, Math.min(y, level), z, this.time, ground, drift)
    this.motes.update(this.time, dt, level, y, drift)
    this.spray.update(this.time)
    this.surf.update(this.time, dt, camera.position)
    this.wakes.follow(this.bathers, dt, focus, this.waterAt, this.groundAt)
    this.ripples.render(renderer, this.time)
    this.wakes.render(renderer, dt, focus.x, focus.z)
    this.shore.render(renderer, dt, x, z)
    this.terrain.update(camera)
    this.lightAt(focus)
    for (const layer of this.layers) layer.update?.({ time: this.time, dt, camera, focus })
    this.lens.update(camera, this.time, dt, level)
    this.lens.render(renderer, this.scene, camera)
  }

  /** Follows the player in whole shadow texels, so shadow edges do not crawl. */
  private lightAt(focus: Vector3): void {
    const { sun, lightX, lightY } = this
    const texel = (2 * SHADOW) / sun.shadow.mapSize.x
    const { target } = sun
    const snap = (axis: Vector3) => Math.round(focus.dot(axis) / texel) * texel - focus.dot(axis)
    target.position.copy(focus)
    const dx = snap(lightX)
    const dy = snap(lightY)
    target.position.addScaledVector(lightX, dx).addScaledVector(lightY, dy)
    sun.position.copy(target.position).addScaledVector(SUN, 60)
    target.updateMatrixWorld()
  }
}
