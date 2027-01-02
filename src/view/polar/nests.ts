import { IcosahedronGeometry, InstancedMesh, MeshStandardNodeMaterial, Object3D, type Texture } from 'three/webgpu'
import { float, instanceIndex, mix, positionGeometry, smoothstep, texture, vec2, vec3 } from 'three/tsl'
import { nestSpots } from '../../life/minds/penguin'
import type { PolarPlan } from '../../site/polar'
import type { Ground } from '../ground'
import type { Frame, Layer } from '../stage'

const STONES = 46

/** A ring of pebbles for every pair, each of them carried here in a bill. */
export class Nests implements Layer {
  readonly object: InstancedMesh

  constructor(plan: PolarPlan, ground: Ground, noise: Texture) {
    const spots = nestSpots(plan.colony, (x, z) => ground.heightAt(x, z))
    const shape = new IcosahedronGeometry(1, 1)
    const material = new MeshStandardNodeMaterial({ roughness: 0.9 })
    const own = texture(noise, vec2(float(instanceIndex).mul(0.137), float(instanceIndex).mul(0.071)))
    const stain = smoothstep(0.45, 0.7, texture(noise, positionGeometry.xz.mul(0.3).add(own.rg)).a)
    material.colorNode = mix(mix(vec3(0.2, 0.19, 0.19), vec3(0.5, 0.47, 0.44), own.b), vec3(0.62, 0.52, 0.46), stain.mul(0.55))
    const mesh = new InstancedMesh(shape, material, Math.max(1, spots.length * STONES))
    const at = new Object3D()
    let n = 0, seed = 3
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    for (const s of spots) {
      for (let i = 0; i < STONES; i++) {
        const turn = random() * 6.28
        const r = 0.22 + 0.17 * Math.sqrt(random())
        const x = s.x + r * Math.sin(turn), z = s.z + r * Math.cos(turn)
        const size = 0.017 + 0.016 * random()
        // Heaped highest along the middle of the ring.
        at.position.set(x, ground.heightAt(x, z) + Math.max(0, 0.05 - Math.abs(r - 0.31) * 0.6) * random() + size * 0.3, z)
        at.rotation.set(random() * 3, random() * 6, random() * 3)
        at.scale.set(size * (0.8 + 0.5 * random()), size * 0.7, size)
        at.updateMatrix()
        mesh.setMatrixAt(n++, at.matrix)
      }
    }
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    this.object = mesh
  }

  update({ camera }: Frame): void {
    const { center, radius } = this.object.boundingSphere!
    this.object.visible = camera.position.distanceTo(center) < radius + 70
  }
}
