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
import { broadleaf } from './seaGrape'
import { randomAt } from '../reef/reef'
import { Scatter } from '../scatter'

const transform = new Object3D()
const clock = () => uniform(0)
const tint = new Color()
/** Most trees in a wood. Each takes its share of the stems and leaves, so none is left without a trunk. */
const TREES = 2000
const STEMS = 4
const TOP = 6
const LEAVES = TOP + 3 * (STEMS - 1)
const SHRUB = 8
/** Metres across the squares that plants are drawn in. */
const SQUARE = 150
const gold = new Color(0xa3b562)
const lime = new Color(0xd3d68d)

function foliage(name: string, wind: ReturnType<typeof clock>, light: Node<'vec3'>) {
  const map = name === 'sea-grape' || name === 'naupaka'
    ? broadleaf(randomAt(87, 346), name === 'sea-grape')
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
  m.emissiveNode = diffuseColor.rgb.mul(light).mul(vec3(0.27, 0.39, 0.16)).mul(tip.mul(0.6).add(0.48))
  return m
}

function stand(group: Group, g: BufferGeometry, m: MeshLambertNodeMaterial, capacity: number, castShadow = true) {
  const mesh = new InstancedMesh(g, m, capacity)
  mesh.count = 0
  mesh.castShadow = castShadow
  mesh.receiveShadow = true
  group.add(mesh)
  return (x: number, y: number, z: number, w: number, h: number, yaw: number, lean: number, c: number, pitch = 0) => {
    if (mesh.count >= capacity) return false
    transform.position.set(x, y, z)
    transform.rotation.set(pitch, yaw, lean, 'YXZ')
    transform.scale.set(w, h, w)
    transform.updateMatrix()
    mesh.setMatrixAt(mesh.count, transform.matrix)
    mesh.setColorAt(mesh.count++, tint.setHex(c))
    return true
  }
}

function crown(fallback: boolean) {
  const g = new PlaneGeometry(1, 1, 2, fallback ? 2 : 3)
  const p = g.getAttribute('position')
  const normal = g.getAttribute('normal')
  const n = new Vector3()
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      t = p.getY(i) + 0.5
    const arch = Math.sin(t * Math.PI)
    p.setXYZ(i, x * (0.54 + 0.6 * arch), t, 0.18 * arch - 0.84 * x * x * t)
    n.set(x * 1.52, t * 1.48 - 0.52, 0.77).normalize()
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

function uplands(group: Group, ground: Ground, leaves: MeshLambertNodeMaterial, wood: Area) {
  const rand = randomAt(461, 37)
  const g = new PlaneGeometry(1, 1, 2, 1).translate(0, 0.5, 0)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    p.setZ(i, -0.9 * x * x * p.getY(i))
  }
  g.computeVertexNormals()
  // Beyond the detailed wood, two folded sprays share one root and cast no shadows.
  const crown = stand(group, g, leaves, 112000, false)
  for (let z = -1500; z < 1500; z += 9) {
    for (let x = -1500; x < 1500; x += 9) {
      const X = x + rand() * 9, Z = z + rand() * 9
      const y = ground.heightAt(X, Z)
      const inside = Math.min(X - wood.west, wood.east - X, Z - wood.north, wood.south - Z)
      if (y < 9 + rand() * 12 || inside > rand() * 184) continue
      const a = rand() * 6.28
      const size = 9 + 7 * rand()
      const colour = tint.setHex(0x697b46).lerp(gold, rand() * 0.78).getHex()
      for (let k = 0; k < 2; k++) crown(X, y - 1.6, Z, size * 1.57, size, a + k * 1.8, 0, colour, -0.41)
    }
  }
}

export class Shore implements Layer {
  readonly object = new Group()
  private wind = clock()
  private readonly plants = new Scatter(SQUARE, 1)
  update({ time, camera }: Frame) {
    this.wind.value = time
    this.plants.face(camera.position)
  }
  private detail = new Group()
  constructor(ground: Ground, { from, to, steep, wood, hedge, palms, shrub: bush, thickets, clear }: Plants, light: Node<'vec3'>, fallback = false) {
    this.object.add(this.detail)
    const rand = randomAt(943, 81)
    // A wider wood needs more plants to look as dense.
    const more = Math.max(1, Math.min(2, Math.ceil(wood.tries / 46000)))
    const stem = stand(
      this.object,
      new CylinderGeometry(0.43, 1, 1, 6).translate(0, 0.5, 0),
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
    const shrub = stand(this.object, crown(fallback), foliage('naupaka', this.wind, light), 4500 * SHRUB * more, !fallback)
    const beach = bush && stand(this.object, crown(fallback), foliage(bush, this.wind, light), 2300 * SHRUB, !fallback)
    const leaves = foliage('kiawe', this.wind, light)
    const kiawe = stand(this.object, crown(fallback), leaves, TREES * LEAVES * more)
    const grass = stand(this.detail, plane, foliage('grass', this.wind, light), 24000, false)
    if (wood.uplands) uplands(this.object, ground, leaves, wood)
    const site = ground.site.caves?.land ?? ground.site
    const taken = (x: number, z: number) => ground.streets?.built(x, z) || (clear && x > clear.west && x < clear.east && z > clear.north && z < clear.south)
    const plant = (x: number, y: number, z: number, r: number, tree: boolean) => {
      const leaf = tree ? kiawe : beach && y < from + 4 && r < 2.1 ? beach : shrub
      const colour = tree ? tint.setHex(0x6f8f4c).lerp(gold, rand()) : tint.setHex(0x84a15e).lerp(lime, rand())
      const base = colour.getHex()
      const yaw = rand() * 6.28
      const height = r * (0.72 + rand() * 0.47)
      const spread = 0.83 + rand() * 0.32
      const spray = (X: number, Y: number, Z: number, angle: number, pitch: number, length: number) => {
        const w = length * (0.84 + rand() * 0.46)
        leaf(X, Y, Z, w, length, angle, rand() * 0.66 - 0.33, tint.setHex(base).multiplyScalar(0.79 + rand() * 0.41).getHex(), -pitch)
      }
      if (tree) {
        if (!stem(x, y - 0.62, z, r * 0.06, height + 0.62, yaw, 0, 0x675641)) return
        for (let i = 0; i < STEMS - 1; i++) {
          const a = yaw + i * 2.09 + rand() * 0.46
          const pitch = 0.61 + rand() * 0.53
          const length = r * (0.57 + rand() * 0.27) * spread
          const start = y + height * (0.34 + rand() * 0.23)
          stem(x, start, z, r * 0.032, length, a, 0, 0x75604b, -pitch)
          const d = length * Math.sin(pitch) * 0.92
          for (let j = -1; j <= 1; j++) {
            spray(x - d * Math.sin(a), start + length * Math.cos(pitch) * 0.92, z - d * Math.cos(a),
              a + j * 1.12, 0.49 + rand() * 1.18, r * (0.78 + 0.43 * rand()))
          }
        }
      }
      const count = tree ? TOP : SHRUB
      for (let i = 0; i < count; i++) {
        const a = yaw + i * 2.4
        const pitch = (0.17 + i / count * 1.21) * spread
        spray(x, tree ? y + height * 0.92 : y - 0.16, z, a, pitch, r * (0.93 + rand() * 0.49))
      }
      ground.shade(x, z, r * 1.18)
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
        if (!coconut(x, y - 0.6, z, 0.18 + rand() * 0.065, h + 0.6, yaw, lean, 0xd4c6ac)) continue
        ground.shade(x, z, 1.8)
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
        if (clear && taken(x, z)) continue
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
    this.plants.addAll(this.object)
  }
  setQuality(q: Quality) {
    this.detail.visible = q !== 'low'
  }
}
