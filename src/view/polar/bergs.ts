import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, Frustum, Group, InstancedMesh, InterleavedBuffer,
  Matrix4, MeshPhysicalNodeMaterial, Object3D, Sphere, Vector3, type Node, type Texture,
} from 'three/webgpu'
import {
  abs, attribute, cameraPosition, clamp, dot, float, Fn, max, mix, normalize, normalWorldGeometry, positionGeometry, positionWorld, pow, smoothstep,
  texture, transformNormalToView, varying, vec2, vec3,
} from 'three/tsl'
import type { Ice } from '../../sim/ice'
import type { IcePiece, IceShapes, PolarPlan } from '../../site/polar'
import type { Frame, Layer, Quality } from '../stage'
import type { Daylight } from '../water/sun'
import { crust, ICE } from './snow'

/** The pieces as the graphics card takes them, shape by shape and from fine to plain. */
export function pieces({ shapes, bytes, start }: IceShapes): BufferGeometry[][] {
  return shapes.map((s) =>
    s.levels.map(({ points, count, faces, index, wide }) => {
      const raw = new InterleavedBuffer(new Int16Array(bytes, start + points, count * 6), 6)
      const small = new InterleavedBuffer(new Uint8Array(bytes, start + points, count * 12), 12)
      const turned = new InterleavedBuffer(new Int8Array(bytes, start + points, count * 12), 12)
      // Unpacked, as not every browser takes three numbers of this size.
      const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), worn = new Float32Array(count * 2)
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) {
          position[i * 3 + k] = raw.array[i * 6 + k]! / 16384
          normal[i * 3 + k] = turned.array[i * 12 + 8 + k]! / 127
        }
        worn[i * 2] = small.array[i * 12 + 6]! / 255
        worn[i * 2 + 1] = small.array[i * 12 + 7]! / 255
      }
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(position, 3))
      g.setAttribute('normal', new BufferAttribute(normal, 3))
      g.setAttribute('worn', new BufferAttribute(worn, 2))
      g.setIndex(new BufferAttribute(wide ? new Uint32Array(bytes, start + faces, index) : new Uint16Array(bytes, start + faces, index), 1))
      g.boundingSphere = new Sphere(new Vector3(0, -0.3, 0), 1.9)
      return g
    }),
  )
}

/**
 * Ice as it looks: white where it is full of air, blue where it is old and clear, and lit from inside where it is thin.
 * Below the water it has melted into cups, and its old skin is gone.
 */
export function iceMaterial(noise: Texture, light: Daylight, level: Node<'float'>, plain = false): MeshPhysicalNodeMaterial {
  const m = new MeshPhysicalNodeMaterial()
  const worn = varying(attribute<'vec2'>('worn', 'vec2')) as unknown as Node<'vec2'>
  const p = positionWorld
  const n = normalWorldGeometry
  const look = (uv: Node<'vec2'>) => texture(noise, uv) as unknown as Node<'vec4'>
  const sides = pow(abs(n), vec3(4)).toVar()
  const share = sides.div(sides.x.add(sides.y).add(sides.z)).toVar()
  const wrap = (size: number, tall = 1) =>
    look(p.zy.div(vec2(size, size * tall))).mul(share.x).add(look(p.xz.div(size)).mul(share.y)).add(look(p.xy.div(vec2(size, size * tall))).mul(share.z)) as Node<'vec4'>
  const up = p.y.sub(level)
  const wet = smoothstep(0.25, -0.1, up)
  const broad = wrap(17, 1.6).toVar()
  const cups = (plain ? broad : wrap(1.7)).toVar()
  const fine = (plain ? broad : wrap(0.43)).toVar()
  // Further off the small cups run together and only the large ones show.
  const dish = mix(cups.b, broad.a, smoothstep(5, 16, positionWorld.sub(cameraPosition).length())).toVar()
  const seamed = positionGeometry
  const skin = plain ? undefined : crust(noise, p.xz as never, p.sub(cameraPosition).length() as never)
  m.colorNode = Fn(() => {
    const under = smoothstep(0.15, -0.25, up.add(broad.b.sub(0.5).mul(0.3))).toVar()
    // Snow stays on whatever faces up.
    const snow = smoothstep(0.5, 0.78, n.y.add(broad.a.sub(0.5).mul(0.5)).add(cups.b.sub(0.5).mul(0.2))).mul(smoothstep(0.3, 1.1, up.add(cups.a.mul(0.5)))).toVar()
    const hidden = worn.x.oneMinus()
    // Water that froze in old cracks is clear, and runs through the piece in flat bands.
    const at = dot(seamed, vec3(0.62, 0.48, -0.62)).add(broad.b.sub(0.5).mul(0.16))
    const vein = smoothstep(0.014, 0.002, abs(at.sub(0.16))).add(smoothstep(0.008, 0.001, abs(at.add(0.27)))).clamp(0, 1)
    const blue = clamp(hidden.mul(0.95).add(smoothstep(0.42, 0.72, broad.a).mul(0.42)).add(vein.mul(0.32).mul(snow.mul(0.95).oneMinus())).add(under.mul(0.26)).sub(worn.y.mul(0.16)), 0, 1).toVar()
    const ice = mix(mix(vec3(...ICE.pale), vec3(...ICE.blue), smoothstep(0, 0.7, blue)), vec3(...ICE.deep), smoothstep(0.7, 1, blue)).toVar()
    ice.mulAssign(fine.b.mul(0.24).add(0.9))
    // Under water it is dished like hammered glass, with runs where air streamed up along it.
    const runs = look(vec2(p.x.add(p.z).div(1.9), p.y.div(13))).a
    ice.mulAssign(mix(float(1), smoothstep(0.3, 0.68, dish.mul(0.55).add(broad.a.mul(0.25)).add(runs.mul(0.2))).mul(0.85).add(0.42), under))
    const white = skin ? vec3(0.9, 0.935, 0.965).mul(skin.shade).add(skin.spark.mul(0.6)) : vec3(0.9, 0.935, 0.965)
    return mix(ice, white, max(snow, smoothstep(0.45, 0.2, blue).mul(0.5).mul(under.oneMinus())))
  })()
  const bent = Fn(() => {
    const under = smoothstep(0.1, -0.3, up)
    const ripple = cups.rg.sub(0.5).mul(mix(float(0.55), float(1.25), under)).add(fine.rg.sub(0.5).mul(mix(float(0.5), float(0.3), under))).add(broad.rg.sub(0.5).mul(0.35))
    const top = skin!.bump.mul(smoothstep(0.6, 0.9, n.y)).mul(under.oneMinus())
    const flat = vec3(ripple.x.add(top.x), ripple.y.mul(0.5), ripple.y.add(top.y))
    return transformNormalToView(normalize(n.add(flat.sub(n.mul(dot(flat, n))))))
  })
  if (!plain) m.normalNode = bent() as never
  m.roughnessNode = mix(mix(float(0.62), float(0.34), worn.x.oneMinus()), float(0.2), wet.mul(smoothstep(-0.05, 0.05, up)))
  m.specularIntensityNode = mix(float(0.6), float(0.12), smoothstep(0.05, -0.05, up))
  m.aoNode = worn.x.mul(0.55).add(0.45)
  // Light that has gone in elsewhere comes out of every face, most where the ice is thin or the sun stands behind it.
  const view = normalize(p.sub(cameraPosition))
  const behind = pow(max(dot(view, light.direction), 0), 3).mul(0.8).add(0.2)
  const inner = mix(vec3(0.05, 0.3, 0.44), vec3(0.36, 0.74, 0.84), worn.y)
  const day = light.direct.mul(0.1).add(light.ambient.mul(0.2))
  const hollow = mix(float(1), smoothstep(0.3, 0.66, dish.mul(0.6).add(broad.a.mul(0.4))).mul(0.9).add(0.35).mul(n.y.mul(0.5).add(0.8)), smoothstep(0.1, -0.5, up))
  m.emissiveNode = inner.mul(hollow).mul(day).mul(worn.y.mul(behind).mul(1.5).add(worn.x.oneMinus().mul(0.55)).add(0.1)).mul(smoothstep(-26, 0, up).mul(0.7).add(0.3)) as never
  return m
}

/** Radii away at which the next plainer copy takes over. */
const FAR = [5, 22] as const

/** Icebergs, growlers and floes. */
export class Bergs implements Layer {
  readonly object = new Group()
  private readonly meshes: InstancedMesh[][]
  private readonly list: IcePiece[]
  private readonly at = new Object3D()
  private readonly ball = new Sphere()
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly lies = { y: 0, x: 0, z: 0 }
  private reach = 1

  constructor(plan: PolarPlan, shapes: IceShapes, private readonly ice: Ice, noise: Texture, light: Daylight, level: Node<'float'>, fallback: boolean) {
    this.list = [...plan.bergs, ...plan.floes]
    const fine = iceMaterial(noise, light, level)
    const plain = iceMaterial(noise, light, level, true)
    this.meshes = pieces(shapes).map((levels, k) =>
      levels.map((g, level) => {
        const room = Math.max(1, this.list.filter((p) => p.shape === k).length)
        const mesh = new InstancedMesh(g, level === 2 || (fallback && level) ? plain : fine, room)
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        mesh.frustumCulled = false
        mesh.castShadow = level < 2
        mesh.receiveShadow = true
        this.object.add(mesh)
        return mesh
      }),
    )
  }

  setQuality(_: Quality, distance: Quality): void {
    this.reach = { low: 0.5, medium: 0.8, high: 1.2 }[distance]
  }

  update({ camera, time }: Frame): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth)
    for (const levels of this.meshes) for (const mesh of levels) mesh.count = 0
    const { at } = this
    const eye = camera.position
    for (const p of this.list) {
      const near = Math.hypot(p.x - eye.x, eye.y, p.z - eye.z) / p.size
      this.ball.center.set(p.x, this.ice.sea.level - p.size * 0.3, p.z)
      this.ball.radius = p.size * 2
      // Its shadow may still fall where the eye looks.
      if (near > 6 && !this.frustum.intersectsSphere(this.ball)) continue
      const level = near < FAR[0] * this.reach ? 0 : near < FAR[1] * this.reach ? 1 : 2
      const mesh = this.meshes[p.shape]![level]!
      const lies = this.ice.sway(p, time, this.lies)
      at.position.set(p.x, lies.y, p.z)
      at.rotation.set(-lies.z, p.turn, lies.x, 'XZY')
      at.scale.setScalar(p.size)
      at.updateMatrix()
      mesh.setMatrixAt(mesh.count++, at.matrix)
    }
    for (const levels of this.meshes) for (const mesh of levels) {
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = mesh.count > 0
    }
  }
}
