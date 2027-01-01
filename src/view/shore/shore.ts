import {
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  MeshLambertNodeMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  Vector3,
  SRGBColorSpace,
  TextureLoader,
  type BufferGeometry,
  type Node,
} from 'three/webgpu'
import { diffuseColor, positionLocal, positionGeometry, uniform, sin, vec3, uv } from 'three/tsl'
import type { Area, Plants } from '../../site/site'
import type { Ground } from '../ground'
import type { Frame, Layer, Quality } from '../stage'
import { seaGrape } from './seaGrape'
import { randomAt } from '../reef/reef'

const transform = new Object3D()
const clock = () => uniform(0)
const tint = new Color()
/** Most trees in a wood. Each takes its share of the stems and leaves, so none is left without a trunk. */
const TREES = 2000
const STEMS = 4
const LEAVES = 9
const LYING = -1.45

function foliage(name: string, wind: ReturnType<typeof clock>, light: Node<'vec3'>) {
  const map = name === 'sea-grape'
    ? seaGrape(randomAt(87, 346))
    : new TextureLoader().load(import.meta.env.BASE_URL + 'ground/' + name + '.webp')
  map.colorSpace = SRGBColorSpace
  const frond = name === 'frond'
  const m = new MeshLambertNodeMaterial({
    map,
    side: DoubleSide,
    alphaTest: frond ? 0.36 : 0.4,
    alphaToCoverage: true,
  })
  const phase = wind.mul(1.62).add(positionLocal.x.mul(0.54)).add(positionLocal.z.mul(0.36))
  const tip = frond ? positionGeometry.x : uv().y
  const sway = sin(phase)
    .add(sin(phase.mul(2.34)).mul(0.32))
    .mul(tip.mul(tip))
    .mul(frond ? 0.145 : 0.055)
  m.positionNode = positionLocal.add(vec3(sway, sway.mul(0.31), sway.mul(0.46)))
  m.emissiveNode = diffuseColor.rgb.mul(light).mul(vec3(0.24, 0.28, 0.13)).mul(tip.mul(0.6).add(0.48))
  return m
}

function stand(group: Group, g: BufferGeometry, m: MeshLambertNodeMaterial, capacity: number, castShadow = true) {
  const mesh = new InstancedMesh(g, m, capacity)
  mesh.count = 0
  mesh.castShadow = castShadow
  mesh.receiveShadow = true
  group.add(mesh)
  return (x: number, y: number, z: number, w: number, h: number, yaw: number, lean: number, c: number, pitch = 0) => {
    if (mesh.count >= capacity) return
    transform.position.set(x, y, z)
    transform.rotation.set(pitch, yaw, lean, 'YXZ')
    transform.scale.set(w, h, w)
    transform.updateMatrix()
    mesh.setMatrixAt(mesh.count, transform.matrix)
    mesh.setColorAt(mesh.count++, tint.setHex(c))
  }
}

function crown(fallback: boolean) {
  const g = new PlaneGeometry(1, 1, fallback ? 2 : 4, fallback ? 1 : 3)
  const p = g.getAttribute('position')
  const normal = g.getAttribute('normal')
  const n = new Vector3()
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i)
    p.setXYZ(i, x, y + 0.5, 0.26 - 0.62 * x * x - 0.48 * y * y)
    n.set(x * 1.4, y + 0.93, 0.48).normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  }
  return g
}

function trunk() {
  const g = new CylinderGeometry(0.67, 1, 1, 9, 6)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5
    p.setXYZ(i, p.getX(i) + Math.sin(t * Math.PI) * 2.3, t, p.getZ(i))
  }
  g.computeVertexNormals()
  return g
}

function leaf() {
  const g = new PlaneGeometry(1, 1, 2, 9)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5,
      s = pos.getX(i)
    pos.setXYZ(i, t, 0.5 * t - 1.13 * t * t + 0.16 * Math.sin(t * 3.14) - 0.22 * Math.abs(s), s * 0.28)
  }
  g.computeVertexNormals()
  return g
}

export class Shore implements Layer {
  readonly object = new Group()
  private wind = clock()
  update({ time }: Frame) {
    this.wind.value = time
  }
  private detail = new Group()
  constructor(ground: Ground, { from, to, steep, wood, hedge, palms, shrub: bush, thickets }: Plants, light: Node<'vec3'>, fallback = false) {
    this.object.add(this.detail)
    const rand = randomAt(943, 81)
    // A wider wood needs more plants to look as dense.
    const more = Math.max(1, Math.min(2, Math.ceil(wood.tries / 46000)))
    const stem = stand(
      this.object,
      new CylinderGeometry(0.72, 1, 1, 8).translate(0, 0.5, 0),
      new MeshLambertNodeMaterial(),
      TREES * STEMS * more,
    )
    const bark = new TextureLoader().load(import.meta.env.BASE_URL + 'ground/palm_tree_bark.webp')
    bark.colorSpace = SRGBColorSpace
    bark.wrapT = RepeatWrapping
    bark.repeat.y = 5
    const coconut = stand(this.object, trunk(), new MeshLambertNodeMaterial({ map: bark }), 300)
    const palm = stand(this.object, leaf(), foliage('frond', this.wind, light), 7200)
    const plane = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
    const shrub = stand(this.object, crown(fallback), foliage('naupaka', this.wind, light), 22500 * more, !fallback)
    const beach = bush && stand(this.object, crown(fallback), foliage(bush, this.wind, light), 11500, !fallback)
    const kiawe = stand(this.object, crown(fallback), foliage('kiawe', this.wind, light), TREES * LEAVES * more)
    const grass = stand(this.detail, plane, foliage('grass', this.wind, light), 24000, false)
    const site = ground.site.caves?.land ?? ground.site
    const taken = (x: number, z: number) => ground.streets?.built(x, z)
    const shade = (x: number, z: number, r: number) => ground.shade(x, z, r)
    const plant = (x: number, y: number, z: number, r: number, tree: boolean) => {
      const h = tree ? r * 0.81 : 0
      shade(x, z, r * 1.18)
      if (tree) {
        stem(x, y - 0.51, z, r * 0.064, h * 0.83 + 0.57, x, 0.14, 0x675641)
        for (let k = 0; k < 3; k++) stem(x, y + h * 0.39, z, r * 0.037, r * 0.87, k * 2.1 + x, 0.75, 0x75604b)
      }
      const leaf = tree ? kiawe : beach && y < from + 4 && r < 2.1 ? beach : shrub
      const colour = tree ? (rand() < 0.42 ? 0xb1b66b : 0x83935a) : rand() < 0.54 ? 0xc9d495 : 0x9eb776
      const count = tree ? LEAVES - 2 : 4
      for (let k = 0; k < count; k++) {
        const a = (k * 6.28) / count + rand() * 0.37
        const d = tree ? r * (0.22 + rand() * 0.73) : 0
        leaf(
          x + d * Math.sin(a),
          y + h - r * (tree ? 0.57 * rand() : 0.17),
          z + d * Math.cos(a),
          r * (tree ? 1.6 : 1.52),
          r * (0.65 + rand() * 0.84),
          a,
          rand() * 0.37 - 0.19,
          colour,
        )
      }
      // The rest stand upright, so from above the middle would be a hole.
      for (let k = 0; k < (tree ? 2 : 1); k++) {
        const a = x + z + k * 2.5
        const w = r * (tree ? 1.45 : 1.15)
        leaf(x + 0.5 * w * Math.sin(a), y + h + r * (tree ? 0.12 + 0.16 * k : 0.25), z + 0.5 * w * Math.cos(a), w, w, a, 0, colour, LYING)
      }
    }
    const within = (a: Area) => [a.west + rand() * (a.east - a.west), a.north + rand() * (a.south - a.north)] as const
    for (let i = 0; i < wood.tries; i++) {
      const [x, z] = within(wood)
      if (taken(x, z)) continue
      const y = site.heightAt(x, z)
      if (y < from || y > to) continue
      const slope = Math.hypot(site.heightAt(x + 1, z) - y, site.heightAt(x, z + 1) - y)
      if (slope > steep) continue
      const low = y < wood.trees
      if (low && y < from + 5.75 && rand() < 0.14 && x < palms.east && x > palms.west && z < palms.south && z > palms.north) {
        const h = 7 + rand() * 8,
          yaw = rand() * 6.28,
          lean = rand() * 0.52 - 0.26
        shade(x, z, 1.8)
        coconut(x, y - 0.6, z, 0.18 + rand() * 0.065, h + 0.6, yaw, lean, 0xd4c6ac)
        const bend = -(h + 0.6) * Math.sin(lean)
        for (let k = 0; k < 20; k++) {
          const size = 3.2 + rand() * 1.75
          palm(
            x + Math.cos(yaw) * bend,
            y - 0.6 + (h + 0.6) * Math.cos(lean),
            z - Math.sin(yaw) * bend,
            size,
            size,
            k * 2.4 + rand() * 0.33,
            k / 13 - 0.29,
            k < 3 ? 0xca8f48 : rand() < 0.54 ? 0xc6d970 : 0x92ae53,
          )
        }
      }
      if (low && slope < steep - 0.2) plant(x, y, z, (1.56 + rand() * 2.28) * (wood.size ?? 1), rand() < 0.44)
      else if (rand() < 0.34) grass(x, y - 0.4, z, 3 + rand() * 2, 1.33 + rand(), rand() * 6.28, 0, 0xecc785)
    }
    for (const patch of thickets ?? []) {
      for (let i = 0; i < patch.tries; i++) {
        const [x, z] = within(patch)
        const y = site.heightAt(x, z)
        if (y < from || y > to || Math.hypot(site.heightAt(x + 1, z) - y, site.heightAt(x, z + 1) - y) > steep) continue
        plant(x, y, z, 1.2 + rand() * 2.3, false)
      }
    }
    for (let i = 0; i < hedge.tries; i++) {
      const [x, z] = within(hedge)
      if (taken(x, z)) continue
      const y = site.heightAt(x, z)
      if (y < from - 0.15 || y > from + 17.75) continue
      if (Math.abs(site.heightAt(x + 1, z) - y) + Math.abs(site.heightAt(x, z + 1) - y) > 0.93) continue
      const r = 0.45 + rand() * 1.3
      plant(x, y, z, r, false)
      for (let k = 0; k < 6; k++) {
        const a = k * 2.4,
          X = x + Math.cos(a) * 1.4,
          Z = z + Math.sin(a) * 1.4,
          Y = site.heightAt(X, Z)
        if (Y > from - 0.25) grass(X, Y - 0.23, Z, r, r * 0.72, a, 0, rand() < 0.5 ? 0xffdb94 : 0xc4cc77)
      }
    }
  }
  setQuality(q: Quality) {
    this.detail.visible = q !== 'low'
  }
}
