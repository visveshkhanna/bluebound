import {
  Color,
  IcosahedronGeometry,
  InstancedMesh,
  MeshLambertNodeMaterial,
  Object3D,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
} from 'three/webgpu'
import { positionWorld, texture } from 'three/tsl'
import type { HonuHome } from '../../../life/large/honu'
import type { Site } from '../../../site/site'
import { randomAt } from '../../reef/reef'

export async function turf(site: Site, homes: HonuHome[]) {
  const map = await new TextureLoader().loadAsync(import.meta.env.BASE_URL + 'ground/coral_gravel.webp')
  map.colorSpace = SRGBColorSpace
  map.wrapS = map.wrapT = RepeatWrapping
  const material = new MeshLambertNodeMaterial()
  material.colorNode = texture(map, positionWorld.xz.mul(3.6)).rgb.mul(2.2)
  const rock = new IcosahedronGeometry(1, 1)
  const vertices = rock.getAttribute('position')
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i),
      y = vertices.getY(i),
      z = vertices.getZ(i)
    const scale = 1 + Math.sin(x * 14 + z * 12) * 0.17 + Math.cos(y * 8 - z * 6) * 0.14
    vertices.setXYZ(i, x * scale, y * scale, z * scale)
  }
  rock.computeVertexNormals()
  const transform = new Object3D()
  const tint = new Color()
  return homes.map((home) => {
    const rand = randomAt(home.x, home.z)
    const bed = new InstancedMesh(rock, material, 156)
    const cx = home.x + home.radius
    const cz = home.z + home.length * 0.56
    bed.receiveShadow = true
    for (let i = 0; i < bed.count; i++) {
      const angle = rand() * 6.283
      const d = rand() ** 1.6 * 0.48
      const dx = Math.sin(angle) * d
      const dz = Math.cos(angle) * d * 0.76 + 0.07 * Math.sin(dx * 8)
      const x = cx + dx,
        z = cz + dz
      const r = 0.013 + rand() ** 2 * 0.064
      const h = Math.min(r * 0.55, 0.008 + Math.max(0, dz) * 0.25 + Math.abs(dx) * 0.047)
      transform.position.set(x, site.terrain.heightAt(x, z) - h * 0.15, z)
      transform.rotation.y = angle
      transform.scale.set(r, h, r * (0.48 + 0.52 * rand()))
      transform.updateMatrix()
      bed.setMatrixAt(i, transform.matrix)
      bed.setColorAt(i, tint.setHex(rand() < 0.65 ? 0x92a75e : 0xc9ba98).multiplyScalar(0.75 + rand()))
    }
    return bed
  })
}
