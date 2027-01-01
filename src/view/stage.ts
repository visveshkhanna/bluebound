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
import type { Boat } from '../sim/boat'
import { skiff } from './skiff'
import { Medium } from './medium'
import { Motes } from './motes'
import { noiseTexture } from './noise'
import { Reef } from './reef/reef'
import { Shore as Coast } from './shore/shore'
import { CLOSE, Shadows, STILL } from './shadows'
import { createSky, SkyLight } from './sky'
import { TerrainView } from './terrain'
import { WaterView } from './water'
import { Ripples } from './water/ripples'
import { Shore } from './water/shore'
import { Spray } from './water/spray'
import { SUN } from './water/sun'
import { Surf } from './water/surf'
import { Bubbles } from './water/bubbles'
import { Limbs, type Bather, type Figure } from './water/limbs'
import { Wakes } from './water/wakes'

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
  low: { pixels: 0.75, reach: 1.8, shadow: 1536, foam: 512 },
  medium: { pixels: 1, reach: 2.4, shadow: 2048, foam: 768 },
  high: { pixels: 2, reach: 3.2, shadow: 3072, foam: 1024 },
}
const SUNLIGHT = new Color(1, 0.93, 0.82)
const SUN_POWER = 4.1
/** Share of each colour that the ground of the bay reflects. */
const BOUNCE = [0.34, 0.27, 0.19] as const

/** Owns the renderer and everything in the picture that is not a person. */
export class Stage {
  readonly scene = new Scene()
  readonly renderer: WebGPURenderer
  readonly ground: Ground
  readonly noise = noiseTexture()
  readonly reef: Reef
  private readonly medium: Medium
  private readonly terrain: TerrainView
  boats: Boat[] = []
  private readonly vessels: ReturnType<typeof skiff>[]
  private readonly water: WaterView
  private readonly motes = new Motes()
  private readonly sky = new SkyLight()
  private readonly ripples = new Ripples()
  private readonly shore: Shore
  private readonly spray = new Spray()
  private readonly wakes = new Wakes()
  private readonly bubbles = new Bubbles()
  private readonly limbs = new Limbs({
    touch: (x, z, radius, push, foam) => this.wakes.touch(x, z, radius, push, foam),
    drop: (x, y, z, vx, vy, vz, size) => this.spray.drop(x, y, z, vx, vy, vz, size),
    mist: (x, y, z, count, power, size) => this.spray.burst(x, y, z, count, power, 0, 0, size),
    bubble: (x, y, z, vx, vy, vz, size, surface) => this.bubbles.bubble(x, y, z, vx, vy, vz, size, surface),
    sand: (x, y, z, vx, vy, vz, size, surface) => this.bubbles.sand(x, y, z, vx, vy, vz, size, surface),
    levelAt: (x, z) => this.waterAt(x, z),
    groundAt: (x, z) => this.groundAt(x, z),
    brokenAt: (x, z) => this.ground.brokenAt(x, z),
  })
  private surf: Surf
  private readonly lens: Lens
  private readonly sea: Sea
  private readonly sun = new DirectionalLight(SUNLIGHT, SUN_POWER)
  private readonly skylight = new HemisphereLight(0xffffff, 0xffffff, 1)
  private readonly drift = { x: 0, z: 0 }
  /** Everyone who can splash, ring and foam the water. Set it whenever the cast changes. */
  bathers: Iterable<Readonly<Bather>> = []
  /** The body of a bather as last drawn, or nothing while it is out of sight. */
  figure: (id: string) => Figure | undefined = () => undefined
  private readonly shadows: Shadows
  private readonly layers: Layer[] = []
  private quality: Quality = 'high'
  private time = 0

  constructor(site: Site, canvas: HTMLCanvasElement, forceWebGL: boolean) {
    this.renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL, reversedDepthBuffer: true, powerPreference: 'high-performance' })
    // The lens does its own tone mapping and encoding.
    this.renderer.outputColorSpace = LinearSRGBColorSpace
    this.vessels = (site.info.moorings ?? []).map(() => skiff(this.groundAt))
    this.renderer.shadowMap.enabled = true

    this.ground = new Ground(site.terrain, site.info)
    this.shore = new Shore(site.info.surf)
    const fallback = forceWebGL || !('gpu' in navigator)
    this.sea = site.sea
    this.surf = new Surf(site.sea, this.groundAt, this.spray)
    this.medium = new Medium(this.ground, site.sea, this.sky, this.ripples, this.shore)
    this.shore.connect(this.ground, this.medium.swell, this.wakes)
    this.terrain = new TerrainView(this.ground, this.noise, site.info, fallback)
    this.water = new WaterView(this.ground, this.medium, this.ripples, this.shore, this.wakes, this.vessels.length, {
      sun: SUNLIGHT,
      sunlight: SUN_POWER,
      ambient: this.sky.ambient,
    })
    this.lens = new Lens(this.medium, this.ripples, 4)
    this.reef = new Reef(this.ground, fallback)
    this.add(this.reef)
    this.add(new Coast(this.ground, site.info.plants, fallback), true)
    this.scene.fogNode = this.medium.fog()

    const { sun } = this
    this.medium.dapple(sun, SUNLIGHT, SUN_POWER)
    this.shadows = new Shadows(sun, this.ground)
    this.scene.add(
      this.terrain.mesh,
      createSky(this.medium),
      this.water.mesh,
      this.motes.mesh,
      this.spray.mesh,
      this.bubbles.mesh,
      this.shadows.land,
      sun,
      sun.target,
      this.skylight,
    )
  }

  private pixels = 1

  async start(camera: PerspectiveCamera): Promise<void> {
    await Promise.all([this.renderer.init(), this.sky.load(), this.terrain.ready])
    const { ambient } = this.sky
    this.skylight.color.copy(ambient).multiplyScalar(0.72 * Math.PI)
    // Sand and pale rock throw a good part of the sunlight back up into the shade.
    this.skylight.groundColor.setRGB(
      BOUNCE[0] * (SUN_POWER * SUNLIGHT.r * SUN.y + ambient.r * Math.PI),
      BOUNCE[1] * (SUN_POWER * SUNLIGHT.g * SUN.y + ambient.g * Math.PI),
      BOUNCE[2] * (SUN_POWER * SUNLIGHT.b * SUN.y + ambient.b * Math.PI),
    )
    this.scene.environment = this.sky.surroundings
    this.scene.environmentIntensity = 0.4
    camera.layers.enable(STILL)
    camera.layers.enable(CLOSE)
    for (const vessel of this.vessels) {
      await this.prepare(vessel.root, camera)
      this.scene.add(vessel.root)
    }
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

  /** `still`: nothing in it ever moves, so its shadows are drawn once and reach across the bay. */
  add(layer: Layer, still = false): void {
    this.layers.push(layer)
    layer.setQuality?.(this.quality)
    if (still) Shadows.keepStill(layer.object)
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
    this.wakes.enabled = this.bubbles.enabled = quality !== 'low'
    this.limbs.range = quality === 'low' ? 8 : 45
    this.lens.fancy = quality !== 'low'
    this.shadows.setPixels(shadow)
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

  /** Gives everything on the graphics card back. The stage cannot be used after this. */
  dispose(): void {
    const { renderer } = this
    void renderer.setAnimationLoop(null)
    const context = this.backend === 'WebGPU' ? null : renderer.domElement.getContext('webgl2')
    void renderer.dispose()
    context?.getExtension('WEBGL_lose_context')?.loseContext()
  }

  waterAt = (x: number, z: number): number => this.sea.height(x, z, this.time, this.ground.heightAt(x, z))
  groundAt = (x: number, z: number): number => this.ground.heightAt(x, z)

  /** Call after the sea of the site has changed size. */
  refreshSea(): void {
    this.medium.swell.refresh()
    this.surf = new Surf(this.sea, this.groundAt, this.spray)
  }

  /**
   * A whole body, or something its size, going into the sea at `speed` metres per second. `size` is 1
   * for a grown person landing feet first. Anyone among the bathers who falls in does this by themselves.
   */
  plunge(x: number, z: number, speed: number, size = 1): void {
    this.limbs.plunge(x, z, speed, size)
  }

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
    this.boats.forEach((b, i) => this.vessels[i]?.update(b, this.time))
    this.water.hulls(this.boats)
    this.bubbles.update(this.time, camera.position, level)
    this.limbs.follow(this.bathers, this.figure, dt, focus)
    for (const b of this.boats) this.limbs.wash(b, dt)
    this.motes.stir(this.limbs.stirring, dt)
    this.wakes.gather(focus, dt)
    this.ripples.render(renderer, this.time)
    this.wakes.render(renderer, dt, focus.x, focus.z)
    this.shore.render(renderer, dt, x, z)
    this.terrain.update(camera)
    this.shadows.update(focus, dt)
    for (const layer of this.layers) layer.update?.({ time: this.time, dt, camera, focus })
    this.lens.update(camera, this.time, dt, level)
    this.lens.render(renderer, this.scene, camera)
  }
}
