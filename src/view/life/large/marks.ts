import { Mesh, MeshStandardNodeMaterial, type Node, type Object3D, Vector2, Vector3 } from 'three/webgpu'
import { float, length, materialColor, mix, positionGeometry, sin, smoothstep, uniform, vec2 } from 'three/tsl'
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
  const { list, pale } = markings(id)
  const turtle = id.includes('turtle')
  const disc = id.includes('ray') || turtle
  const middle = disc ? [centre.x, centre.z + size.z * (turtle ? -0.15 : 0.09)] as const : [centre.z, centre.y - size.y * 0.04] as const
  const p = (disc ? positionGeometry.xz : positionGeometry.zy).sub(uniform(new Vector2(...middle))).div(uniform(disc ? size.x : size.z)).toVar()
  const edge = sin(p.x.mul(171).add(p.y.mul(97))).add(sin(p.y.mul(233).sub(p.x.mul(61)))).mul(0.16)
  let mask: Node<'float'> = float(0)
  // As many for every animal, so that one kind shares one shader.
  for (let i = 0; i < 4; i++) {
    const m = list[i] ?? { at: 9, up: 9, long: 0.01, wide: 0.01, turn: 0 }
    const turn = uniform(new Vector2(Math.cos(m.turn), Math.sin(m.turn)))
    const q = p.sub(uniform(new Vector2(m.at, m.up)))
    const d = length(vec2(q.dot(turn), q.y.mul(turn.x).sub(q.x.mul(turn.y))).div(uniform(new Vector2(m.long, m.wide))))
    mask = mask.max(smoothstep(0.55, 1.1, d.add(edge)).oneMinus())
  }
  const own = (material.colorNode as Node<'vec3'> | null) ?? materialColor.rgb
  material.colorNode = mix(own, own.mul(uniform(pale ? 0.5 : 0.2)).add(uniform(pale ? 0.42 : 0)), mask.mul(0.8))
}
