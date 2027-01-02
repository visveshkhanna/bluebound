import { BoxGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, type Node } from 'three/webgpu'
import { abs, attribute, cameraPosition, dot, exp, float, floor, Fn, fract, length, max, min, mix, normalGeometry, normalize, positionGeometry, positionWorld, sin, smoothstep, step, varying, vec2, vec3, vec4 } from 'three/tsl'
import { TOWER, type City } from '../../site/city'
import type { Medium } from '../medium'
import type { Layer } from '../stage'

/** Everything further off is drawn here, so that it still fits before the mountains and the sky. */
const FAR = 6700

/** A distant city: plain blocks with rows of windows, all in one draw. */
export class CityView implements Layer {
  readonly object: Mesh

  constructor({ towers }: City, medium: Medium) {
    const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    const geometry = new InstancedBufferGeometry()
    for (const name of ['position', 'normal']) geometry.setAttribute(name, box.getAttribute(name))
    geometry.setIndex(box.getIndex())
    const count = towers.length / TOWER
    const spot = new Float32Array(count * 4), form = new Float32Array(count * 4)
    for (let n = 0; n < count; n++) {
      const [x, z, wide, deep, high, ground, turn, looks] = towers.slice(n * TOWER, (n + 1) * TOWER) as [number, number, number, number, number, number, number, number]
      spot.set([x, ground - 9, z, turn], n * 4)
      form.set([wide, high + 9, deep, looks], n * 4)
    }
    geometry.setAttribute('spot', new InstancedBufferAttribute(spot, 4))
    geometry.setAttribute('form', new InstancedBufferAttribute(form, 4))
    geometry.instanceCount = count
    const at = attribute('spot', 'vec4') as unknown as Node<'vec4'>, form4 = attribute('form', 'vec4') as unknown as Node<'vec4'>
    const turn = (v: Node<'vec3'>) => vec3(v.x.mul(sin(at.w.add(Math.PI / 2))).add(v.z.mul(sin(at.w))), v.y, v.z.mul(sin(at.w.add(Math.PI / 2))).sub(v.x.mul(sin(at.w))))
    const material = new MeshBasicNodeMaterial({ fog: false })
    material.positionNode = Fn(() => {
      const world = at.xyz.add(turn(positionGeometry.mul(form4.xyz))).toVar()
      const way = world.sub(cameraPosition).toVar()
      const away = length(way.xz).toVar()
      // The sea curves down in front of what is far away.
      way.y.subAssign(away.mul(away).div(1.48e7))
      return cameraPosition.add(way.mul(min(float(1), float(FAR).div(away))))
    })()
    const centre = at.xz.sub(cameraPosition.xz)
    const away = varying(length(centre))
    const side = varying(turn(normalGeometry))
    const face = varying(abs(normalGeometry.x))
    const own = varying(form4)
    const local = varying(positionGeometry.mul(form4.xyz))
    const { sky } = medium
    const { direct, ambient, sun, night } = sky.light
    const direction = normalize(positionWorld.sub(cameraPosition)).toVar()
    const tone = own.w
    const wall = mix(mix(vec3(0.42, 0.4, 0.37), vec3(0.55, 0.53, 0.49), fract(tone.mul(7.3))), vec3(0.2, 0.25, 0.29), step(0.72, tone))
    const lit = direct.mul(max(dot(side, sun), 0).mul(0.3)).add(ambient.mul(side.y.mul(0.25).add(0.6)))
    // Windows run together with distance, so each square of light stands for more of them.
    const coarse = max(float(1), floor(away.div(1500)))
    const across = mix(local.x, local.z, step(0.5, face)) as unknown as Node<'float'>
    const grid = vec2(across.div(coarse.mul(3.4)), local.y.div(coarse.mul(3.3))).toVar()
    const cell = floor(grid)
    const luck = fract(sin(dot(cell, vec2(12.99, 78.23)).add(tone.mul(311)).add(side.x.mul(5))).mul(43758.5))
    const pane = smoothstep(0.12, 0.2, fract(grid.x)).mul(smoothstep(0.92, 0.84, fract(grid.x))).mul(smoothstep(0.2, 0.3, fract(grid.y))).mul(smoothstep(0.9, 0.8, fract(grid.y))).mul(step(abs(side.y), 0.5))
    const day = wall.mul(pane.mul(0.3).oneMinus()).mul(lit)
    const warm = mix(vec3(1, 0.62, 0.28), vec3(0.85, 0.92, 1), step(0.8, fract(luck.mul(17))))
    const glow = warm.mul(pane).mul(step(0.56, luck)).mul(smoothstep(0.25, 0.9, night)).mul(0.62)
    const clear = exp(away.div(sky.light.visibility).pow(1.1).negate())
    const hazed = mix(sky.haze(direction), day, clear).add(glow.mul(mix(float(0.35), float(1), clear)))
    material.outputNode = vec4(mix(medium.beyond(direction), hazed, step(0, medium.lensHeight(direction))), float(100))
    this.object = new Mesh(geometry, material)
    this.object.frustumCulled = false
  }
}
