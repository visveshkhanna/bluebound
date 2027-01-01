import {
  BufferAttribute, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
  MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, Vector3, ZeroFactor, type Node,
} from 'three/webgpu'
import {
  attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, exp, float, length, max, min, mix, positionGeometry,
  select, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl'

const COUNT = 1800
/** Beyond this, in metres, nobody could make one out. */
const FAR = 24

/** Bubbles that rise and wobble, and clouds of sand that hang, all below the surface. */
export class Bubbles {
  readonly mesh: Mesh
  private readonly start = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)
  private readonly launch = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)
  private readonly kind = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)
  private readonly time = uniform(0)
  /** 1 while the eye is under water too. */
  private readonly below = uniform(0)
  private readonly eye = new Vector3()
  private next = 0
  private state = 11
  private until = -1
  enabled = true

  constructor(tint: Node<'vec3'>) {
    const geometry = new InstancedBufferGeometry()
    geometry.instanceCount = COUNT
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    for (let i = 0; i < COUNT; i++) this.start.setW(i, -100)
    for (const [name, a] of [['start', this.start], ['launch', this.launch], ['kind', this.kind]] as const) {
      a.setUsage(DynamicDrawUsage)
      geometry.setAttribute(name, a)
    }

    const start = attribute('start', 'vec4') as unknown as Node<'vec4'>
    const launch = attribute('launch', 'vec4') as unknown as Node<'vec4'>
    // Height of the surface above, seconds to live, seed, 1 for sand.
    const kind = attribute('kind', 'vec4') as unknown as Node<'vec4'>
    const age = this.time.sub(start.w).toVar()
    const sand = kind.w
    const radius = launch.w.mul(mix(float(0.5), float(1), sand)).mul(mix(age.mul(0.14), age.mul(0.9), sand).add(1)).toVar()
    const drag = mix(float(5.5), float(2.2), sand)
    const carried = float(1).sub(exp(age.mul(drag).negate())).div(drag).toVar()
    // Small ones hang in the water and large ones hurry up through it.
    const rise = mix(min(launch.w.mul(36).add(0.1), 0.34), float(-0.012), sand)
    const wobble = sin(vec2(7.3, 6.1).mul(age.add(kind.z.mul(20))).add(kind.z.mul(vec2(31, 47))))
      .mul(min(launch.w.mul(2.6), 0.016)).mul(smoothstep(0, 0.4, age)).mul(sand.oneMinus())
    const centre = start.xyz.add(launch.xyz.mul(carried)).add(vec3(wobble.x, rise.mul(age.sub(carried)), wobble.y)).toVar()
    const away = length(centre.sub(cameraPosition)).toVar()
    const shown = age.greaterThanEqual(0).and(age.lessThan(kind.y)).and(away.lessThan(FAR))
    // Never thinner than a pixel, only fainter.
    const size = max(radius, away.mul(0.00075)).toVar()
    const faint = radius.div(size)
    const life = smoothstep(kind.y, kind.y.mul(mix(float(0.85), float(0.15), sand)), age).mul(smoothstep(0, mix(float(0.03), float(0.3), sand), age))
    const murk = exp(away.mul(-0.13)).mul(smoothstep(mix(float(0.45), float(0.4), this.below), mix(float(1.1), float(1.3), this.below), away)).mul(mix(smoothstep(0.0, 0.012, kind.x.sub(centre.y)), float(1), sand))
    const shape = vec2(1, mix(sin(age.mul(17).add(kind.z.mul(60))).mul(0.12).add(0.8), float(0.8), sand))
    const view = cameraViewMatrix.mul(vec4(centre, 1))
    const at = varying(positionGeometry.xy)
    const r = length(at).toVar()
    // A bubble is a mirror at its rim, clear in the middle, with the sky caught near the top.
    const rim = smoothstep(0.45, 0.92, r)
    const glint = smoothstep(0.34, 0.1, length(at.sub(vec2(-0.25, 0.4))))
    const ball = max(rim.mul(0.42).add(0.1), glint.mul(0.8)).mul(smoothstep(1, 0.9, r)).mul(this.below.mul(0.55).add(0.45))
    const puff = smoothstep(1, 0, r).pow(1.6)
    const grain = varying(sand)
    const deep = varying(exp(vec3(0.24, 0.042, 0.027).mul(max(kind.x.sub(centre.y), 0).negate())))
    const colour = mix(vec3(0.84, 1, 1.02).mul(rim.mul(0.35).add(0.9)), vec3(0.5, 0.56, 0.49), grain)

    const material = new MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, fog: false,
      // The alpha already there is the height of whatever lies behind, which the surface needs later.
      blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    })
    material.vertexNode = select(shown, cameraProjectionMatrix.mul(view.add(vec4(positionGeometry.xy.mul(shape).mul(size), 0, 0))), vec4(0, 0, -10, 1))
    material.outputNode = vec4(colour.mul(tint).mul(deep), mix(ball, puff.mul(0.2), step(0.5, grain)).mul(varying(life.mul(murk).mul(faint))))
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
  }

  private random(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0
    return this.state / 2 ** 32
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, surface: number, life: number, sand: number): void {
    if (!this.enabled || (x - this.eye.x) ** 2 + (z - this.eye.z) ** 2 > FAR * FAR) return
    const i = this.next
    this.next = (i + 1) % COUNT
    const now = this.time.value
    this.start.setXYZW(i, x, y, z, now)
    this.launch.setXYZW(i, vx, vy, vz, size)
    this.kind.setXYZW(i, surface, life, this.random(), sand)
    this.until = Math.max(this.until, now + life)
    for (const a of [this.start, this.launch, this.kind]) a.needsUpdate = true
  }

  /** One bubble of `size` metres across its middle, which lasts until it reaches `surface`. */
  bubble(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, surface: number): void {
    const speed = Math.min(0.34, size * 36 + 0.1)
    this.add(x, y, z, vx, vy, vz, size, surface, Math.min(9, (surface - y) / speed + 0.9 + this.random() * 0.5), 0)
  }

  /** A puff of sand lifted off the bottom. */
  sand(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, surface: number): void {
    this.add(x, y, z, vx, vy, vz, size, surface, 2.6 + 2.4 * this.random(), 1)
  }

  update(time: number, eye: { x: number; y: number; z: number }, surface: number): void {
    this.time.value = time
    this.eye.set(eye.x, eye.y, eye.z)
    this.mesh.visible = this.enabled && time < this.until
    // The surface is drawn in between: over them from the air, behind them from the water.
    this.below.value = eye.y < surface ? 1 : 0
    this.mesh.renderOrder = eye.y < surface ? 3 : 1.5
  }
}
