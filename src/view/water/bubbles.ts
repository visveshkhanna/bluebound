import {
  BufferAttribute, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
  MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, Vector3, ZeroFactor, type Node,
} from 'three/webgpu'
import {
  attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dot, exp, float, length, max, min, mix, positionGeometry,
  select, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { sendAll, sendRow } from '../sent'
import type { Wakes } from './wakes'

const BREATH = 640
const COUNT = BREATH + 1440
/** Beyond this, in metres, nobody could make one out. */
const FAR = 24

/** Bubbles that rise and wobble, and clouds of sand that hang, all below the surface. */
export class Bubbles {
  readonly mesh: Mesh
  readonly focus = new Vector3()
  private readonly start = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)
  private readonly launch = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)
  private readonly kind = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)
  private readonly time = uniform(0)
  /** 1 while the eye is under water too. */
  private readonly below = uniform(0)
  private readonly eye = new Vector3()
  private readonly popAt = new Float32Array(BREATH)
  private breath = 0
  private next = BREATH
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
      geometry.setAttribute(name, a)
    }

    const start = attribute('start', 'vec4') as unknown as Node<'vec4'>
    const launch = attribute('launch', 'vec4') as unknown as Node<'vec4'>
    // Height of the surface above, seconds to live, seed, 1 for sand or -1 for breath.
    const kind = attribute('kind', 'vec4') as unknown as Node<'vec4'>
    const age = this.time.sub(start.w).toVar()
    const sand = max(kind.w, 0).toVar()
    const air = max(kind.w.negate(), 0).toVar()
    const radius = launch.w.mul(mix(float(0.5), float(1), sand)).mul(mix(min(age.mul(0.117), 0.75), age.mul(0.9), sand).add(1)).toVar()
    const drag = mix(float(5.5), float(2.2), sand)
    const carried = float(1).sub(exp(age.mul(drag).negate())).div(drag).toVar()
    // Small ones hang in the water and large ones hurry up through it.
    const rise = mix(min(launch.w.mul(36).add(0.1), 0.34).add(air.mul(launch.w).mul(4)), float(-0.012), sand)
    const wobble = sin(vec2(7.3, 6.1).mul(age.add(kind.z.mul(20))).add(kind.z.mul(vec2(31, 47))))
      .mul(min(launch.w.mul(1.9), 0.042)).mul(smoothstep(0, 0.4, age)).mul(sand.oneMinus())
    const centre = start.xyz.add(launch.xyz.mul(carried)).add(vec3(wobble.x, rise.mul(age.sub(carried)), wobble.y)).toVar()
    const away = length(centre.sub(cameraPosition)).toVar()
    const shown = age.greaterThanEqual(0).and(age.lessThan(kind.y)).and(away.lessThan(FAR))
    // Never thinner than a pixel, only fainter.
    const size = max(radius, away.mul(mix(float(0.00075), float(0.0012), air))).toVar()
    const faint = mix(radius.div(size), radius.div(size).sqrt(), air)
    const small = varying(smoothstep(0.008, 0.001, radius.div(max(0.05, away))).mul(air))
    const life = smoothstep(kind.y, kind.y.mul(mix(float(0.85), float(0.15), sand)), age).mul(smoothstep(0, mix(float(0.03), float(0.3), sand), age))
    // Let the plume pass around the line of sight in chase view. At the eyes it can skim the mask.
    const line = uniform(this.focus).sub(cameraPosition).toVar()
    const chase = smoothstep(0.75, 1.7, length(line)).mul(air)
    const t = dot(centre.sub(cameraPosition), line).div(max(0.01, dot(line, line))).toVar()
    const clear = smoothstep(0.7, 1.04, t)
    const offAxis = length(centre.sub(cameraPosition).sub(line.mul(t)))
    const trail = mix(float(1), max(clear, smoothstep(0.08, 0.55, offAxis)), chase)
    const near = mix(smoothstep(0.4, 1.35, away), smoothstep(0.1, 0.38, away), air.sub(chase))
    // Breath is a bright mirror, and shows through the water further than a splash or sand does.
    const murk = exp(away.mul(mix(float(-0.105), float(-0.035), air))).mul(near).mul(trail).mul(mix(smoothstep(0.0, 0.012, kind.x.sub(centre.y)), float(1), sand))
    const cap = smoothstep(0.006, 0.021, radius).mul(air).toVar()
    const phase = age.mul(10).add(kind.z.mul(89)).toVar()
    const skew = varying(sin(phase).mul(cap).mul(0.26))
    const bend = varying(cap.mul(sin(phase.mul(0.74)).mul(0.3).add(0.18)))
    const ripple = varying(phase)
    const wobbling = sin(age.mul(17).add(kind.z.mul(60))).mul(0.1).add(0.94)
    const shape = vec2(1, mix(wobbling.sub(cap.mul(kind.z.mul(0.31).add(0.16))), float(0.8), sand))
    const view = cameraViewMatrix.mul(vec4(centre, 1))
    const at = varying(positionGeometry.xy)
    const wave = sin(at.x.mul(9).add(at.y.mul(4)).add(ripple)).toVar()
    const jitter = wave.mul(0.11).mul(bend)
    const arc = at.x.mul(at.x).sub(0.34).mul(bend).add(at.x.mul(skew))
    const lens = vec2(at.x.mul(1.07), at.y.mul(1.22).add(arc)).toVar()
    const r = length(lens).add(jitter).toVar()
    // Reflect a warped strip of bright surface over a clear centre and a darker underside.
    const flicker = sin(lens.x.mul(11).add(ripple).add(lens.y.mul(3))).mul(0.35).add(0.63)
    const rim = smoothstep(0.91, 0.977, r.add(wave.mul(0.026))).mul(flicker).toVar()
    const reflection = lens.y.mul(r.oneMinus().max(0).sqrt()).mul(2.6).add(jitter.mul(2.5)).add(skew)
    const sky = smoothstep(0.58, 0.92, reflection).mul(flicker.mul(0.48).add(0.48))
    const band = smoothstep(0.37, 0.02, reflection.add(0.74).abs()).mul(0.38)
    const glint = smoothstep(0.32, 0.025, length(lens.sub(vec2(skew.sub(0.24), 0.52)).mul(vec2(0.6, 1.5))))
    const shine = max(rim, max(glint, sky)).toVar()
    const opacity = max(small.mul(0.83), shine.mul(0.81).add(band).add(0.083))
    const ball = opacity.mul(smoothstep(1, 0.966, r)).mul(this.below.mul(0.55).add(0.45))
    const puff = smoothstep(1, 0, r).pow(1.6)
    const grain = varying(sand)
    const deep = varying(exp(vec3(0.24, 0.042, 0.027).mul(max(kind.x.sub(centre.y), 0).add(away.mul(sand).mul(0.5)).negate())))
    const mirror = max(small, shine.sqrt()).toVar()
    const silver = mix(vec3(0.014, 0.11, 0.19), vec3(1.42, 1.62, 1.78), mirror)
    const colour = mix(silver, vec3(0.86, 0.84, 0.68), grain)

    const material = new MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, fog: false,
      // The alpha already there is the height of whatever lies behind, which the surface needs later.
      blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    })
    material.vertexNode = select(shown, cameraProjectionMatrix.mul(view.add(vec4(positionGeometry.xy.mul(shape).mul(size), 0, 0))), vec4(0, 0, -10, 1))
    material.outputNode = vec4(colour.mul(tint).mul(deep), mix(ball, puff.mul(0.3), step(0.5, grain)).mul(varying(life.mul(murk).mul(faint))))
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
  }

  private random(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0
    return this.state / 2 ** 32
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, surface: number, life: number, sand: number): void {
    if ((!this.enabled && sand >= 0) || (x - this.eye.x) ** 2 + (z - this.eye.z) ** 2 > FAR * FAR) return
    const i = sand < 0 ? this.breath : this.next
    if (sand < 0) this.breath = (i + 1) % BREATH
    else this.next = i + 1 === COUNT ? BREATH : i + 1
    const now = this.time.value
    this.start.setXYZW(i, x, y, z, now)
    this.launch.setXYZW(i, vx, vy, vz, size)
    this.kind.setXYZW(i, surface, life, this.random(), sand)
    this.until = Math.max(this.until, now + life)
    sendRow(this.start, i)
    sendRow(this.launch, i)
    sendRow(this.kind, i)
  }

  /** Keep a reserve for breath so a splash cannot erase a diver's whole trail. */
  exhale(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, surface: number): void {
    if (surface <= y || (x - this.eye.x) ** 2 + (z - this.eye.z) ** 2 > FAR * FAR) return
    const rise = Math.min(0.34, size * 36 + 0.1) + 4 * size
    const seconds = Math.max(0.04, (surface - y + (rise - vy) / 5.5) / rise)
    this.popAt[this.breath] = size >= 0.019 && seconds < 14 ? this.time.value + seconds : 0
    this.add(x, y, z, vx, vy, vz, size, surface, Math.min(15, seconds + 0.5), -1)
  }

  pop(wakes: Pick<Wakes, 'touch'>): void {
    for (let i = 0; i < BREATH; i++) {
      if (!this.popAt[i] || this.popAt[i]! > this.time.value) continue
      this.popAt[i] = 0
      const x = this.start.getX(i) + this.launch.getX(i) / 5.5
      const z = this.start.getZ(i) + this.launch.getZ(i) / 5.5
      const size = this.launch.getW(i)
      wakes.touch(x, z, 0.046 + size, 2.5 * size, size * 0.3)
    }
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
    if (time < this.time.value) {
      this.popAt.fill(0)
      for (let i = 0; i < COUNT; i++) this.start.setW(i, -100)
      sendAll(this.start)
      this.until = -1
    }
    this.time.value = time
    this.eye.set(eye.x, eye.y, eye.z)
    this.mesh.visible = time < this.until
    // The surface is drawn in between: over them from the air, behind them from the water.
    this.below.value = eye.y < surface ? 1 : 0
    this.mesh.renderOrder = eye.y < surface ? 3 : 1.5
  }
}
