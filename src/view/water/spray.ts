import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  type Node,
} from 'three/webgpu'
import {
  attribute,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cameraWorldMatrix,
  exp,
  float,
  length,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  select,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'

/** Drops and mist thrown up from the water. Each flies on its own once launched. */
export class Spray {
  readonly mesh: Mesh
  private readonly start: InstancedBufferAttribute
  private readonly launch: InstancedBufferAttribute
  private readonly time = uniform(0)
  private next = 0
  private state = 5

  constructor(tint: Node<'vec3'>, private readonly count = 2000) {
    this.start = new InstancedBufferAttribute(new Float32Array(count * 4), 4)
    this.launch = new InstancedBufferAttribute(new Float32Array(count * 4), 4)
    const geometry = new InstancedBufferGeometry()
    geometry.instanceCount = count
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    for (let i = 0; i < count; i++) this.start.setW(i, -100)
    for (const a of [this.start, this.launch]) a.setUsage(DynamicDrawUsage)
    geometry.setAttribute('start', this.start)
    geometry.setAttribute('launch', this.launch)

    const start = attribute('start', 'vec4') as unknown as Node<'vec4'>
    const launch = attribute('launch', 'vec4') as unknown as Node<'vec4'>
    const age = this.time.sub(start.w).toVar()
    // Mist is large and hangs in the air; drops are small and fall.
    const mist = smoothstep(0.05, 0.1, launch.w).toVar()
    const drag = mist.mul(2.6).add(0.5)
    const carried = float(1).sub(exp(age.mul(drag).negate())).div(drag)
    const fall = age.mul(age).mul(-4.9).mul(mist.mul(-0.86).add(1))
    const centre = start.xyz.add(launch.xyz.mul(carried)).add(vec3(age.mul(mist).mul(-0.8), fall, age.mul(mist).mul(0.2))).toVar()
    const motion = launch.xyz.mul(exp(age.mul(drag).negate())).add(vec3(0, age.mul(-9.8), 0))
    const life = mist.mul(0.9).add(0.9)
    const alive = smoothstep(life, life.mul(0.55), age).mul(smoothstep(-0.05, 0.02, centre.y.sub(start.y).add(0.02)))
    const view = cameraViewMatrix.mul(vec4(centre, 1)).toVar()
    const streak = cameraViewMatrix.mul(vec4(motion, 0)).xy
    const along = normalize(streak.add(vec2(1e-4, 1e-4))).toVar()
    const across = vec2(along.y, along.x.negate())
    const real = launch.w.mul(age.mul(mist).mul(2.2).add(1))
    // Never thinner than a pixel, only fainter.
    const size = max(real, view.z.negate().mul(0.0007)).toVar()
    const long = length(streak).mul(0.0045).mul(float(1).sub(mist)).add(size)
    const corner = along.mul(positionGeometry.y.mul(long)).add(across.mul(positionGeometry.x.mul(size)))
    // Mist thins out just above the water, which would otherwise cut it off in a straight line.
    const lift = centre.y.sub(start.y).add(cameraWorldMatrix.mul(vec4(corner, 0, 0)).y)
    const clearOfWater = mix(float(1), smoothstep(0, 0.3, varying(lift)), varying(mist))
    const shown = alive.greaterThan(0.001).and(age.greaterThanEqual(0))
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
    material.vertexNode = select(shown, cameraProjectionMatrix.mul(view.add(vec4(corner, 0, 0))), vec4(0, 0, -10, 1))
    const at = varying(vec2(along.x.mul(positionGeometry.y).add(across.x.mul(positionGeometry.x)), along.y.mul(positionGeometry.y).add(across.y.mul(positionGeometry.x))))
    const spot = smoothstep(1, softness(mist), length(varying(positionGeometry.xy)))
    // Up close a drop is clear: dark above, the sky upside down below, and one sharp glint of the sun.
    const near = varying(smoothstep(0.0035, 0.007, size.div(view.z.negate())).mul(float(1).sub(mist)))
    const glint = smoothstep(0.4, 0.15, length(at.sub(vec2(-0.2, 0.35))))
    const clear = mix(vec3(0.12, 0.3, 0.36), vec3(0.75, 0.95, 1.05), smoothstep(0.35, -0.6, at.y))
    const colour = mix(vec3(1.25, 1.3, 1.32), mix(clear, vec3(2.6), glint), near)
    const solid = mix(float(1), max(glint, float(0.62)), near)
    // Mist right in front of the camera would hide everything.
    const veil = mix(float(1), smoothstep(1, 14, view.z.negate()), mist)
    material.outputNode = vec4(colour.mul(tint), varying(alive.mul(veil).mul(float(0.8).sub(mist.mul(0.71))).mul(min(real.div(size), 1))).mul(spot).mul(solid).mul(clearOfWater))
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
  }

  get now(): number {
    return this.time.value
  }

  private random(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0
    return this.state / 2 ** 32
  }

  /** One drop, or a puff of mist if `size` is above 5 cm. */
  drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number): void {
    const i = this.next
    this.next = (i + 1) % this.count
    this.start.setXYZW(i, x, y, z, this.time.value)
    this.launch.setXYZW(i, vx, vy, vz, size)
    this.start.needsUpdate = this.launch.needsUpdate = true
  }

  /** A splash. `power` is roughly how fast the drops leave, in metres per second. */
  burst(x: number, y: number, z: number, count: number, power: number, vx = 0, vz = 0, size = 0.0042): void {
    for (let n = 0; n < count; n++) {
      const a = this.random() * 2 * Math.PI
      const out = this.random() * 0.55 * power
      const r = this.random() * 0.12
      this.drop(
        x + Math.cos(a) * r,
        y,
        z + Math.sin(a) * r,
        vx + Math.cos(a) * out,
        power * (0.5 + 0.9 * this.random()),
        vz + Math.sin(a) * out,
        size * (0.35 + 1.3 * this.random() ** 2),
      )
    }
  }

  update(time: number): void {
    this.time.value = time
  }
}

/** Mist fades from its middle, drops keep a firmer edge. */
function softness(mist: Node<'float'>): Node<'float'> {
  return varying(float(0.45).sub(mist.mul(0.45)))
}
