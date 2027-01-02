import {
  BufferAttribute,
  BufferGeometry,
  DepthTexture,
  DirectionalLight,
  GreaterEqualCompare,
  Mesh,
  MeshBasicNodeMaterial,
  RenderTarget,
  Vector2,
  Vector3,
  type Node,
  type NodeFrame,
  type Object3D,
  type ShadowNode,
} from 'three/webgpu'
import { abs, dot, float, Fn, fract, If, max, mix, positionWorld, reference, shadow, smoothstep, texture, uniform, vec2 } from 'three/tsl'
import type { Ground } from './ground'

/** Camera layer of things that never move. The eye sees them, but the maps of moving shadows do not. */
export const STILL = 1
/** Layer of things that only need shadows around the player. Everything on layer 0 has them further out too. */
export const CLOSE = 3
/** Layer of plain stand-ins that the eye does not see, which cast the shadows close around the player. */
export const SHADE = 4
/** Layer of the plain copy of the land that only still shadows see. */
const LAND = 2
/** In no other use. A shadow camera left on layer 0 alone would copy the eye's layers. */
const UNUSED = 31

/** Half the widths of the squares that get shadows, in metres. */
const NEAR = 20
const CROWD = 64
const MIDDLE = 75
const WHOLE = 760
/** How far the player goes before the middle map is drawn again. */
const STRIDE = 18

class Map {
  private readonly across = uniform(new Vector3())
  private readonly upward = uniform(new Vector3())
  private readonly sunward = uniform(new Vector3())
  readonly centre = uniform(new Vector2())
  /** Where along the sunlight the map stops. */
  private readonly floor = uniform(0)
  readonly lamp: DirectionalLight
  private readonly at = new Vector3()

  constructor(
    readonly half: number,
    lamp = new DirectionalLight(),
  ) {
    this.lamp = lamp
    lamp.castShadow = true
    const { camera } = lamp.shadow
    camera.left = camera.bottom = -half
    camera.right = camera.top = half
  }

  /** Whole texels only, so the edges of shadows do not crawl. */
  aim(at: Vector3, back: number, direction: Vector3): void {
    const across = this.across.value.set(0, 1, 0).cross(direction).normalize()
    const upward = this.upward.value.crossVectors(direction, across)
    const { lamp, half } = this
    const texel = (2 * half) / lamp.shadow.mapSize.x
    const snap = (axis: Vector3) => Math.round(at.dot(axis) / texel) * texel
    const x = snap(across)
    const y = snap(upward)
    this.centre.value.set(x, y)
    this.at.copy(direction).multiplyScalar(at.dot(direction)).addScaledVector(across, x).addScaledVector(upward, y)
    this.sunward.value.copy(direction)
    this.floor.value = at.dot(direction) + back - lamp.shadow.camera.far
    lamp.target.position.copy(this.at)
    lamp.position.copy(this.at).addScaledVector(direction, back)
    lamp.target.updateMatrixWorld()
    lamp.updateMatrixWorld()
  }

  /** 0 inside, rising to 1 at the rim. Ground too far below, as from a high drone, is outside too. */
  rim(): Node<'float'> {
    const p = vec2(dot(positionWorld, this.across), dot(positionWorld, this.upward))
    const d = abs(p.sub(this.centre)).div(this.half).toVar()
    const below = smoothstep(1, 9, dot(positionWorld, this.sunward).sub(this.floor)).oneMinus()
    return max(smoothstep(0.86, 0.97, max(d.x, d.y)), below)
  }
}

/**
 * Sun shadows in four maps: two of moving things, sharp near by and softer further off, drawn every
 * few frames, and two of the land and its plants, drawn once and when the player has gone some way.
 */
export class Shadows {
  /** Draws nothing for the eye. */
  readonly land: Mesh
  private readonly near: Map
  private readonly crowd = new Map(CROWD)
  private readonly middle = new Map(MIDDLE)
  private readonly whole = new Map(WHOLE)
  private readonly maps: readonly Map[]
  /** Without shadows nothing is drawn into the maps, and everything lies in the sun. */
  on = true
  private readonly shown = uniform(1)
  private frame = 0
  private readonly lastLight = new Vector3()
  private readonly drawn = new Vector3(Infinity, 0, 0)
  /** Large maps that wait for a frame of their own, and whether all have been drawn once. */
  private readonly due = { middle: false, whole: false }
  private begun = false

  constructor(sun: DirectionalLight, ground: Ground) {
    this.near = new Map(NEAR, sun)
    const { near, crowd, middle, whole } = this
    this.maps = [near, crowd, middle, whole]
    const set = ({ lamp }: Map, far: number, normalBias: number, bias: number, radius: number, ...layers: number[]) => {
      const { shadow: s } = lamp
      s.autoUpdate = false
      Object.assign(s, { normalBias, bias, radius })
      s.camera.near = 1
      s.camera.far = far
      s.camera.layers.disableAll()
      for (const layer of layers) s.camera.layers.enable(layer)
    }
    set(near, 120, 0.025, -0.0002, 1.6, 0, CLOSE, SHADE)
    sun.shadow.filterNode = soften
    set(crowd, 320, 0.03, -0.0002, 1.2, 0, UNUSED)
    set(middle, 1900, 0.05, -0.00008, 2.2, STILL, LAND)
    set(whole, 1900, 0.3, -0.0003, 1.2, STILL, LAND)

    // Made once out here: the body below runs again for every material, and each needs the same maps.
    const [nearby, people, around, afar] = stack(this.maps) as [Node<'float'>, Node<'float'>, Node<'float'>, Node<'float'>]
    sun.shadow.shadowNode = Fn(() => {
      const light = float(1).toVar()
      const beside = near.rim().toVar()
      If(beside.lessThan(1).and(this.shown.greaterThan(0)), () => {
        light.assign(mix(nearby, float(1), beside))
      })
      // The land, its plants and far off people shade nothing worth seeing deep down.
      If(positionWorld.y.greaterThan(-5).and(this.shown.greaterThan(0)), () => {
        const cast = float(1).toVar()
        const out = crowd.rim().toVar()
        If(beside.greaterThan(0).and(out.lessThan(1)), () => {
          cast.mulAssign(mix(float(1), people, beside.mul(float(1).sub(out))))
        })
        const beyond = middle.rim().toVar()
        If(beyond.lessThan(1), () => {
          cast.mulAssign(mix(around, float(1), beyond))
        })
        If(beyond.greaterThan(0), () => {
          cast.mulAssign(mix(float(1), afar, beyond))
        })
        light.mulAssign(mix(float(1), cast, smoothstep(-5, -1, positionWorld.y)))
      })
      return light
    })() as unknown as typeof sun.shadow.shadowNode

    this.land = landCaster(ground)
  }

  setPixels(pixels: number): void {
    this.begun = false
    for (const map of this.maps) map.lamp.shadow.mapSize.setScalar(pixels)
    this.redraw()
  }

  /** Call when something still is added or changes. */
  redraw(): void {
    this.drawn.x = Infinity
  }

  /** Has every map drawn with the next frame. */
  rehearse(): void {
    if (this.on) for (const { lamp } of this.maps) lamp.shadow.needsUpdate = true
  }

  /** Marks an object and everything in it as never moving. */
  static keepStill(object: Object3D): void {
    object.traverse((o) => o.layers.set(STILL))
  }

  update(focus: Vector3, dt: number, direction: Vector3): void {
    if (this.on !== this.shown.value > 0) {
      this.shown.value = Number(this.on)
      this.redraw()
    }
    if (!this.on) return
    // Reuse the large maps until the light moves a fraction of a degree.
    if (direction.distanceToSquared(this.lastLight) > 0.000025) {
      this.lastLight.copy(direction)
      this.land.position.copy(direction).multiplyScalar(-SINK)
      this.redraw()
    }
    const first = !Number.isFinite(this.drawn.x)
    const draw = (map: Map, at: Vector3, back: number) => {
      map.aim(at, back, direction)
      map.lamp.shadow.needsUpdate = true
    }
    if (first || this.drawn.distanceTo(focus) >= STRIDE) {
      this.drawn.copy(focus)
      this.due.middle = true
      this.due.whole ||= first
    }
    // The land and its plants are much to draw, so their maps never fall on the same frame as another.
    if (this.begun && dt > 0) {
      if (this.due.middle) {
        this.due.middle = false
        return draw(this.middle, focus, 950)
      }
      if (this.due.whole) {
        this.due.whole = false
        return draw(this.whole, centre, 950)
      }
    }
    // At full speed they take turns: a shadow a frame or two late cannot be told.
    const slow = dt === 0 || dt > 0.02
    const turn = this.frame++ % 4
    const all = first || !this.begun
    if (all || slow || turn % 2 === 0) draw(this.near, focus, 60)
    if (all || turn === 1 || (slow && turn === 3)) draw(this.crowd, focus, 160)
    if (this.due.middle) draw(this.middle, focus, 950)
    if (this.due.whole) draw(this.whole, centre, 950)
    this.due.middle = this.due.whole = false
    this.begun = true
  }
}

/**
 * The filter that comes with three.js turns with each pixel, which shows on skin as a fine grid. This
 * one never does: 3 by 3 taps that weigh 1, 2, 1 each way, had from 4 by reading between the texels.
 */
const soften: NonNullable<DirectionalLight['shadow']['filterNode']> = ({ depthTexture, shadowCoord, shadow, depthLayer }) => {
  const size = reference('mapSize', 'vec2', shadow) as unknown as Node<'vec2'>
  const at = shadowCoord.xy.mul(size).sub(0.5).toVar()
  const f = fract(at).toVar()
  const corner = at.sub(f).add(0.5).toVar()
  const sides = [
    { weight: f.mul(-2).add(3).toVar(), place: f.negate().add(2).div(f.mul(-2).add(3)).sub(1).toVar() },
    { weight: f.mul(2).add(1).toVar(), place: f.div(f.mul(2).add(1)).add(1).toVar() },
  ] as const
  let light = float(0) as Node<'float'>
  for (const v of sides) {
    for (const u of sides) {
      const uv = corner.add(vec2(u.place.x, v.place.y)).div(size)
      const tap = texture(depthTexture, uv).depth(depthLayer as never).compare(shadowCoord.z)
      light = light.add((tap as unknown as Node<'float'>).mul(u.weight.x).mul(v.weight.y).div(16))
    }
  }
  return light
}

/** Keeps all the maps in the layers of one texture, since a fragment may only read 16 of them. */
function stack(maps: readonly Map[]): Node<'float'>[] {
  let target: RenderTarget | undefined
  return maps.map(({ lamp }, layer) => {
    const node = shadow(lamp) as unknown as ShadowNode & {
      depthLayer: number
      setupRenderTarget(): { shadowMap: RenderTarget; depthTexture: DepthTexture }
      renderShadow(frame: NodeFrame): void
    }
    node.depthLayer = layer
    node.setupRenderTarget = () => {
      if (!target) {
        const { x, y } = lamp.shadow.mapSize
        target = new RenderTarget(x, y, { count: 0, depth: maps.length, useArrayDepthTexture: true })
        target.depthTexture = new DepthTexture(x, y, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, maps.length)
        target.depthTexture.compareFunction = GreaterEqualCompare
      }
      return { shadowMap: target, depthTexture: target.depthTexture! }
    }
    const render = node.renderShadow
    node.renderShadow = (frame) => {
      frame.renderer!.setRenderTarget(target!, layer)
      render.call(node, frame)
    }
    return node as unknown as Node<'float'>
  })
}

const centre = new Vector3(0, 20, 0)

const CELL = 2
/** The copy is coarser than the land the eye sees, so it stands back a little to keep off its face. */
const SINK = 0.75

function landCaster(ground: Ground): Mesh {
  const { grid } = ground.site
  const w = Math.floor((grid.width * grid.cell) / CELL)
  const h = Math.floor((grid.height * grid.cell) / CELL)
  const position = new Float32Array(w * h * 3)
  for (let j = 0, a = 0; j < h; j++) {
    for (let i = 0; i < w; i++, a += 3) {
      const x = grid.x + i * CELL
      const z = grid.z + j * CELL
      position[a] = x
      position[a + 1] = ground.landAt(x, z)
      position[a + 2] = z
    }
  }
  const index: number[] = []
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i
      // The seabed casts nothing worth drawing.
      if (Math.max(position[a * 3 + 1]!, position[(a + w + 1) * 3 + 1]!) < 0) continue
      index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1))
  const mesh = new Mesh(geometry, new MeshBasicNodeMaterial())
  mesh.castShadow = true
  mesh.frustumCulled = false
  mesh.layers.set(LAND)
  return mesh
}
