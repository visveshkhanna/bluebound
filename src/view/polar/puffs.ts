import {
  CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh, MeshBasicNodeMaterial, OneFactor,
  OneMinusSrcAlphaFactor, SrcAlphaFactor, ZeroFactor, type Node, type Texture,
} from 'three/webgpu'
import { attribute, cameraProjectionMatrix, cameraViewMatrix, length, positionGeometry, smoothstep, texture, varying, vec2, vec3, vec4 } from 'three/tsl'
import type { Frame, Layer } from '../stage'
import type { Daylight } from '../water/sun'

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; grow: number; age: number; life: number; dense: number; heavy: number }

const ROOM = 220

/** Soft clouds of fine ice or of breath in cold air. */
export class Puffs implements Layer {
  readonly object: Mesh
  private readonly list: Puff[] = []
  private readonly place = new InstancedBufferAttribute(new Float32Array(ROOM * 4), 4)
  private readonly looks = new InstancedBufferAttribute(new Float32Array(ROOM * 2), 2)
  private readonly geometry = new InstancedBufferGeometry()

  constructor(noise: Texture, light: Daylight) {
    const g = this.geometry
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    this.place.setUsage(DynamicDrawUsage)
    this.looks.setUsage(DynamicDrawUsage)
    g.setAttribute('place', this.place)
    g.setAttribute('looks', this.looks)
    g.instanceCount = 0
    // The water reads the height of what lies behind from alpha, so that is left alone.
    const material = new MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, fog: false, blending: CustomBlending,
      blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    })
    const place = attribute('place', 'vec4') as unknown as Node<'vec4'>
    const looks = attribute('looks', 'vec2') as unknown as Node<'vec2'>
    const corner = varying(positionGeometry.xy) as unknown as Node<'vec2'>
    const own = varying(looks) as unknown as Node<'vec2'>
    material.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(place.xyz, 1)).add(vec4(positionGeometry.xy.mul(place.w), 0, 0)))
    const swirl = texture(noise, corner.mul(0.16).add(vec2(own.y, own.y.mul(1.7)))) as unknown as Node<'vec4'>
    const soft = smoothstep(1, 0.1, length(corner).add(swirl.a.sub(0.5).mul(0.8))).mul(smoothstep(0.98, 0.6, length(corner)))
    material.outputNode = vec4(light.direct.mul(0.13).add(light.ambient.mul(0.5)).mul(vec3(0.86, 0.97, 1.08)).mul(swirl.b.mul(0.35).add(0.75)), soft.mul(own.x))
    this.object = new Mesh(g, material)
    this.object.frustumCulled = false
    this.object.renderOrder = 4
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, dense: number, heavy = 0): void {
    if (this.list.length < ROOM) this.list.push({ x, y, z, vx, vy, vz, size, grow, age: 0, life, dense, heavy })
  }

  update({ dt }: Frame): void {
    const { list, place, looks } = this
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i]!
      p.age += dt
      if (p.age < p.life) {
        const drag = Math.exp(-dt * 0.9)
        p.vx *= drag
        p.vz *= drag
        p.vy = p.vy * drag - p.heavy * dt
        p.x += p.vx * dt
        p.y = Math.max(p.y + p.vy * dt, p.heavy ? p.size * 0.3 : -Infinity)
        p.z += p.vz * dt
        p.size += p.grow * dt
        continue
      }
      list[i] = list[list.length - 1]!
      list.pop()
    }
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!, t = p.age / p.life
      place.setXYZW(i, p.x, p.y, p.z, p.size)
      looks.setXY(i, p.dense * Math.min(1, t * 9) * (1 - t) ** 1.4, p.life * 3.7 + p.vx)
    }
    this.geometry.instanceCount = list.length
    this.object.visible = list.length > 0
    place.needsUpdate = looks.needsUpdate = list.length > 0
  }
}
