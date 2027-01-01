import {
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  Mesh,
  MeshBasicNodeMaterial,
  Vector2,
  Vector3,
  type Node,
  type Object3D,
} from 'three/webgpu'
import { abs, dot, float, Fn, If, max, mix, positionWorld, shadow, smoothstep, uniform, vec2, vec3 } from 'three/tsl'
import type { Ground } from './ground'
import { SUN } from './water/sun'

/** Camera layer of things that never move. The eye sees them, but the map of moving shadows does not. */
export const STILL = 1
/** Layer of the plain copy of the land that only still shadows see. */
const LAND = 2
/** In no other use. A shadow camera left on layer 0 alone would copy the eye's layers. */
const UNUSED = 31

/** Half the widths of the squares that get shadows, in metres. */
const NEAR = 20
const MIDDLE = 75
const WHOLE = 760
/** How far the eye goes before the middle map is drawn again. */
const STRIDE = 18

const across = new Vector3(0, 1, 0).cross(SUN).normalize()
const upward = new Vector3().crossVectors(SUN, across)

class Map {
  readonly centre = uniform(new Vector2())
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
  aim(at: Vector3, back: number): void {
    const { lamp, half } = this
    const texel = (2 * half) / lamp.shadow.mapSize.x
    const snap = (axis: Vector3) => Math.round(at.dot(axis) / texel) * texel
    const x = snap(across)
    const y = snap(upward)
    this.centre.value.set(x, y)
    this.at.copy(SUN).multiplyScalar(at.dot(SUN)).addScaledVector(across, x).addScaledVector(upward, y)
    lamp.target.position.copy(this.at)
    lamp.position.copy(this.at).addScaledVector(SUN, back)
    lamp.target.updateMatrixWorld()
    lamp.updateMatrixWorld()
  }

  /** 0 inside, rising to 1 at the rim. */
  rim(): Node<'float'> {
    const p = vec2(dot(positionWorld, vec3(across.x, across.y, across.z)), dot(positionWorld, vec3(upward.x, upward.y, upward.z)))
    const d = abs(p.sub(this.centre)).div(this.half).toVar()
    return smoothstep(0.86, 0.97, max(d.x, d.y))
  }
}

/**
 * Sun shadows in three maps: a sharp one of moving things, drawn every frame, and two of the land
 * and its plants, drawn once and when the eye has gone some way.
 */
export class Shadows {
  /** Draws nothing for the eye. */
  readonly land: Mesh
  private readonly near: Map
  private readonly middle = new Map(MIDDLE)
  private readonly whole = new Map(WHOLE)
  private skip = false
  private readonly drawn = new Vector3(Infinity, 0, 0)

  constructor(sun: DirectionalLight, ground: Ground) {
    this.near = new Map(NEAR, sun)
    const { near, middle, whole } = this
    near.lamp.shadow.camera.layers.enable(UNUSED)
    near.lamp.shadow.camera.near = 1
    near.lamp.shadow.camera.far = 120
    near.lamp.shadow.normalBias = 0.012
    near.lamp.shadow.bias = -0.0002
    near.lamp.shadow.radius = 1.6
    for (const map of [near, middle, whole]) map.lamp.shadow.autoUpdate = false
    for (const map of [middle, whole]) {
      const { shadow: s } = map.lamp
      s.camera.layers.set(STILL)
      s.camera.layers.enable(LAND)
      s.camera.near = 1
    }
    middle.lamp.shadow.camera.far = 500
    middle.lamp.shadow.normalBias = 0.05
    middle.lamp.shadow.bias = -0.0003
    middle.lamp.shadow.radius = 2.2
    whole.lamp.shadow.camera.far = 1900
    whole.lamp.shadow.normalBias = 0.3
    whole.lamp.shadow.bias = -0.0003
    whole.lamp.shadow.radius = 1.2

    // Made once out here: the body below runs again for every material, and each needs the same maps.
    const [nearby, around, afar] = [near, middle, whole].map((map) => shadow(map.lamp) as unknown as Node<'float'>) as [
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
    ]
    sun.shadow.shadowNode = Fn(() => {
      const light = float(1).toVar()
      const beside = near.rim().toVar()
      If(beside.lessThan(1), () => {
        light.assign(mix(nearby, float(1), beside))
      })
      // The land and its plants shade nothing worth seeing far down.
      If(positionWorld.y.greaterThan(-1.5), () => {
        const beyond = middle.rim().toVar()
        If(beyond.lessThan(1), () => {
          light.mulAssign(mix(around, float(1), beyond))
        })
        If(beyond.greaterThan(0), () => {
          light.mulAssign(mix(float(1), afar, beyond))
        })
      })
      return light
    })() as unknown as typeof sun.shadow.shadowNode

    this.land = landCaster(ground)
  }

  setPixels(pixels: number): void {
    this.near.lamp.shadow.mapSize.setScalar(pixels * 0.75)
    for (const map of [this.middle, this.whole]) map.lamp.shadow.mapSize.setScalar(Math.max(2048, pixels))
    this.redraw()
  }

  /** Call when something still is added or changes. */
  redraw(): void {
    this.drawn.x = Infinity
  }

  /** Marks an object and everything in it as never moving. */
  static keepStill(object: Object3D): void {
    object.traverse((o) => o.layers.set(STILL))
  }

  update(focus: Vector3, eye: Vector3, dt: number): void {
    // At full speed every other frame is enough: a shadow one frame late cannot be told.
    this.skip = !this.skip && dt > 0 && dt < 0.02
    if (!this.skip) {
      this.near.aim(focus, 60)
      this.near.lamp.shadow.needsUpdate = true
    }
    if (this.drawn.distanceTo(eye) < STRIDE) return
    const first = !Number.isFinite(this.drawn.x)
    this.drawn.copy(eye)
    this.middle.aim(eye, 250)
    this.middle.lamp.shadow.needsUpdate = true
    if (!first) return
    this.whole.aim(centre, 950)
    this.whole.lamp.shadow.needsUpdate = true
  }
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
      position[a] = x - SUN.x * SINK
      position[a + 1] = ground.heightAt(x, z) - SUN.y * SINK
      position[a + 2] = z - SUN.z * SINK
    }
  }
  const index: number[] = []
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i
      // The seabed casts nothing worth drawing.
      if (Math.max(position[a * 3 + 1]!, position[(a + w + 1) * 3 + 1]!) < -0.5) continue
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
