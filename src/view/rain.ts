import {
  BufferAttribute, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  Mesh, MeshBasicNodeMaterial, type Node,
} from 'three/webgpu'
import {
  abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cross, dot,
  float, floor, fract, length, max, normalize, positionGeometry, smoothstep, step,
  varying, vec2, vec3, vec4,
} from 'three/tsl'
import type { Ground } from './ground'
import type { Medium } from './medium'

const BOX = 24
const CELL = 0.37
const SIDE = 60

/** One impact in each square. The airborne bead and both sides of the surface share its centre and age. */
function impact(cell: Node<'vec2'>, time: Node<'float'>) {
  const p = fract(cell.xyx.mul(vec3(0.1031, 0.103, 0.0973))).toVar()
  const hash = p.add(dot(p, p.yzx.add(33.33))).toVar()
  const seed = fract(hash.xxy.add(hash.yzz).mul(hash.zyx)).toVar()
  const cycle = time.mul(1.65).add(seed.z).toVar()
  const offset = fract(seed.xy.add(floor(cycle).mul(vec2(0.618, 0.414)))).toVar()
  const centre = cell.add(offset.mul(0.46).add(0.27)).mul(CELL)
  const size = fract(dot(offset, vec2(13.9, 17.3))).mul(0.54).add(0.46).toVar()
  return { centre, age: fract(cycle).toVar(), size }
}

export function drops(count: number, seed: (i: number) => number[]) {
  const geometry = new InstancedBufferGeometry()
  geometry.instanceCount = count
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const seeds = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) seeds.set(seed(i), i * 4)
  geometry.setAttribute('drop', new InstancedBufferAttribute(seeds, 4))
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: DoubleSide })
  material.forceSinglePass = true
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  return mesh
}

export class Rain {
  readonly object = new Group()

  constructor(ground: Ground, medium: Medium) {
    const { ambient, rain } = medium.sky.light
    const seed = attribute('drop', 'vec4') as unknown as Node<'vec4'>
    const falling = drops(17000, () => [Math.random(), Math.random(), Math.random(), Math.random()])
    const velocity = vec3(-0.86, seed.w.mul(-2.5).sub(6), 0.27)
    const centre = fract(seed.xyz.add(velocity.mul(medium.time).sub(cameraPosition).div(BOX)).add(0.5)).sub(0.5).mul(BOX).toVar()
    const distance = length(centre).toVar()
    const across = normalize(cross(velocity, centre).add(vec3(1e-6))).toVar()
    const width = max(distance.mul(0.00085), 0.0016)
    const point = centre.add(cameraPosition).add(velocity.mul(positionGeometry.y.mul(0.008))).add(across.mul(positionGeometry.x.mul(width))).toVar()
    const surface = medium.swell.height(point.xz, ground.height(point.xz))
    const opacity = smoothstep(0.55, 1.6, distance).mul(smoothstep(12, 5, distance))
      .mul(seed.w.mul(0.19).add(0.12)).mul(float(0.004).div(width).min(1))
    const air = step(0, varying(point.y.sub(surface))).mul(step(0, medium.lensHeight(normalize(varying(centre)))))
    const outdoors = (at: Node<'vec3'>) => smoothstep(0.86, 0.99, ground.daylight(at))
    const spot = smoothstep(1, 0.05, length(varying(positionGeometry.xy)))
    falling.material.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(point, 1)))
    falling.material.outputNode = vec4(ambient.mul(1.5), varying(opacity.mul(outdoors(point))).mul(air).mul(spot).mul(rain))

    const splash = drops(SIDE * SIDE, i => [i % SIDE - SIDE / 2, Math.floor(i / SIDE) - SIDE / 2, 0, 0])
    const cell = floor(cameraPosition.xz.div(CELL)).add(seed.xy)
    const { centre: at, age, size: strength } = impact(cell, medium.time)
    const bed = ground.height(at).toVar()
    const level = medium.swell.height(at, bed).toVar()
    const lift = age.mul(float(0.26).sub(age)).mul(1.8).mul(strength)
    const view = cameraViewMatrix.mul(vec4(at.x, level.add(lift), at.y, 1)).toVar()
    const size = max(length(view.xyz).mul(0.001), 0.004)
    const bead = positionGeometry.xy.mul(vec2(1, 1.65)).mul(size).mul(strength)
    const shown = smoothstep(0.26, 0.12, age).mul(smoothstep(10, 4, length(view.xyz))).mul(step(0.015, level.sub(bed)))
    splash.material.vertexNode = cameraProjectionMatrix.mul(view.add(vec4(bead, 0, 0)))
    splash.material.outputNode = vec4(ambient.mul(1.65), varying(shown.mul(outdoors(vec3(at.x, level, at.y)))).mul(spot).mul(rain).mul(0.72))
    this.object.add(falling, splash)
  }
}

export function rings(at: Node<'vec2'>, time: Node<'float'>): Node<'vec3'> {
  const { centre, age, size } = impact(floor(at.div(CELL)), time)
  const delta = at.sub(centre).toVar()
  const r = length(delta).toVar()
  const edge = r.sub(age.mul(0.094).mul(size)).toVar()
  const crest = smoothstep(0.0065, 0, abs(edge)).add(smoothstep(0.006, 0, abs(edge.add(0.018))).mul(0.32))
  const trough = smoothstep(0.007, 0, abs(edge.add(0.008)))
  const ripple = crest.sub(trough).mul(smoothstep(1, 0.15, age)).mul(size).toVar()
  const radial = delta.div(r.max(0.001)).toVar()
  const glint = dot(radial, vec2(0.8, 0.6)).mul(0.62).add(0.72)
  return vec3(radial.mul(ripple.mul(0.19)), ripple.mul(glint))
}
