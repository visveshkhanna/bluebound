import {
  DirectionalLight,
  HemisphereLight,
  InstancedBufferGeometry,
  InstancedMesh,
  LinearSRGBColorSpace,
  Mesh,
  Scene,
  SpotLight,
  Vector3,
  WebGPURenderer,
  type Object3D,
  type PerspectiveCamera,
} from 'three/webgpu'
import type { Site } from '../site/site'
import type { Graphics } from '../ui/settings'
import type { Sea } from '../sim/waves'
import { Rain } from './rain'
import { Snowfall } from './polar/snowfall'
import { Weather } from './weather'
import { Ground } from './ground'
import { Forest } from './kelp/forest'
import { Garden } from './reef/garden'
import { Boulders } from './lake/boulders'
import { Pines } from './lake/pines'
import { Woods } from './river/woods'
import { Skyline } from './lake/skyline'
import { Lens } from './lens'
import { Pool } from './pool/pool'
import { Bergs } from './polar/bergs'
import { Brash } from './polar/brash'
import { Nests } from './polar/nests'
import { polar } from './polar/polar'
import { CityView } from './shore/city'
import { icy, planOf } from '../site/sealife'
import type { Boat } from '../sim/boat'
import type { Craft } from '../sim/craft'
import { skiff } from './skiff'
import { Medium, TROPICAL } from './medium'
import { Motes } from './motes'
import { noiseTexture } from './noise'
import { kindOf } from './shore/cliff'
import { Reef } from './reef/reef'
import { Shore as Coast } from './shore/shore'
import { CaveRock } from './shore/caves'
import { Streets } from './shore/streets'
import { TownView } from './shore/town'
import { Birds } from './shore/birds'
import { CLOSE, Shadows, STILL } from './shadows'
import { createSky, SkyLight } from './sky'
import { TerrainView } from './terrain'
import { WaterView } from './water'
import { PoolWater } from './water/pools'
import { Ripples } from './water/ripples'
import { Shore } from './water/shore'
import { Spray } from './water/spray'
import { Daylight } from './water/sun'
import { Surf } from './water/surf'
import { Breaker } from './water/breaker'
import { Bubbles } from './water/bubbles'
import { foamTexture } from './water/foam'
import { Limbs, type Bather, type Figure } from './water/limbs'
import { Wakes } from './water/wakes'

/** What every part of the picture is told before a frame is drawn. */
export interface Frame {
  time: number
  dt: number
  camera: PerspectiveCamera
  /** The player. */
  focus: Vector3
  light: Daylight
}

/** A self-contained part of the picture, added with `stage.add`. */
export interface Layer {
  readonly object: Object3D
  update?(frame: Frame): void
  /** How much there is of it, and how far off it is drawn. */
  setQuality?(density: Quality, distance: Quality): void
}

export type Quality = 'low' | 'medium' | 'high'

/** Sharp displays stop here. Past this many pixels the eye gains little and the frame rate suffers. */
const MOST_PIXELS = 4.6e6

const QUALITY: Record<Quality, { reach: number; shadow: number; foam: number }> = {
  low: { reach: 1.8, shadow: 1536, foam: 512 },
  medium: { reach: 2.4, shadow: 2048, foam: 768 },
  high: { reach: 3.2, shadow: 3072, foam: 1024 },
}
/** Share of each colour that the ground of the bay reflects. */
const BOUNCE = [0.34, 0.27, 0.19] as const
const SNOW = [0.5, 0.56, 0.64] as const

/** Does something while nothing in `object` is hidden, empty or left out for being out of view. */
function exposed<T>(object: Object3D, act: () => T): T {
  const hidden: Object3D[] = []
  const culled: Object3D[] = []
  const sparse: InstancedMesh[] = []
  const empty: InstancedBufferGeometry[] = []
  object.traverse((o) => {
    if (o instanceof InstancedMesh && !o.count) {
      o.count = 1
      sparse.push(o)
    } else if (o instanceof Mesh && o.geometry instanceof InstancedBufferGeometry && !o.geometry.instanceCount) {
      o.geometry.instanceCount = 1
      empty.push(o.geometry)
    }
    if (!o.visible) hidden.push(o)
    if (o.frustumCulled) culled.push(o)
    o.visible = true
    o.frustumCulled = false
  })
  try {
    return act()
  } finally {
    for (const o of hidden) o.visible = false
    for (const o of culled) o.frustumCulled = true
    for (const o of sparse) o.count = 0
    for (const g of empty) g.instanceCount = 0
  }
}

/** Owns the renderer and everything in the picture that is not a person. */
export class Stage {
  readonly weather = new Weather()
  readonly scene = new Scene()
  readonly renderer: WebGPURenderer
  readonly ground: Ground
  readonly noise = noiseTexture()
  readonly reef: Reef
  readonly forest?: Forest
  set clarity(value: number) { this.medium.clarity.value = value }
  /** Silt in the water round the eye, 0 to 1. */
  set silt(value: number) { this.medium.silt.value = value }
  readonly medium: Medium
  private readonly terrain: TerrainView
  boats: Boat[] = []
  crafts: readonly Craft[] = []
  private readonly vessels: ReturnType<typeof skiff>[]
  birds?: Birds
  /** What only a place among the ice has. */
  polar?: ReturnType<typeof polar>
  private rain?: Rain | Snowfall
  private readonly water: WaterView
  readonly light: Daylight
  private readonly motes: Motes
  private readonly sky: SkyLight
  private readonly ripples: Ripples
  private readonly shore: Shore
  readonly spray: Spray
  readonly wakes = new Wakes()
  readonly bubbles: Bubbles
  /** Where there are waves to surf. */
  readonly breaker: Breaker | undefined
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
  private readonly sun = new DirectionalLight()
  private readonly torch = new SpotLight(0xe1f8ff, 0, 16, 0.33, 0.58, 1.7)
  private readonly skylight = new HemisphereLight(0xffffff, 0xffffff, 1)
  private readonly drift = { x: 0, z: 0 }
  /** Everyone who can splash, ring and foam the water. Set it whenever the cast changes. */
  bathers: Iterable<Readonly<Bather>> = []
  /** The body of a bather as last drawn, or nothing while it is out of sight. */
  figure: (id: string) => Figure | undefined = () => undefined
  private readonly shadows: Shadows
  private readonly layers: Layer[] = []
  private graphics: Graphics = { resolution: 1, shadows: 'high', density: 'high', distance: 'high', water: 'high' }
  /** Set while the next frame is to draw everything. */
  private rehearsed: (() => void) | undefined
  private time = 0
  private eye: PerspectiveCamera | undefined

  constructor(site: Site, canvas: HTMLCanvasElement, forceWebGL: boolean) {
    this.renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL, reversedDepthBuffer: true, powerPreference: 'high-performance' })
    // The lens does its own tone mapping and encoding.
    this.renderer.outputColorSpace = LinearSRGBColorSpace
    this.vessels = (site.info.moorings ?? []).map(() => skiff(this.groundAt, this.noise, icy(site.info)))
    this.renderer.shadowMap.enabled = true

    this.light = new Daylight(site.info)
    const { light } = this
    this.sky = new SkyLight(light)
    this.ripples = new Ripples(light)
    this.spray = new Spray(light.ambient)
    this.bubbles = new Bubbles(light.water)
    const water = { ...TROPICAL, ...site.info.water }
    this.motes = new Motes(light.water, light.night, water.down)
    this.ground = new Ground(site.terrain, site.info, site.sea.river)
    if (site.town) this.ground.streets = new Streets(site.town)
    this.shore = new Shore(site.info.surf)
    const fallback = forceWebGL || !('gpu' in navigator)
    this.sea = site.sea
    this.surf = new Surf(site.sea, this.groundAt, this.spray)
    this.medium = new Medium(this.ground, site.sea, this.sky, this.ripples, this.shore, water)
    this.shore.connect(this.ground, this.medium.swell, this.wakes)
    this.terrain = new TerrainView(this.ground, this.noise, site.info, light, fallback, this.medium.swell)
    this.water = new WaterView(this.ground, this.medium, this.ripples, this.shore, this.wakes, this.vessels.length, site.sea.pools)
    if (site.info.kelp) {
      this.forest = new Forest(site.info.kelp, this.ground, this.medium, fallback)
      this.add(this.forest)
    }
    this.lens = new Lens(this.medium, this.ripples, 4)
    this.medium.torch = this.lens
    if (site.info.caves) this.add(new CaveRock(this.ground, this.noise, site.info.land.rock), true)
    this.reef = new Reef(this.ground, this.medium.swell, fallback, water.clear[1], this.noise, kindOf(site.info))
    this.add(this.reef)
    if (site.sea.pools) this.add(new PoolWater(site.sea.pools, this.ground, this.medium, this.ripples))
    if (site.info.birds) this.add(this.birds = new Birds(site.info.birds, this.waterAt, this.groundAt))
    if (site.info.reef.growth === 'cold') this.add(new Garden(this.ground, this.medium, this.noise, this.forest?.plants, site.sea.pools))
    if (site.town) this.add(new TownView(site.town, site.info.town!, this.landAt, this.noise, this.sky), true)
    this.add(new Coast(this.ground, site.info.plants, light.ambient, fallback), true)
    if (site.stones) this.add(new Boulders(site.stones, fallback, icy(site.info)))
    if (site.info.pines) this.add(new Pines(this.ground, site.info.pines, light.ambient, fallback), true)
    if (site.info.woods) this.add((this.woods = new Woods(this.ground, site.info.woods, light.ambient, fallback)), true)
    if (site.info.pool) this.add(new Pool(site.info.pool, this.noise, light))
    if (site.skyline) this.add(new Skyline(site.skyline, this.medium, icy(site.info)))
    if (site.info.city) this.add(new CityView(site.info.city, this.medium))
    if (site.ice && site.info.frost) {
      const plan = planOf(site.info.frost)
      this.add(new Bergs(plan, site.ice, site.terrain.ice!, this.noise, light, this.medium.swell.level, fallback))
      this.add(new Brash(plan, site.ice, this.ground, site.terrain.ice!, this.medium, this.noise, light))
      if (plan.colony.nests.length) this.add(new Nests(plan, this.ground, this.noise))
    }
    if (site.ice && site.info.polar) {
      this.polar = polar(site, this.ground, this.medium, this.noise, light, fallback)
      for (const { layer, still } of this.polar.layers) this.add(layer, still)
    }
    if (site.sea.field.peel) this.add((this.breaker = new Breaker(site.sea, this.ground, this.medium, foamTexture())))
    this.scene.fogNode = this.medium.fog()

    const { sun } = this
    this.medium.dapple(sun)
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
      this.torch,
      this.torch.target,
    )
  }

  async start(camera: PerspectiveCamera): Promise<void> {
    this.eye = camera
    await Promise.all([this.renderer.init(), this.sky.load(), this.terrain.ready])
    this.scene.environment = this.sky.surroundings
    this.illuminate()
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
    await exposed(object, () => {
      this.renderer.setRenderTarget(this.lens.gathering)
      const ready = this.renderer.compileAsync(object, camera, this.scene)
      this.renderer.setRenderTarget(null)
      return ready
    })
  }

  /** Adds something in the middle of play as soon as its shaders are built, so that no frame waits for them. */
  join(object: Object3D, wanted = () => true): void {
    const add = () => wanted() && this.scene.add(object)
    if (this.eye) void this.prepare(object, this.eye).then(add)
    else add()
  }

  /** Draws everything there is once, in view or not, so that turning round never waits for the graphics card to get to know something. */
  async rehearse(camera: PerspectiveCamera): Promise<void> {
    await this.prepare(this.scene, camera)
    await new Promise<void>((done) => (this.rehearsed = done))
    await this.caughtUp()
  }

  /** Waits until the graphics card has done all it was given. What is left over would hold up the first moments of play. */
  private async caughtUp(): Promise<void> {
    const { device } = this.renderer.backend as { device?: GPUDevice }
    if (device) return void (await device.queue.onSubmittedWorkDone())
    const gl = this.renderer.domElement.getContext('webgl2')
    const fence = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (!gl || !fence) return
    gl.flush()
    while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise((done) => setTimeout(done, 8))
    gl.deleteSync(fence)
  }

  get backend(): string {
    return 'isWebGPUBackend' in this.renderer.backend ? 'WebGPU' : 'WebGL 2'
  }

  /** `still`: nothing in it ever moves, so its shadows are drawn once and reach across the bay. */
  add(layer: Layer, still = false): void {
    this.layers.push(layer)
    layer.setQuality?.(this.graphics.density, this.graphics.distance)
    if (still) Shadows.keepStill(layer.object)
    this.scene.add(layer.object)
  }

  /** Only what differs from before is set up again. */
  setGraphics({ resolution, shadows, density, distance, water }: Graphics, all = false): void {
    const was = this.graphics
    this.graphics = { resolution, shadows, density, distance, water }
    if (all || was.resolution !== resolution) this.setDensity()
    if (all || was.density !== density || was.distance !== distance) for (const layer of this.layers) layer.setQuality?.(density, distance)
    if (all || was.distance !== distance) this.terrain.setDetail(QUALITY[distance].reach)
    if (all || was.water !== water) {
      const fine = water !== 'low'
      this.shore.setPixels(QUALITY[water].foam)
      this.water.setDetail(fine)
      this.wakes.enabled = this.bubbles.enabled = fine
      this.limbs.range = fine ? 45 : 8
      this.lens.fancy = fine
    }
    if (all || was.shadows !== shadows) {
      this.shadows.on = shadows !== 'off'
      if (shadows !== 'off') this.shadows.setPixels(QUALITY[shadows].shadow)
    }
  }

  /** The sharpest this display can show, or is worth drawing, in pixels for each pixel of the page. */
  get sharpest(): number {
    const most = Math.sqrt(MOST_PIXELS / Math.max(1, window.innerWidth * window.innerHeight))
    return Math.min(window.devicePixelRatio, Math.max(1, most))
  }

  /** Called again whenever the window moves to a display with another pixel density. */
  setDensity(): void {
    this.renderer.setPixelRatio(this.sharpest * this.graphics.resolution)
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

  private woods?: Woods
  /** Set while the swimmer is down in a cave that lies under other ground, which then is what the ground and the roof are. */
  within = false
  /** How far daylight is, 0 in the open and 1 deep in a cave. */
  gloom = 0

  waterAt = (x: number, z: number): number => this.sea.height(x, z, this.time, this.ground.heightAt(x, z))
  groundAt = (x: number, z: number): number => this.within && this.ground.site.deep!.caves!.holdsColumn(x, z) ? this.ground.site.deep!.heightAt(x, z) : this.ground.heightAt(x, z)
  /** The same, but over caves instead of in them. */
  landAt = (x: number, z: number): number => this.ground.landAt(x, z)
  roofAt = (x: number, z: number): number => (this.within ? this.ground.site.deep! : this.ground.site).roofAt(x, z)
  topAt = (x: number, z: number, room: number): number => this.ground.site.walls?.topAt(x, z, room) ?? -Infinity

  /** Height up to which the shore is wet, above the sea or level with it. */
  set damp(height: number) {
    this.medium.swell.damp.value = height
  }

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

  private illuminate(): void {
    const { direct, direction, ambient } = this.light
    const d = direct.value
    const a = ambient.value
    const y = direction.value.y
    const sky = this.sky.ambient
    this.sun.color.setRGB(d.x, d.y, d.z)
    this.skylight.color.setRGB(sky.r * a.x, sky.g * a.y, sky.b * a.z).multiplyScalar(0.72 * Math.PI)
    const bounce = this.ground.site.ice ? SNOW : BOUNCE
    this.skylight.groundColor.setRGB(
      bounce[0] * (d.x * y + sky.r * a.x * Math.PI),
      bounce[1] * (d.y * y + sky.g * a.y * Math.PI),
      bounce[2] * (d.z * y + sky.b * a.z * Math.PI),
    )
    this.scene.environmentIntensity = 0.4 * a.y
  }

  setTime(time: number, hour: number): void {
    this.time = time
    if (this.light.update(hour, this.weather.cloud, this.weather.rain)) this.illuminate()
  }

  /** Whether the dive torch is on and under water. */
  get lit(): boolean {
    return this.lens.torch.value > 0
  }

  diveLight(eye: Vector3, camera: PerspectiveCamera, on: boolean): void {
    const { torch } = this
    // Divers carry a strong, wide light into a cave.
    const { gloom } = this
    torch.intensity = on ? 36 + 114 * gloom : 0
    torch.angle = 0.33 + 0.29 * gloom
    torch.penumbra = 0.58 + 0.37 * gloom
    torch.distance = 16 + 18 * gloom
    if (on) {
      camera.getWorldDirection(this.lens.aim.value)
      torch.target.position.copy(eye).addScaledVector(this.lens.aim.value, 6)
      torch.position.set(0.28, -0.18, -0.3).applyQuaternion(camera.quaternion).add(eye)
      this.lens.aim.value.subVectors(torch.target.position, torch.position).normalize()
      this.lens.source.value.copy(torch.position)
    }
    this.lens.torch.value = Number(on)
  }

  draw(camera: PerspectiveCamera, focus: Vector3, dt: number): void {
    const { x, y, z } = camera.position
    const { renderer, drift } = this
    const level = this.waterAt(x, z)
    const ground = this.groundAt(x, z)
    const d = 0.1
    const slope = { x: (this.waterAt(x + d, z) - level) / d, z: (this.waterAt(x, z + d) - level) / d }
    if (this.weather.rain > 0 && !this.rain) {
      this.rain = this.ground.site.ice ? new Snowfall(this.medium) : new Rain(this.ground, this.medium)
      const { object } = this.rain
      void this.prepare(object, camera).then(() => this.scene.add(object))
    }
    if (this.rain) this.rain.object.visible = this.weather.rain > 0 && y > level - 0.2
    this.medium.update(this.time, camera, level, ground, slope)
    this.sea.flow(x, Math.min(y, level), z, this.time, ground, drift)
    this.motes.update(this.time, dt, level, y, drift)
    this.spray.update(this.time)
    this.surf.update(this.time, dt, camera.position)
    this.boats.forEach((b, i) => this.vessels[i]?.update(b, this.time))
    this.water.hulls(this.boats)
    this.water.hollow(this.crafts, camera.position)
    this.water.face(camera)
    this.water.mirror(this.bathers, camera.position)
    if (this.forest) this.forest.boats = this.boats
    this.bubbles.update(this.time, camera.position, level)
    this.limbs.follow(this.bathers, this.figure, dt, focus)
    for (const b of this.boats) this.limbs.wash(b, dt)
    this.motes.stir(this.limbs.stirring, dt)
    this.wakes.gather(focus, dt)
    this.ripples.render(renderer, this.time)
    this.wakes.render(renderer, dt, focus.x, focus.z)
    this.shore.render(renderer, dt, x, z)
    this.terrain.update(camera)
    if (this.weather.cloud < 1) this.shadows.update(focus, dt, this.light.direction.value)
    if (this.woods) this.woods.object.visible = this.medium.eyeOpen.value > 0.12
    for (const layer of this.layers) layer.update?.({ time: this.time, dt, camera, focus, light: this.light })
    this.lens.gain = 1 + 0.9 * (1 - this.medium.eyeOpen.value)
    this.lens.update(camera, this.time, dt, level)
    const render = () => this.lens.render(renderer, this.scene, camera)
    if (!this.rehearsed) return render()
    this.shadows.rehearse()
    exposed(this.scene, render)
    this.rehearsed()
    this.rehearsed = undefined
  }
}
