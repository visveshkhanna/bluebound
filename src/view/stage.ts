import {
  Color,
  DirectionalLight,
  HemisphereLight,
  NeutralToneMapping,
  Scene,
  Vector3,
  WebGPURenderer,
  type Object3D,
  type PerspectiveCamera,
} from 'three/webgpu'
import type { Site } from '../site/site'
import { surfaceHeight } from '../sim/waves'
import { Ground } from './ground'
import { Medium, SUN } from './medium'
import { Motes } from './motes'
import { noiseTexture } from './noise'
import { createSky } from './sky'
import { TerrainView } from './terrain'
import { WaterView } from './water'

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

const QUALITY: Record<Quality, { pixels: number; reach: number; shadow: number }> = {
  low: { pixels: 0.75, reach: 1.8, shadow: 1024 },
  medium: { pixels: 1, reach: 2.4, shadow: 2048 },
  high: { pixels: 2, reach: 3.2, shadow: 2048 },
}
/** Half the width of the square around the player that gets shadows. */
const SHADOW = 14

/** Owns the renderer and everything in the picture that is not a person. */
export class Stage {
  readonly scene = new Scene()
  readonly renderer: WebGPURenderer
  readonly ground: Ground
  readonly noise = noiseTexture()
  private readonly medium: Medium
  private readonly terrain: TerrainView
  private readonly water: WaterView
  private readonly motes = new Motes()
  private readonly sun = new DirectionalLight(new Color(1, 0.94, 0.84), 3.3)
  private readonly lightX = new Vector3()
  private readonly lightY = new Vector3()
  private readonly layers: Layer[] = []
  private quality: Quality = 'high'
  private time = 0

  constructor(site: Site, canvas: HTMLCanvasElement, forceWebGL: boolean) {
    this.renderer = new WebGPURenderer({ canvas, antialias: true, forceWebGL, powerPreference: 'high-performance' })
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.toneMappingExposure = 0.8
    this.renderer.shadowMap.enabled = true

    this.ground = new Ground(site.terrain)
    this.medium = new Medium(this.ground)
    const { noise } = this
    this.terrain = new TerrainView(this.ground, noise)
    this.water = new WaterView(this.ground, this.medium, noise)
    this.scene.fogNode = this.medium.fog()

    const { sun } = this
    sun.castShadow = true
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
      sun,
      sun.target,
      new HemisphereLight(new Color(0.62, 0.78, 1), new Color(0.42, 0.36, 0.27), 2.3),
    )
  }

  private pixels = 1

  async start(camera: PerspectiveCamera): Promise<void> {
    await this.renderer.init()
    await this.renderer.compileAsync(this.scene, camera)
  }

  /** Builds the shaders of something new before it is shown, so that no frame waits for them. */
  async prepare(object: Object3D, camera: PerspectiveCamera): Promise<void> {
    const hidden: Object3D[] = []
    object.traverse((o) => {
      if (!o.visible) hidden.push(o)
      o.visible = true
    })
    const ready = this.renderer.compileAsync(object, camera, this.scene)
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
    const { pixels, reach, shadow } = QUALITY[quality]
    this.pixels = pixels
    this.setDensity()
    this.terrain.setDetail(reach)
    this.sun.shadow.mapSize.setScalar(shadow)
    this.sun.shadow.needsUpdate = true
  }

  /** Called again whenever the window moves to a display with another pixel density. */
  setDensity(): void {
    const { pixels } = this
    this.renderer.setPixelRatio(pixels < 1 ? pixels : Math.min(pixels, window.devicePixelRatio))
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false)
  }

  waterAt = (x: number, z: number): number => surfaceHeight(x, z, this.time, this.ground.site.heightAt(x, z))
  groundAt = (x: number, z: number): number => this.ground.heightAt(x, z)

  setTime(time: number): void {
    this.time = time
    this.water.update(time)
  }

  draw(camera: PerspectiveCamera, focus: Vector3, dt: number): void {
    const { x, y, z } = camera.position
    const level = this.waterAt(x, z)
    this.medium.update(this.time, level, this.groundAt(x, z))
    this.motes.update(this.time, level, y)
    this.terrain.update(camera)
    this.lightAt(focus)
    for (const layer of this.layers) layer.update?.({ time: this.time, dt, camera, focus })
    this.renderer.render(this.scene, camera)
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
