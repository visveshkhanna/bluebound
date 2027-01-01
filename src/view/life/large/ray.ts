import {
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
} from 'three/webgpu'
import {
  dot,
  floor,
  fract,
  length,
  mix,
  normalGeometry,
  positionGeometry,
  sin,
  smoothstep,
  texture,
  vec2,
  vec3,
} from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { glide, type RayRange } from '../../../life/large/ray'
import type { Layer } from '../../stage'

function wings(geometry: BufferGeometry) {
  const p = geometry.getAttribute('position')
  const triangles = []
  const index = geometry.index!
  // The specimen's whip doubles back across the disc.
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    if (face.every((j) => p.getX(j) < 0.25 && !(p.getX(j) > -0.04 && p.getY(j) > 0 && p.getZ(j) < 0.2)))
      triangles.push(...face)
  }
  geometry.setIndex(triangles)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i) + 0.123,
      z = p.getZ(i) + 0.023 - 0.044 * x
    const d = Math.abs(z) - 0.105
    if (d < 0) p.setXYZ(i, x, y, z)
    else {
      const a = Math.atan2(d, 0.173 - y)
      p.setXYZ(i, x, 0.173 - Math.hypot(d, 0.173 - y), Math.sign(z) * (0.105 + 0.173 * a))
    }
  }
  geometry.computeVertexNormals()
  const positions = [],
    normals = []
  for (let k = 0; k < 4; k++) {
    const shape = geometry.clone()
    const q = shape.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i),
        span = Math.max(0, Math.abs(z) - 0.07)
      const a = span * 2.1 * Math.sin((k * Math.PI) / 2 - span * 3 - p.getX(i) * 2)
      q.setY(i, p.getY(i) + span * Math.sin(a))
      q.setZ(i, z + Math.sign(z) * span * (Math.cos(a) - 1))
    }
    shape.computeVertexNormals()
    positions.push(q)
    normals.push(shape.getAttribute('normal'))
  }
  geometry.morphAttributes = { position: positions, normal: normals }
}

export async function ray(range: RayRange, seed: number): Promise<Layer> {
  const object = new Group()
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'life/ray_eagle.glb')
  const scan = scene.children[0] as Mesh<BufferGeometry, MeshStandardMaterial>
  wings(scan.geometry)
  const material = new MeshStandardNodeMaterial()
  const uv = positionGeometry.xz.mul(35)
  const cell = floor(uv)
  const jitter = fract(sin(vec2(dot(cell, vec2(27, 19)), dot(cell, vec2(13, 61)))).mul(4137))
  const spot = smoothstep(0.18, 0.09, length(fract(uv).sub(0.16).sub(jitter.mul(0.68))).add(jitter.x.mul(0.05)))
  const mask = smoothstep(-0.4, -0.27, positionGeometry.x).mul(smoothstep(0.12, 0, positionGeometry.x))
  const albedo = texture(scan.material.map!).rgb
  const base = mix(
    albedo,
    vec3(0.046, 0.053, 0.061),
    smoothstep(-0.31, -0.42, positionGeometry.x)
      .mul(smoothstep(-0.012, 0.018, positionGeometry.y))
      .mul(0.72),
  )
  material.colorNode = mix(
    base,
    mix(base.mul(vec3(0.38, 0.52, 0.6)), vec3(0.49), spot.mul(mask)),
    smoothstep(-0.25, 0.5, normalGeometry.y),
  )
  const disc = new Mesh(scan.geometry, material)
  const tail = new Mesh(new CylinderGeometry(0.0008, 0.009, 0.93, 8, 20), new MeshStandardMaterial({ color: 0x292929 }))
  const points = tail.geometry.getAttribute('position')
  for (let i = 0; i < points.count; i++) {
    const t = (points.getY(i) + 0.465) / 0.93
    points.setZ(i, points.getZ(i) + 0.062 * t * t)
    points.setX(i, points.getX(i) - 0.045 * t * t)
  }
  tail.geometry.computeVertexNormals()
  tail.rotation.z = -Math.PI / 2
  tail.position.set(0.68, 0.023, -0.026)
  disc.castShadow = disc.receiveShadow = tail.castShadow = true
  object.add(disc, tail)
  object.scale.setScalar(2.15)
  return {
    object,
    update({ time, camera }) {
      const p = glide(range, time, seed)
      object.position.set(p.x, p.y, p.z)
      object.visible = camera.position.distanceTo(object.position) < 90
      object.rotation.set(0.09, p.yaw, 0.02 * Math.sin(p.beat), 'YXZ')
      // Periodic interpolation keeps the wings moving through mid-stroke.
      for (let i = 0; i < 4; i++) {
        const phase = p.beat - (i * Math.PI) / 2
        disc.morphTargetInfluences![i] = (1 + 2 * Math.cos(phase) + Math.cos(2 * phase)) / 4
      }
    },
  }
}
