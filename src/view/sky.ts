import { BackSide, Mesh, MeshBasicNodeMaterial, SphereGeometry } from 'three/webgpu'
import { cameraPosition, dot, float, normalize, positionLocal, smoothstep, step, vec3, vec4 } from 'three/tsl'
import type { Medium } from './medium'

const FAR = 7000

/** A dome that follows the eye. Milestone 2 replaces the look; the medium still sits in front. */
export function createSky(medium: Medium): Mesh {
  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false })
  const direction = normalize(positionLocal)
  const disc = smoothstep(0.99985, 0.99995, dot(direction, medium.sun))
  const colour = medium.sky(direction).add(vec3(14, 12.5, 10).mul(disc))
  const position = cameraPosition.add(direction.mul(FAR))
  material.outputNode = vec4(medium.seen(colour, position, float(0), float(-50), step(direction.y, 0)), 1)
  const mesh = new Mesh(new SphereGeometry(FAR, 48, 32), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  mesh.onBeforeRender = (_r, _s, camera) => {
    mesh.position.setFromMatrixPosition(camera.matrixWorld)
    mesh.updateMatrixWorld()
  }
  return mesh
}
