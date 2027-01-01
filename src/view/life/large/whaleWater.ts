import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, type Node, type Texture,
} from 'three/webgpu'
import {
  attribute, cameraProjectionMatrix, cameraViewMatrix, length, max as nodeMax, mix, positionGeometry,
  smoothstep, texture, varying, vec2, vec3, vec4,
} from 'three/tsl'
import type { Stage } from '../../stage'

interface Blow {
  blowhole: { x: number; y: number; z: number }
  yaw: number
  length: number
}
const { sin, cos, PI, min, max, exp, sqrt } = Math
const clamp = (t: number) => min(1, max(0, t))
const count = 6200
const segments = 236
const rows = 10

function random(i: number) {
  const n = Math.imul(i ^ 0x8597, 0x45d9f3b)
  return (Math.imul(n ^ (n >>> 16), 0x45d9f3b) >>> 0) / 4294967296
}

function material() {
  return new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
}

/** The fast jet entrains air. The mist it leaves behind hangs much longer than the drops. */
export class WhaleWater {
  readonly object = new Group()
  private readonly centres = new InstancedBufferAttribute(new Float32Array(count * 4), 4)
  private readonly shapes = new InstancedBufferAttribute(new Float32Array(count * 4), 4)
  private readonly spray
  private readonly sheet
  private readonly positions = new BufferAttribute(new Float32Array((segments + 1) * (rows + 1) * 3), 3)
  private readonly film = new BufferAttribute(new Float32Array((segments + 1) * (rows + 1) * 3), 3)
  private used = 0

  constructor(noise: Texture, tint: Node<'vec3'>) {
    const quads = new InstancedBufferGeometry()
    quads.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    quads.setIndex([0, 1, 2, 0, 2, 3])
    quads.setAttribute('centre', this.centres.setUsage(DynamicDrawUsage))
    quads.setAttribute('shape', this.shapes.setUsage(DynamicDrawUsage))
    const centre = attribute('centre', 'vec4') as unknown as Node<'vec4'>
    const shape = attribute('shape', 'vec4') as unknown as Node<'vec4'>
    const view = cameraViewMatrix.mul(vec4(centre.xyz, 1))
    const size = nodeMax(centre.w, view.z.mul(-0.0006))
    const corner = vec2(positionGeometry.x.mul(size), positionGeometry.y.mul(shape.x.add(size)))
    const drops = material()
    drops.vertexNode = cameraProjectionMatrix.mul(view.add(vec4(corner, 0, 0)))
    const uv = varying(positionGeometry.xy)
    const cloud = varying(shape.z)
    const swirl = texture(noise, uv.mul(0.32).add(varying(shape.w))).b
    const radius = length(uv).add(swirl.sub(0.5).mul(cloud).mul(0.78))
    const alpha = varying(shape.y.mul(centre.w.div(size))).mul(smoothstep(1, cloud.oneMinus().mul(0.72), radius).pow(1.65))
    const lit = mix(vec3(0.58, 0.82, 0.94), vec3(1.65), smoothstep(-0.48, 0.62, uv.y))
    drops.outputNode = vec4(mix(lit, vec3(1.52, 1.6, 1.65), cloud).mul(tint), alpha)
    this.spray = new Mesh(quads, drops)
    this.spray.renderOrder = 5

    const wall = new BufferGeometry()
    const indices = []
    for (let i = 0; i < segments; i++) for (let j = 0; j < rows; j++) {
      const a = i * (rows + 1) + j, b = a + rows + 1
      indices.push(a, b, b + 1, a, b + 1, a + 1)
    }
    wall.setIndex(indices)
    wall.setAttribute('position', this.positions.setUsage(DynamicDrawUsage))
    wall.setAttribute('film', this.film.setUsage(DynamicDrawUsage))
    const skin = material()
    skin.side = DoubleSide
    skin.forceSinglePass = true
    const film = varying(attribute('film', 'vec3') as unknown as Node<'vec3'>)
    const strand = texture(noise, film.xy).ba
    const pores = texture(noise, film.xy.mul(vec2(1.8, 4.6))).b
    const froth = strand.x.mul(0.5).add(strand.y.mul(0.22)).add(pores.mul(0.28))
    const cover = smoothstep(0.44, 0.72, froth.add(film.z.mul(0.19))).mul(smoothstep(0, 0.45, film.z))
    skin.outputNode = vec4(mix(vec3(0.25, 0.53, 0.67), vec3(1.6), smoothstep(0.25, 0.64, froth)).mul(tint), cover.mul(0.72))
    this.sheet = new Mesh(wall, skin)
    this.sheet.renderOrder = 4
    this.sheet.frustumCulled = this.spray.frustumCulled = false
    this.object.add(this.sheet, this.spray)
  }

  begin() {
    this.used = 0
    this.sheet.visible = false
  }

  end() {
    this.spray.visible = this.used > 0
    if (!this.used) return
    this.spray.geometry.instanceCount = this.used
    for (const buffer of [this.centres, this.shapes]) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0, this.used * 4)
      buffer.needsUpdate = true
    }
  }

  private drop(x: number, y: number, z: number, radius: number, stretch: number, alpha: number, seed: number, mist = false) {
    if (this.used >= count || alpha < 0.001) return
    this.centres.setXYZW(this.used, x, y, z, radius)
    this.shapes.setXYZW(this.used, stretch, alpha, Number(mist), random(seed))
    this.used++
  }

  blow(start: Blow, age: number) {
    const size = start.length / 14.2
    const { x, y, z } = start.blowhole
    for (let i = 0; i < 410; i++) {
      const delay = 0.65 * (i / 410) ** 1.4
      const t = age - delay
      if (t < 0) continue
      const a = i * 2.4
      const h = (1 - exp(-4.6 * t)) * (1 - delay * 1.25)
      const reach = sqrt(random(i + 40))
      const height = h * (4.7 - 1.6 * reach ** 3) * (0.62 + 0.5 * random(i + 800))
      const radius = size * reach * (h * 1.52 + t * 0.22)
      const fade = clamp(1 - t / (2.6 + 1.6 * random(i + 19)))
      this.drop(
        x + radius * cos(a) + delay * sin(start.yaw) * 1.65 - 0.84 * t,
        y + height * size - 0.12 * t ** 2,
        z + radius * sin(a) + delay * cos(start.yaw) * 1.65 + 0.21 * t,
        size * (0.09 + 0.49 * h + 0.13 * t), size * 0.18, 0.092 * fade ** 1.7, i, true,
      )
    }
  }

  breach(stage: Stage, hit: { x: number; z: number; yaw: number }, t: number, dt: number) {
    const { x, z, yaw } = hit
    const sx = sin(yaw), sz = cos(yaw)
    const level = stage.waterAt(x, z)
    const fade = clamp((1.86 - t) * 1.06)
    this.sheet.visible = fade > 0
    for (let i = 0; i <= segments; i++) {
      const a = 2 * PI * i / segments
      const u = sin(a), v = cos(a)
      const dx = sx * v + sz * u, dz = sz * v - sx * u
      const px = x + 4.6 * sx * v + sz * u, pz = z + 4.6 * sz * v - sx * u
      const ragged = random(i % segments)
      const speed = 7.25 + 1.21 * sin(3 * a) + 0.92 * sin(13 * a) + 0.62 * cos(27 * a) + 2.24 * ragged
      const out = 2.6 + sin(7 * a) + 0.9 * cos(17 * a) + 1.04 * random(i % segments + 315)
      const local = t - 0.12 * (1 + v)
      if (this.sheet.visible) for (let j = 0; j <= rows; j++) {
        const f = j / rows
        const flight = max(0, local - (1 - f) * 0.32)
        const h = max(0, (speed * (0.28 + 0.72 * f) - 4.9 * flight) * flight)
        const curl = 0.27 * sin(a * 35 + f * 8) + 0.17 * cos(a * 27 - f * 16)
        const reach = out * flight * (0.75 + f * 0.25) + curl * clamp(flight * 3)
        const tear = clamp((1.45 + 0.44 * ragged - 0.43 * f - t) * 1.6)
        const k = i * (rows + 1) + j
        this.positions.setXYZ(k, px + dx * reach, level + h - 0.18, pz + dz * reach)
        this.film.setXYZ(k, 11 * i / segments, f * 0.72 - t * 0.2, tear * clamp(h * 2) * (1 - f ** 6))
      }
      if (i === segments) break
      for (let j = 0; j < 22; j++) {
        const seed = 22 * i + j
        const flight = local - 0.29 * random(seed + 137)
        if (flight < 0) continue
        const lift = speed * (0.47 + 0.72 * random(seed + 411))
        const h = flight * (lift - 4.9 * flight)
        if (h <= 0) continue
        const reach = flight * (out + random(seed + 211) * 2.7 - 0.7)
        const drift = (random(seed + 122) - 0.5) * (1.5 + flight)
        const mist = j < 5
        this.drop(px + dx * reach - dz * drift, level + h, pz + dz * reach + dx * drift,
          mist ? 0.17 + flight * 0.24 : 0.009 + 0.043 * random(seed + 45) ** 3,
          mist ? 0.04 : 0.006 * Math.abs(lift - 9.8 * flight), mist ? 0.066 * fade : 0.83, seed, mist)
      }
    }
    this.positions.needsUpdate = this.film.needsUpdate = true
    // New patches appear where successive parts of the crown land.
    if (dt > 0) for (let i = 0; i < 14; i++) {
      const a = 2.4 * i + 0.3 * sin(3 * t + i)
      const along = cos(a) * (4 + t * (1 + random(i)))
      const side = sin(a) * (1 + t * (1.12 + 1.58 * random(i + 9)))
      const power = 0.28 + random(i + 67)
      stage.wakes.touch(x + sx * along + sz * side, z + sz * along - sx * side,
        0.59 + 0.66 * power, dt * power, dt * power * (0.87 + 0.62 * sin(6 * t + i)) * clamp(3.4 - t))
    }
  }
}
