import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  type Node,
} from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  exp,
  fract,
  length,
  max,
  positionGeometry,
  sin,
  smoothstep,
  uniform,
  uniformArray,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import { Vector3, Vector4 } from 'three/webgpu'
import type { WaterLook } from '../site/site'

const COUNT = 1400
/** Side of the cube of water around the eye that holds the motes. */
const BOX = 9
/** Places where a hand or foot is moving the water. */
const STIRS = 4
const wanted = new Vector4()

/** Specks adrift in the water. In open blue they are the only thing that shows the swimmer moving. */
export class Motes {
  readonly mesh: Mesh
  /** Metres the water has carried them. */
  private readonly drift = uniform(new Vector3())
  private readonly time = uniform(0)
  private readonly surface = uniform(0)
  private readonly spots = Array.from({ length: STIRS }, () => new Vector4(0, -999, 0, 1))
  private readonly pushes = Array.from({ length: STIRS }, () => new Vector4())

  constructor(tint: Node<'vec3'>, night: Node<'float'>, down: WaterLook['down']) {
    const geometry = new InstancedBufferGeometry()
    geometry.instanceCount = COUNT
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    const seeds = Float32Array.from({ length: COUNT * 4 }, (_, i) => Math.abs((Math.sin(i * 127.1 + 3.7) * 43758.5453) % 1))
    geometry.setAttribute('seed', new InstancedBufferAttribute(seeds, 4))

    const seed = attribute('seed', 'vec4') as unknown as Node<'vec4'>
    const sway = sin(vec3(0.31, 0.23, 0.27).mul(this.time).add(seed.zxy.mul(40))).mul(0.09)
    const corner = cameraPosition.sub(BOX / 2)
    const adrift = fract(seed.xyz.add(this.drift.add(sway).sub(corner).div(BOX))).mul(BOX).add(corner).toVar()
    const spots = uniformArray(this.spots, 'vec4')
    const pushes = uniformArray(this.pushes, 'vec4')
    const swept = this.spots.reduce<Node<'vec3'>>((at, _, i) => {
      const spot = spots.element(i) as unknown as Node<'vec4'>
      const off = adrift.sub(spot.xyz)
      const push = (pushes.element(i) as unknown as Node<'vec4'>).xyz.add(off.mul(0.5))
      return at.add(push.mul(exp(off.dot(off).mul(-26))).mul(spot.w))
    }, adrift)
    const centre = swept.toVar()
    const away = length(centre.sub(cameraPosition)).toVar()
    // Mostly dust, with a few larger flakes. Close ones blur as they would in a camera.
    const flake = seed.w.pow(9)
    const size = flake.mul(0.0065).add(0.0011)
    const blur = smoothstep(0.9, 0.25, away).mul(0.006)
    const view = cameraViewMatrix.mul(vec4(centre, 1))
    const shape = vec3(positionGeometry.x, positionGeometry.y.mul(seed.y.mul(0.5).add(0.6)), 0)

    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
    material.vertexNode = cameraProjectionMatrix.mul(view.add(vec4(shape.xy.mul(size.add(blur)), 0, 0)))
    const shown = smoothstep(0.2, 0.5, away)
      .mul(smoothstep(BOX / 2, BOX / 4, away))
      .mul(smoothstep(0, -0.15, centre.y.sub(this.surface)))
      .mul(size.div(size.add(blur)).pow(1.3))
    const spot = smoothstep(1, 0.1, length(varying(positionGeometry.xy)))
    const daylight = exp(vec3(...down).mul(max(this.surface.sub(centre.y), 0).negate()))
    const flash = varying(smoothstep(0.001, 0.06, length(centre.sub(adrift))))
    const glimmer = vec3(0.01, 1.1, 0.89).mul(night).mul(flash)
    material.outputNode = vec4(vec3(0.72, 0.84, 0.8).mul(tint).mul(varying(daylight)).add(glimmer), varying(shown).mul(spot).mul(0.42))
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
  }

  /** Sweeps the motes aside around moving hands and feet, and lets them drift back. */
  stir(moving: readonly { x: number; y: number; z: number; vx: number; vy: number; vz: number }[], dt: number): void {
    const near = 1 - Math.exp(-dt * 12)
    const slow = 1 - Math.exp(-dt * 4)
    for (let i = 0; i < STIRS; i++) {
      const m = moving[i]
      const spot = this.spots[i]!
      if (!m) {
        spot.w *= 1 - slow
        continue
      }
      // The water keeps moving for a moment after the hand has passed.
      const fresh = spot.w < 0.02
      spot.x += (m.x - spot.x) * (fresh ? 1 : near)
      spot.y += (m.y - spot.y) * (fresh ? 1 : near)
      spot.z += (m.z - spot.z) * (fresh ? 1 : near)
      spot.w += (1 - spot.w) * slow
      this.pushes[i]!.lerp(wanted.set(m.vx * 0.06, m.vy * 0.06, m.vz * 0.06, 0), slow)
    }
  }

  update(time: number, dt: number, surface: number, eye: number, flow: { x: number; z: number }): void {
    const { drift } = this
    drift.value.x += (0.05 + flow.x) * dt
    drift.value.y -= 0.01 * dt
    drift.value.z += (0.03 + flow.z) * dt
    this.time.value = time
    this.surface.value = surface
    this.mesh.visible = eye < surface
  }
}
