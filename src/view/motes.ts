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
  fract,
  length,
  positionGeometry,
  smoothstep,
  uniform,
  varying,
  vec3,
  vec4,
} from 'three/tsl'

const COUNT = 700
/** Side of the cube of water around the eye that holds the motes. */
const BOX = 9

/** Specks adrift in the water. In open blue they are the only thing that shows the swimmer moving. */
export class Motes {
  readonly mesh: Mesh
  private readonly drift = uniform(0)
  private readonly surface = uniform(0)

  constructor() {
    const geometry = new InstancedBufferGeometry()
    geometry.instanceCount = COUNT
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    const seeds = Float32Array.from({ length: COUNT * 4 }, (_, i) => (Math.sin(i * 127.1 + 3.7) * 43758.5453) % 1)
    geometry.setAttribute('seed', new InstancedBufferAttribute(seeds.map(Math.abs), 4))

    const seed = attribute('seed', 'vec4') as unknown as Node<'vec4'>
    const flow = vec3(this.drift.mul(0.05), this.drift.mul(-0.012), this.drift.mul(0.03))
    const corner = cameraPosition.sub(BOX / 2)
    const centre = fract(seed.xyz.add(flow.sub(corner).div(BOX))).mul(BOX).add(corner).toVar()
    const away = length(centre.sub(cameraPosition)).toVar()
    const size = seed.w.pow(3).mul(0.006).add(0.0022)
    const view = cameraViewMatrix.mul(vec4(centre, 1))

    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
    material.vertexNode = cameraProjectionMatrix.mul(view.add(vec4(positionGeometry.xy.mul(size), 0, 0)))
    const shown = smoothstep(0.35, 0.9, away)
      .mul(smoothstep(BOX / 2, BOX / 4, away))
      .mul(smoothstep(0, -0.15, centre.y.sub(this.surface)))
    const spot = smoothstep(1, 0.2, length(varying(positionGeometry.xy)))
    material.outputNode = vec4(vec3(0.62, 0.8, 0.78), varying(shown).mul(spot).mul(0.5))
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }

  update(time: number, surface: number, eye: number): void {
    this.drift.value = time
    this.surface.value = surface
    this.mesh.visible = eye < surface
  }
}
