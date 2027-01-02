import { CustomBlending, CircleGeometry, Group, Mesh, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, type Node } from 'three/webgpu'
import { cameraPosition, dot, exp, float, Fn, max, normalize, positionWorld, pow, reflect, smoothstep, vec3, vec4 } from 'three/tsl'
import { bare, type Pool } from '../../sim/pools'
import type { Ground } from '../ground'
import type { Medium } from '../medium'
import type { Layer } from '../stage'
import type { Ripples } from './ripples'

/** The still water in hollows of the rock, seen once the sea has gone out. */
export class PoolWater implements Layer {
  readonly object = new Group()

  constructor(private readonly pools: readonly Pool[], ground: Ground, private readonly medium: Medium, ripples: Ripples) {
    const material = new MeshBasicNodeMaterial({
      transparent: true, fog: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    })
    const { light } = medium.sky
    material.outputNode = Fn(() => {
      const at = positionWorld.xz
      const depth = positionWorld.y.sub(ground.height(at)).toVar()
      const slope = ripples.slope(at, float(0.2).toVar()).toVar()
      const up = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar()
      const view = normalize(cameraPosition.sub(positionWorld)).toVar()
      const fresnel = pow(float(1).sub(max(dot(view, up), 0)), 5).mul(0.97).add(0.025).toVar()
      const mirrored = reflect(view.negate(), up).toVar()
      const mirror = medium.sky.radiance(normalize(vec3(mirrored.x, max(mirrored.y, 0.03), mirrored.z)), float(1.5).toVar())
      const shine = pow(max(dot(mirrored, light.direction), 0), 700).mul(1.6)
      const long = depth.div(max(view.y, 0.35)).toVar()
      const murk = float(1).sub(exp(long.mul(-0.55))).toVar()
      const body = vec3(0.035, 0.1, 0.085).mul(light.water)
      const cover = smoothstep(0, 0.02, depth).toVar()
      const colour = body.mul(murk).mul(fresnel.oneMinus()).add(mirror.mul(fresnel)).add(light.direct.mul(shine))
      return vec4(colour.mul(cover), max(fresnel, murk).mul(cover))
    })() as unknown as Node<'vec4'>
    // It hides the sea, which may stand lower behind the same rock.
    material.depthWrite = true
    for (const { x, z, radius, level } of pools) {
      const mesh = new Mesh(new CircleGeometry(radius * 1.25, 28).rotateX(-Math.PI / 2), material)
      mesh.position.set(x, level, z)
      mesh.renderOrder = 1.9
      this.object.add(mesh)
    }
  }

  update(): void {
    const level = this.medium.swell.level.value
    this.pools.forEach((p, i) => (this.object.children[i]!.visible = bare(p, level)))
  }
}
