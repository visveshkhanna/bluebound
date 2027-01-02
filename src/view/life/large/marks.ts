import { Mesh, MeshStandardNodeMaterial, type Node, type Object3D, Vector3 } from 'three/webgpu'
import { abs, floor, length, materialColor, mix, positionGeometry, smoothstep, uniform, vec2, vec3 } from 'three/tsl'
import { markings } from '../../../life/marks'

export function markSkin(root: Object3D, id: string) {
  let skin: Mesh | undefined
  root.traverse(o => {
    if (o instanceof Mesh && o.material instanceof MeshStandardNodeMaterial &&
        (!skin || o.geometry.attributes.position.count > skin.geometry.getAttribute('position').count)) skin = o
  })
  if (!skin) return
  const material = skin.material as MeshStandardNodeMaterial
  const g = skin.geometry
  if (!g.boundingBox) g.computeBoundingBox()
  const centre = g.boundingBox!.getCenter(new Vector3()), size = g.boundingBox!.getSize(new Vector3())
  const { count, slant, pale, offset } = markings(id)
  const p = positionGeometry.sub(uniform(centre)).div(uniform(size))
  const disc = id.includes('ray') || id.includes('turtle')
  const u = (disc ? p.x : p.z).sub(uniform(offset)).mul(16)
  const v = (disc ? p.z : p.y).sub(disc ? 0.09 : -0.04).mul(7).sub(u.mul(uniform(slant)))
  const index = floor(u.add(0.5)).clamp(-1, uniform(count - 2))
  const d = length(vec2(u.sub(index), v.add(abs(index).mul(0.11))))
  const mask = smoothstep(0.21, 0.44, d).oneMinus().mul(0.68)
  material.colorNode = mix((material.colorNode as Node<'vec3'> | null) ?? materialColor.rgb, vec3(uniform(pale ? 0.54 : 0.012)), mask)
}
