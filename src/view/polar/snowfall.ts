import { Group, type Node } from 'three/webgpu'
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, fract, length, max, normalize, positionGeometry, sin, smoothstep, step, varying, vec3, vec4 } from 'three/tsl'
import type { Medium } from '../medium'
import { drops } from '../rain'

const BOX = 17

/** Snow comes down where it would rain elsewhere, slowly and with the wind in it. */
export class Snowfall {
  readonly object = new Group()

  constructor(medium: Medium) {
    const { ambient, rain } = medium.sky.light
    const seed = attribute('drop', 'vec4') as unknown as Node<'vec4'>
    const flakes = drops(15000, () => [Math.random(), Math.random(), Math.random(), Math.random()])
    const fall = vec3(-1.1, seed.w.mul(-0.7).sub(0.9), 0.5)
    const sway = vec3(sin(medium.time.mul(1.3).add(seed.w.mul(40))), 0, sin(medium.time.mul(1.1).add(seed.x.mul(40)))).mul(0.16)
    const centre = fract(seed.xyz.add(fall.mul(medium.time).sub(cameraPosition).div(BOX)).add(0.5)).sub(0.5).mul(BOX).add(sway).toVar()
    const distance = length(centre).toVar()
    const view = cameraViewMatrix.mul(vec4(centre.add(cameraPosition), 1)).toVar()
    const size = max(seed.w.mul(0.006).add(0.007), distance.mul(0.0019))
    const air = step(0, varying(centre.y.add(cameraPosition.y))).mul(step(0, medium.lensHeight(normalize(varying(centre)))))
    const shown = smoothstep(0.3, 1, distance).mul(smoothstep(8.5, 5, distance))
    flakes.material.vertexNode = cameraProjectionMatrix.mul(view.add(vec4(positionGeometry.xy.mul(size), 0, 0)))
    flakes.material.outputNode = vec4(ambient.mul(1.05), varying(shown).mul(air).mul(smoothstep(1, 0.35, length(varying(positionGeometry.xy)))).mul(rain).mul(0.85))
    this.object.add(flakes)
  }
}
