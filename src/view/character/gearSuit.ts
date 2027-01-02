import type { Node } from 'three/webgpu'
import { abs, float, max, mix, smoothstep, step, vec3 } from 'three/tsl'

/** Cut the suit on the unposed body, before elbows and knees bend. */
export function neoprene(p: Node<'vec3'>, kind: Node<'float'>, height: Node<'float'>, boot: Node<'float'>) {
  const woman = step(height, 1.75)
  const x = abs(p.x).toVar()
  const neck = height.sub(0.266).add(woman.mul(0.024))
  const arm = x.add(float(1.4).sub(p.y).mul(0.27))
  const full = step(1.5, kind)
  const sleeve = mix(float(0.412), float(0.65), full).sub(woman.mul(0.055))
  const hem = mix(float(0.658), float(0.119), full)
  const leg = smoothstep(hem, hem.add(0.003), p.y)
  const cuff = smoothstep(sleeve, sleeve.sub(0.004), arm)
  const edge = max(cuff, smoothstep(0.295, 0.2, x))
  const suit = step(0.5, kind).mul(step(kind, 2.5)).mul(smoothstep(neck, neck.sub(0.004), p.y)).mul(leg).mul(edge).toVar()
  const cover = max(suit, step(0.9, boot).mul(smoothstep(0.126, 0.121, p.y))).toVar()
  const panel = x.sub(p.y.sub(1.12).mul(0.14)).add(woman.mul(0.015)).toVar()
  const seam = smoothstep(0.005, 0.001, abs(panel.sub(0.128)))
  const shoulders = smoothstep(1.31, 1.4, p.y.add(woman.mul(0.055))).mul(smoothstep(0.085, 0.16, x))
  const grey = mix(vec3(0.009, 0.016, 0.025), vec3(0.035, 0.055, 0.076), smoothstep(0.13, 0.14, panel))
  const zip = smoothstep(0.006, 0.003, x).mul(step(1.045, p.y)).mul(step(0.035, p.z))
  const tint = mix(grey, vec3(0.01, 0.28, 0.33), max(seam, shoulders))
  return { cover, colour: mix(tint, vec3(0.095, 0.13, 0.15), zip) }
}
