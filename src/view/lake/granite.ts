import { IcosahedronGeometry, MeshLambertNodeMaterial, RepeatWrapping, SRGBColorSpace, TextureLoader, type BufferGeometry, type Node } from 'three/webgpu'
import { float, mix, normalize, normalWorld, positionWorld, smoothstep, texture, transformNormalToView, vec3 } from 'three/tsl'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { within } from '../../site/stones'

const load = (name: string, colour: boolean) => {
  const map = new TextureLoader().load(`${import.meta.env.BASE_URL}ground/${name}.webp`)
  map.wrapS = map.wrapT = RepeatWrapping
  map.anisotropy = 4
  if (colour) map.colorSpace = SRGBColorSpace
  return map
}
let maps: { colour: ReturnType<typeof load>; relief: ReturnType<typeof load> } | undefined

/** A boulder of one of the shapes, about a metre from its middle to its face. */
export function boulder(detail: number, shape: number): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, detail)
  const p = geometry.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const r = 1 / within(shape, x, y, z)
    p.setXYZ(i, x * r, y * r, z * r)
  }
  geometry.deleteAttribute('uv')
  geometry.deleteAttribute('normal')
  const smooth = mergeVertices(geometry, 1e-3)
  smooth.computeVertexNormals()
  return smooth
}

/** Colour of weathered granite by height above the lake: bleached at the waterline, grey and lichened higher, furred with algae below. */
export function weathered(stone: Node<'vec3'>, up: Node<'float'>, broad: Node<'float'>): Node<'vec3'> {
  const y = positionWorld.y.add(broad.sub(0.5).mul(0.5)).toVar()
  const bleached = smoothstep(-0.1, 0.15, y).mul(smoothstep(1.9, 0.7, y))
  const old = smoothstep(0.9, 2.4, y)
  const dry = stone.mul(mix(vec3(1.12, 1.08, 1.02), vec3(1.42, 1.4, 1.34), bleached)).mul(mix(vec3(1), vec3(0.84, 0.82, 0.8), old.mul(broad)))
  // A thin brown felt that is thickest on top, where the light falls, and thins out with depth.
  const felt = smoothstep(-0.15, -1.1, y).mul(smoothstep(-0.55, 0.75, up)).mul(smoothstep(-26, -8, y).mul(0.5).add(0.5)).mul(broad.mul(0.5).add(0.55)).clamp(0, 0.86)
  const wet = mix(stone.mul(vec3(1.1, 1.1, 1.06)), stone.mul(vec3(0.72, 0.66, 0.44)).add(vec3(0.02, 0.018, 0.004)), felt)
  return mix(wet, dry, smoothstep(-0.12, 0.12, y))
}

/** Granite wrapped round any shape. `light` leaves out the relief, for what is small or far off. `cold` is the dark rock of a polar shore, with snow where it lies. */
export function granite(light = false, cold = false): MeshLambertNodeMaterial {
  const { colour, relief } = (maps ??= { colour: load('granite', true), relief: load('granite_n', false) })
  const material = new MeshLambertNodeMaterial()
  const at = positionWorld.mul(1.15)
  const weight = normalWorld.abs().pow(vec3(3)).toVar()
  const share = weight.div(weight.x.add(weight.y).add(weight.z)).toVar()
  const project = (t: typeof colour, scale: number) =>
    texture(t, at.yz.mul(scale)).rgb.mul(share.x).add(texture(t, at.xz.mul(scale)).rgb.mul(share.y)).add(texture(t, at.xy.mul(scale)).rgb.mul(share.z))
  // The scan is coarser grained than the rock here.
  const own = project(colour, 1)
  const stone = cold ? vec3(own.g).mul(vec3(0.5, 0.52, 0.56)) : mix(own, vec3(0.325, 0.28, 0.23), 0.34)
  const broad = texture(colour, at.xz.add(at.y.mul(0.7)).mul(0.075)).g.mul(3.2).sub(0.35).clamp(0, 1).toVar()
  // Less light gets in where a boulder turns under.
  const under = smoothstep(-0.9, 0.3, normalWorld.y).mul(0.5).add(0.5)
  const shown = weathered(stone, normalWorld.y, broad).mul(under).mul(broad.mul(0.3).add(0.84))
  const snow = smoothstep(0.62, 0.82, normalWorld.y.add(broad.sub(0.5).mul(0.3))).mul(smoothstep(1, 1.9, positionWorld.y))
  material.colorNode = cold ? mix(shown, vec3(0.86, 0.9, 0.95), snow) : shown
  if (!light) {
    const bump = project(relief, 1).sub(0.5).toVar()
    material.normalNode = transformNormalToView(normalize(normalWorld.add(vec3(bump.x, bump.y.mul(0.6), bump.y).mul(float(1.1)))))
  }
  return material
}
