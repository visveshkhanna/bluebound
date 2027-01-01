import {
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  MeshLambertNodeMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  TextureLoader,
  type BufferGeometry,
} from 'three/webgpu'
import type { Ground } from '../ground'
import type { Layer, Quality } from '../stage'
import { randomAt } from '../reef/reef'

const transform = new Object3D()
const tint = new Color()
function foliage(name: string) {
  const map = new TextureLoader().load(import.meta.env.BASE_URL + 'ground/' + name + '.webp')
  map.colorSpace = SRGBColorSpace
  return new MeshLambertNodeMaterial({ map, side: DoubleSide, alphaTest: 0.36, alphaToCoverage: true })
}

function stand(group: Group, g: BufferGeometry, m: MeshLambertNodeMaterial, capacity: number, castShadow = true) {
  const mesh = new InstancedMesh(g, m, capacity)
  mesh.count = 0
  mesh.castShadow = castShadow
  mesh.receiveShadow = true
  group.add(mesh)
  return (x: number, y: number, z: number, w: number, h: number, yaw: number, lean: number, c: number) => {
    if (mesh.count >= capacity) return
    transform.position.set(x, y, z)
    transform.rotation.set(0, yaw, lean, 'YXZ')
    transform.scale.set(w, h, w)
    transform.updateMatrix()
    mesh.setMatrixAt(mesh.count, transform.matrix)
    mesh.setColorAt(mesh.count++, tint.setHex(c))
  }
}

function leaf() {
  const g = new PlaneGeometry(1, 1, 2, 9)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5,
      s = pos.getX(i)
    pos.setXYZ(i, t, 0.39 * Math.sin(t * 2.95) - 0.32 * t - 0.18 * Math.abs(s), s * 0.34)
  }
  g.computeVertexNormals()
  return g
}

export class Shore implements Layer {
  readonly object = new Group()
  private detail = new Group()
  constructor(ground: Ground) {
    this.object.add(this.detail)
    const rand = randomAt(943, 81)
    const stem = stand(
      this.object,
      new CylinderGeometry(0.72, 1, 1, 8).translate(0, 0.5, 0),
      new MeshLambertNodeMaterial(),
      1600,
    )
    const palm = stand(this.object, leaf(), foliage('frond'), 7200)
    const plane = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
    const shrub = stand(this.object, plane, foliage('shrub'), 48000)
    const grass = stand(this.detail, plane, foliage('grass'), 24000, false)
    const site = ground.site
    const plant = (x: number, y: number, z: number, r: number, tree: boolean) => {
      const h = tree ? r * 1.24 : 0
      if (tree) stem(x, y - 0.4, z, r * 0.096, h + 0.5, 0, 0, 0x695746)
      for (let k = 0; k < (tree ? 9 : 4); k++) {
        const a = rand() * 6.28,
          d = tree ? r * rand() * 0.61 : 0
        shrub(
          x + d * Math.sin(a),
          y + h - r * 0.18,
          z + d * Math.cos(a),
          r * (0.93 + rand()),
          r * (0.86 + rand() * 0.59),
          a,
          rand() * 0.6 - 0.3,
          rand() < 0.6 ? 0x769337 : 0x4b762f,
        )
      }
    }
    for (let i = 0; i < 46000; i++) {
      const x = rand() * 930 - 565,
        z = rand() * 760 - 498
      const y = site.heightAt(x, z)
      if (y < 4.25 || y > 138) continue
      const slope = Math.hypot(site.heightAt(x + 1, z) - y, site.heightAt(x, z + 1) - y)
      if (slope > 1.55) continue
      const low = y < 20
      if (low && y < 10 && slope < 0.93 && rand() < 0.14 && x < 50 && z < 0) {
        const h = 6 + rand() * 7,
          yaw = rand() * 6.28,
          lean = rand() * 0.34 - 0.17
        stem(x, y - 0.6, z, 0.17 + rand() * 0.09, h + 0.6, yaw, lean, 0x84694f)
        const bend = -(h + 0.6) * Math.sin(lean)
        for (let k = 0; k < 24; k++) {
          const size = 2.8 + rand() * 2.7
          palm(
            x + Math.cos(yaw) * bend,
            y - 0.6 + (h + 0.6) * Math.cos(lean),
            z - Math.sin(yaw) * bend,
            size,
            size,
            k * 2.4 + rand() * 0.33,
            k / 13 - 0.68,
            k < 3 ? 0xb3924d : rand() < 0.54 ? 0x8eae39 : 0x527824,
          )
        }
      }
      if (low || rand() < 0.19)
        plant(x, y, z, low ? 1 + rand() * 2 : 1.6 + rand() * 3, low && slope < 0.64 && rand() < 0.35)
    }
    for (let i = 0; i < 56000; i++) {
      const x = rand() * 720 - 526,
        z = rand() * 540 - 448,
        y = site.heightAt(x, z)
      if (y < 4.1 || y > 14) continue
      const r = 0.38 + rand() * 0.9
      plant(x, y, z, r, false)
      for (let k = 0; k < 6; k++) {
        const a = k * 2.4,
          X = x + Math.cos(a) * 1.4,
          Z = z + Math.sin(a) * 1.4,
          Y = site.heightAt(X, Z)
        if (Y > 4) grass(X, Y - 0.12, Z, r, r * 0.72, a, 0, rand() < 0.5 ? 0xbdad56 : 0x99ab43)
      }
    }
  }
  setQuality(q: Quality) {
    this.detail.visible = q !== 'low'
  }
}
