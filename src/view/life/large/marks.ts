import { Mesh, MeshStandardNodeMaterial, type Node, type Object3D, Vector3 } from 'three/webgpu'
import { abs, floor, length, materialColor, mix, positionGeometry, smoothstep, uniform, vec2, vec3 } from 'three/tsl'
import { markings } from '../../../life/marks'

export function markSkin(root: Object3D, id: string) {
  let skin: Mesh | undefined
  let span = 0
  const extent = new Vector3()
  root.traverse(o => {
    if (!(o instanceof Mesh && o.material instanceof MeshStandardNodeMaterial)) return
    // A detailed head can have more vertices than the whole shell.
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
    const length = o.geometry.boundingBox!.getSize(extent).lengthSq()
    if (length > span) { skin = o; span = length }
  })
  if (!skin) return
  const material = skin.material as MeshStandardNodeMaterial
  const g = skin.geometry
  const centre = g.boundingBox!.getCenter(new Vector3()), size = g.boundingBox!.getSize(new Vector3())
  const { count, slant, pale, offset } = markings(id)
  const p = positionGeometry.sub(uniform(centre)).div(uniform(size))
  const turtle = id.includes('turtle')
  const disc = id.includes('ray') || turtle
  const u = (disc ? p.x : p.z).sub(uniform(offset)).mul(16)
  const v = (disc ? p.z : p.y).sub(turtle ? -0.15 : disc ? 0.09 : -0.04).mul(turtle ? 11 : 7).sub(u.mul(uniform(slant)))
  const index = floor(u.add(0.5)).clamp(-1, uniform(count - 2))
  // Boats leave manatees with rows of cuts.
  const cuts = id.startsWith('manatee')
  const d = cuts ? length(vec2(u.sub(index).mul(2.6), v.add(abs(index).mul(0.11)).mul(0.42))) : length(vec2(u.sub(index), v.add(abs(index).mul(0.11))))
  const mask = smoothstep(0.24, 0.44, d).oneMinus().mul(turtle ? 0.88 : cuts ? 0.5 : 0.68)
  material.colorNode = mix((material.colorNode as Node<'vec3'> | null) ?? materialColor.rgb, vec3(uniform(pale || cuts ? 0.54 : 0.012)), mask)
}
