import {
  BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, Matrix4, MeshLambertNodeMaterial, Object3D, PlaneGeometry,
  Quaternion, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3, type Node,
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { cameraPosition, diffuseColor, length, luminance, materialColor, mix, positionGeometry, positionLocal, positionWorld, sin, uniform, uv, vec3 } from 'three/tsl'
import type { Woods as WoodsInfo } from '../../site/site'
import type { Ground } from '../ground'
import { randomAt } from '../reef/reef'
import { Scatter } from '../scatter'
import { STILL } from '../shadows'
import type { Frame, Layer, Quality } from '../stage'

/** Places of the pictures in swamp_leaves. */
const BROAD = [0, 0.5] as const
const SPRAY = [0.5, 0.5] as const
const FAN = [0, 0] as const
const MOSS = [0.5, 0] as const
type Tile = readonly [number, number]

const { sin: s, cos: c, max, min, hypot, PI } = Math
const UP = new Vector3(0, 1, 0)
/** Metres within which a tree is drawn bough by bough. */
const FULL: Record<Quality, number> = { low: 28, medium: 42, high: 58 }
const ROOM = 260
/** Metres the eye goes before near and far trees are told apart again. */
const STEP = 4

type Rand = () => number

/** A sheet with one of the pictures, its stalk at `at`, reaching along `way`. */
function card(tile: Tile, at: Vector3, way: Vector3, roll: number, wide: number, long: number, heart: Vector3, bend = 0.25): BufferGeometry {
  const g = new PlaneGeometry(1, 1, 1, 2).translate(0, 0.5, 0)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) p.setZ(i, -bend * p.getY(i) ** 2)
  const q = new Quaternion().setFromUnitVectors(UP, way.clone().normalize()).multiply(new Quaternion().setFromAxisAngle(UP, roll))
  g.applyMatrix4(new Matrix4().compose(at, q, new Vector3(wide, long, wide)))
  const map = g.getAttribute('uv')
  const normal = g.getAttribute('normal')
  const n = new Vector3()
  for (let i = 0; i < p.count; i++) {
    map.setXY(i, tile[0] + 0.003 + map.getX(i) * 0.494, tile[1] + 0.003 + map.getY(i) * 0.494)
    // Lit as a round crown, for flat sheets would flicker between light and dark.
    n.set(p.getX(i) - heart.x, (p.getY(i) - heart.y) * 1.2 + 0.12, p.getZ(i) - heart.z).normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  }
  return g
}

/** Moss hangs straight down whatever it hangs from. */
function hanging(at: Vector3, wide: number, long: number, turn: number, heart: Vector3): BufferGeometry {
  const g = card(MOSS, new Vector3(at.x, at.y - long, at.z), UP, turn, wide, long, heart, 0)
  return g
}

function limb(from: Vector3, to: Vector3, thick: number, thin: number, sides = 5): BufferGeometry {
  const way = to.clone().sub(from)
  const g = new CylinderGeometry(thin, thick, 1, sides, 1, true).translate(0, 0.5, 0)
  const map = g.getAttribute('uv')
  for (let i = 0; i < map.count; i++) map.setXY(i, map.getX(i), map.getY(i) * 3)
  return g.applyMatrix4(new Matrix4().compose(from, new Quaternion().setFromUnitVectors(UP, way.clone().normalize()), new Vector3(1, way.length(), 1)))
}

interface Parts {
  wood: BufferGeometry
  leaves: BufferGeometry
}

/** A bald cypress one metre tall: a fluted foot, a straight trunk, and a flat top hung with moss. */
function cypress(rand: Rand, simple: boolean): Parts {
  const wood: BufferGeometry[] = []
  const leaves: BufferGeometry[] = []
  const sides = simple ? 6 : 20
  const trunk = new CylinderGeometry(0.0055, 0.019, 1, sides, simple ? 3 : 12, true).translate(0, 0.5, 0)
  const p = trunk.getAttribute('position')
  const ribs = 6 + Math.floor(rand() * 3)
  const turn = rand() * 6
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const a = Math.atan2(p.getZ(i), p.getX(i))
    const foot = max(0, 1 - y / 0.16)
    const k = 1 + 1.25 * foot ** 2.2 + foot ** 1.3 * 0.42 * s(a * ribs + turn) * Number(!simple)
    const lean = 0.008 * s(y * 4 + turn)
    p.setXYZ(i, p.getX(i) * k + lean, y, p.getZ(i) * k)
  }
  trunk.computeVertexNormals()
  const bark = trunk.getAttribute('uv')
  for (let i = 0; i < bark.count; i++) bark.setXY(i, bark.getX(i) * 2, bark.getY(i) * 9)
  wood.push(trunk)
  const bare = 0.4 + rand() * 0.12
  const count = simple ? 16 : 19
  const heart = new Vector3(0, 0.74, 0)
  for (let n = 0; n < count; n++) {
    const t = n / (count - 1)
    const y = bare + (0.985 - bare) * t ** 0.85
    const yaw = n * 2.4 + rand() * 0.9
    const long = (0.1 + 0.1 * s(PI * min(1, t * 0.9 + 0.2)) + rand() * 0.05) * (simple ? 1.1 : 1)
    const from = new Vector3(0, y, 0)
    const way = new Vector3(c(yaw), 0.16 + 0.3 * t + rand() * 0.2, s(yaw))
    const to = from.clone().addScaledVector(way, long)
    if (simple) {
      for (let k = 0; k < 3; k++) {
        const out = way.clone().applyAxisAngle(UP, (k - 1) * 0.75)
        leaves.push(card(SPRAY, from.clone().addScaledVector(way, long * (0.15 + 0.2 * k)), out, rand() * 6, long * 0.62, long * 0.8, heart))
      }
      continue
    }
    wood.push(limb(from, to, 0.0042 * (1.2 - t * 0.6), 0.0012, 4))
    for (let k = 0; k < 8; k++) {
      const along = 0.25 + k * 0.11
      const side = (k % 2 ? 1 : -1) * (0.5 + rand() * 0.7)
      const out = way.clone().applyAxisAngle(UP, k === 7 ? 0 : side)
      out.y += (rand() - 0.6) * 0.45
      const size = 0.055 + rand() * 0.035
      leaves.push(card(SPRAY, from.clone().addScaledVector(way, long * along), out, rand() * 3, size * 1.05, size * 1.25, heart))
    }
    if (rand() < 0.62) leaves.push(hanging(from.clone().addScaledVector(way, long * (0.35 + rand() * 0.5)), 0.03 + rand() * 0.03, 0.05 + rand() * 0.07, rand() * 3, heart))
  }
  return { wood: mergeGeometries(wood), leaves: mergeGeometries(leaves) }
}

/** An oak, maple or gum, one metre tall: a trunk that forks, and a broad crown. Oaks carry moss. */
function hardwood(rand: Rand, simple: boolean, mossy: boolean): Parts {
  const wood: BufferGeometry[] = []
  const leaves: BufferGeometry[] = []
  const fork = 0.24 + rand() * 0.14
  const lean = new Vector3((rand() - 0.5) * 0.1, fork, (rand() - 0.5) * 0.1)
  const trunk = limb(new Vector3(0, -0.02, 0), lean, 0.021, 0.014, simple ? 5 : 9)
  const p = trunk.getAttribute('position')
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.05) p.setXYZ(i, p.getX(i) * 1.5, p.getY(i), p.getZ(i) * 1.5)
  wood.push(trunk)
  const heart = new Vector3(0, 0.62, 0)
  const wide = mossy ? 0.4 : 0.27
  const mains = simple ? 5 : 6
  for (let n = 0; n < mains; n++) {
    const yaw = (n / mains) * 2 * PI + rand() * 0.8
    const top = n === 0
    const reach = top ? 0.05 : wide * (0.65 + rand() * 0.4)
    const high = top ? 0.9 : 0.55 + rand() * 0.3
    const end = new Vector3(c(yaw) * reach, high, s(yaw) * reach)
    const elbow = lean.clone().lerp(end, 0.5).add(new Vector3(0, 0.05, 0))
    wood.push(limb(lean, elbow, 0.0115, 0.008, simple ? 3 : 6))
    if (!simple) wood.push(limb(elbow, end, 0.008, 0.002, 5))
    const boughs = simple ? 6 : 30
    for (let k = 0; k < boughs; k++) {
      const t = 0.25 + 0.75 * ((k + rand() * 0.6) / boughs)
      const at = (t < 0.5 ? lean.clone().lerp(elbow, t * 2) : elbow.clone().lerp(end, t * 2 - 1))
      const way = new Vector3((rand() - 0.5) * 1.6, 0.25 + rand() * 0.8, (rand() - 0.5) * 1.6).add(at.clone().sub(heart).multiplyScalar(3.4))
      const size = (simple ? 0.25 : 0.095) + rand() * 0.05
      if (!simple) at.add(new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.15))
      leaves.push(card(BROAD, at, way, rand() * 6, size, size * 1.08, heart))
      if (!simple && k % 6 === 0) wood.push(limb(at, at.clone().addScaledVector(way.clone().normalize(), size * 0.5), 0.0026, 0.001, 3))
      if (mossy && !simple && rand() < 0.2) leaves.push(hanging(at.clone().addScaledVector(way.clone().normalize(), size * 0.4), 0.05 + rand() * 0.04, 0.07 + rand() * 0.1, rand() * 3, heart))
    }
  }
  return { wood: mergeGeometries(wood), leaves: mergeGeometries(leaves) }
}

/** The crown of a tree that stands too far off to tell its boughs apart. */
function crownAfar(rand: Rand, conifer: boolean): BufferGeometry {
  const heart = new Vector3(0, conifer ? 0.74 : 0.62, 0)
  const count = 15
  return mergeGeometries(Array.from({ length: count }, (_, n) => {
    const t = (n + 0.5) / count
    const yaw = n * 2.4 + rand() * 0.5
    const wide = conifer ? 0.07 : 0.25 * s(PI * min(1, t * 0.85 + 0.2))
    const at = new Vector3(c(yaw) * wide, conifer ? 0.44 + 0.46 * t : 0.4 + 0.42 * t, s(yaw) * wide)
    const way = conifer ? new Vector3(c(yaw), 0.25 + 0.5 * t, s(yaw)) : at.clone().sub(heart).multiplyScalar(3).add(new Vector3(0, 0.5, 0))
    const size = conifer ? 0.2 : 0.34
    const flat = card(conifer ? SPRAY : BROAD, at, way, rand() * 6, size, size, heart, 0)
    // One sheet needs no fold this far away.
    return halved(flat)
  }))
}

/** The same sheet in two triangles. */
function halved(g: BufferGeometry): BufferGeometry {
  g.setIndex([0, 4, 1, 4, 5, 1])
  return g
}

/** Saw palmetto, a metre across. */
function palmetto(rand: Rand): BufferGeometry {
  const heart = new Vector3(0, -0.1, 0)
  return mergeGeometries(Array.from({ length: 9 }, (_, n) => {
    const yaw = (n / 9) * 2 * PI + rand() * 0.6
    const way = new Vector3(c(yaw), 0.7 + rand() * 1.1, s(yaw))
    return card(FAN, new Vector3(c(yaw) * 0.05, 0, s(yaw) * 0.05), way, PI / 2 - yaw, 0.62 + rand() * 0.2, 0.75 + rand() * 0.25, heart, 0.12)
  }))
}

/** Young growth that leans out over the bank. */
function bush(rand: Rand): BufferGeometry {
  const heart = new Vector3(0, 0.1, 0)
  return mergeGeometries(Array.from({ length: 26 }, (_, n) => {
    const yaw = n * 2.4 + rand()
    const out = 0.36 * ((n + 0.5) / 26) ** 0.5
    const size = 0.3 + rand() * 0.16
    return card(BROAD, new Vector3(c(yaw) * out, rand() * 0.55 * (1 - out), s(yaw) * out), new Vector3(c(yaw), 0.3 + rand() * 1.4, s(yaw)), rand() * 6, size, size * 1.1, heart)
  }))
}

/** Knees come up from the roots of a cypress that stands in the wet. */
function knee(rand: Rand): BufferGeometry {
  const g = new ConeGeometry(0.5, 1, 9, 5, true).translate(0, 0.5, 0)
  const p = g.getAttribute('position')
  const a = rand() * 6
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const turn = Math.atan2(p.getZ(i), p.getX(i))
    const wide = (0.3 + 0.7 * (1 - y) ** 1.6 + 0.12 * s(turn * 3 + a)) / max(0.1, 1 - y)
    p.setXYZ(i, (y > 0.99 ? 0 : p.getX(i) * wide) + 0.1 * s(y * 2 + a), min(y, 0.96), y > 0.99 ? 0 : p.getZ(i) * wide)
  }
  g.computeVertexNormals()
  return g
}

interface Tree {
  x: number
  y: number
  z: number
  tall: number
  turn: number
  shade: number
  kind: number
}

/** Shapes of near trees: two cypresses, two oaks and two others. */
const KINDS = 6

export class Woods implements Layer {
  readonly object = new Group()
  private readonly wind = uniform(0)
  private readonly reach = uniform(FULL.high)
  private readonly trees: Tree[] = []
  private readonly near: [InstancedMesh, InstancedMesh][]
  private readonly still = new Scatter(48, 1, true)
  private readonly far = new Scatter(400, 1, true)
  private readonly seen = new Vector3(Infinity, 0, 0)

  constructor(private readonly ground: Ground, info: WoodsInfo, light: Node<'vec3'>, fallback = false) {
    const load = (name: string, wraps = false) => {
      const map = new TextureLoader().load(`${import.meta.env.BASE_URL}ground/${name}.webp`)
      map.colorSpace = SRGBColorSpace
      map.anisotropy = 4
      if (wraps) map.wrapS = map.wrapT = RepeatWrapping
      return map
    }
    const pictures = load('swamp_leaves')
    const foliage = (far: boolean, low = false) => {
      const m = new MeshLambertNodeMaterial({ map: pictures, side: DoubleSide, alphaTest: 0.36, alphaToCoverage: true })
      const sway = sin(this.wind.mul(0.9).add(positionLocal.x.mul(0.19)).add(positionLocal.z.mul(0.23)))
      const shiver = sin(this.wind.mul(2.3).add(positionGeometry.x.mul(50)).add(positionLocal.z.mul(1.3))).mul(0.045)
      const free = low ? uv().y.mul(0.7) : positionGeometry.y.pow(2)
      if (!far) m.positionNode = positionLocal.add(vec3(sway.mul(free).mul(0.14).add(shiver), shiver.mul(0.4), sway.mul(free).mul(0.09)))
      m.colorNode = materialColor.mul(vec3(0.5, 0.45, 0.46))
      // Sunlight comes through leaves.
      m.emissiveNode = diffuseColor.rgb.mul(light).mul(vec3(0.24, 0.26, 0.1))
      if (far) m.maskNode = length(positionWorld.xz.sub(cameraPosition.xz)).greaterThan(this.reach.sub(6)) as never
      return m
    }
    const bark = (far: boolean) => {
      // Cypress is grey and smooth, and the rest is rough and dark with a green side.
      const grey = new MeshLambertNodeMaterial({ map: load('cypress_bark', true) })
      const rough = new MeshLambertNodeMaterial({ map: load('oak_bark', true) })
      // Floods leave a dark line round every foot.
      for (const m of [grey, rough]) {
        const hue = mix(vec3(luminance(materialColor.rgb)), materialColor.rgb, 0.45)
        m.colorNode = hue.mul(positionWorld.y.sub(0.75).smoothstep(-0.25, 0.25).mul(0.5).add(0.5))
        if (far) m.maskNode = length(positionWorld.xz.sub(cameraPosition.xz)).greaterThan(this.reach.sub(6)) as never
      }
      return [grey, rough]
    }
    const leaf = foliage(false)
    const low = foliage(false, true)
    const wood = bark(false)
    const make = (kind: number, simple: boolean) => {
      const rand = randomAt(kind * 7 + 3, 919)
      return kind < 2 ? cypress(rand, simple) : hardwood(rand, simple, kind < 4)
    }
    const stand = (g: BufferGeometry, m: MeshLambertNodeMaterial, room: number, shadow: boolean) => {
      const mesh = new InstancedMesh(g, m, room)
      mesh.count = 0
      mesh.castShadow = shadow
      mesh.receiveShadow = true
      mesh.setColorAt(0, white)
      return mesh
    }
    this.near = Array.from({ length: KINDS }, (_, kind) => {
      const g = make(kind, false)
      const pair: [InstancedMesh, InstancedMesh] = [stand(g.wood, wood[Number(kind > 1)]!, ROOM, true), stand(g.leaves, leaf, ROOM, !fallback)]
      for (const mesh of pair) {
        mesh.frustumCulled = false
        mesh.renderOrder = -1001
        this.object.add(mesh)
      }
      return pair
    })
    this.plant(info, low, wood[0]!)
    const afar = foliage(true)
    const trunks = bark(true)
    for (let kind = 0; kind < KINDS; kind++) {
      const list = this.trees.filter((t) => t.kind === kind)
      const g = make(kind, true)
      const trunk = stand(g.wood, trunks[Number(kind > 1)]!, list.length, false)
      const crown = stand(g.leaves, afar, list.length, true)
      for (const t of list) for (const mesh of [trunk, crown]) put(mesh, t.x, t.y, t.z, t.tall, t.tall, t.turn, mesh === crown ? t.shade : 1)
      this.still.add(this.object, trunk)
      this.still.add(this.object, crown, crownAfar(randomAt(kind * 7 + 5, 919), kind < 2))
    }
    this.beyond(afar, stand)
  }

  private plant({ spacing, clear }: WoodsInfo, low: MeshLambertNodeMaterial, bark: MeshLambertNodeMaterial): void {
    const { ground, trees } = this
    const site = ground.site
    const { grid } = site
    const rand = randomAt(3907, 83)
    const fans = new InstancedMesh(palmetto(randomAt(5, 5)), low, 2600)
    const bushes = new InstancedMesh(bush(randomAt(9, 5)), low, 2600)
    const knees = new InstancedMesh(knee(randomAt(2, 5)), bark, 2600)
    for (const mesh of [fans, bushes, knees]) {
      mesh.count = 0
      mesh.receiveShadow = true
      mesh.castShadow = mesh !== fans
      mesh.setColorAt(0, white)
    }
    const shut = (x: number, z: number, room: number) => clear.some((c) => x > c.west - room && x < c.east + room && z > c.north - room && z < c.south + room)
    /** Metres to the nearest water, up to 12. */
    const shore = (x: number, z: number) => {
      for (const r of [1.5, 3, 5, 8, 12]) for (let a = 0; a < 6.2; a += 0.785) if (site.heightAt(x + c(a) * r, z + s(a) * r) < 0) return r
      return 20
    }
    for (let z = grid.z + 4; z < -grid.z - 4; z += spacing) {
      for (let x = grid.x + 4; x < -grid.x - 4; x += spacing) {
        const X = x + rand() * spacing, Z = z + rand() * spacing
        const keep = rand(), size = rand(), turn = rand() * 6.28, shade = 0.72 + 0.5 * rand(), which = rand()
        const y = site.heightAt(X, Z)
        if (y < -0.45 || shut(X, Z, 1.5)) continue
        const near = shore(X, Z)
        const wet = near < 6
        if (y < 0 && keep > 0.34) continue
        if (keep > (wet ? 0.66 : 0.84)) continue
        const swamp = wet ? which < 0.62 : y < 1.7 && which < 0.2
        if (y < 0 && !swamp) continue
        const kind = swamp ? Math.floor(rand() * 2) : 2 + Math.floor(rand() * 4)
        const tall = swamp ? 15 + 13 * size : kind < 4 ? 11 + 7 * size : 14 + 10 * size
        trees.push({ x: X, y: y - 0.15, z: Z, tall, turn, shade, kind })
        ground.shade(X, Z, tall * 0.16)
        if (swamp && y < 1.3) {
          for (let k = Math.floor(rand() * 9); k > 0 && knees.count < 2600; k--) {
            const a = rand() * 6.28, r = tall * (0.05 + 0.09 * rand())
            const kx = X + c(a) * r, kz = Z + s(a) * r
            const ky = site.heightAt(kx, kz)
            if (ky > -0.7 && ky < 1.2 && !shut(kx, kz, 0)) put(knees, kx, ky - 0.08, kz, 0.13 + rand() * 0.2, max(0.25, -ky + 0.15) + rand() * 0.55, rand() * 6, 1)
          }
        }
      }
    }
    for (let z = grid.z + 4; z < -grid.z - 4; z += 4.4) {
      for (let x = grid.x + 4; x < -grid.x - 4; x += 4.4) {
        const X = x + rand() * 4.4, Z = z + rand() * 4.4
        const which = rand(), size = rand(), turn = rand() * 6.28, shade = 0.7 + 0.5 * rand()
        const y = site.heightAt(X, Z)
        if (y < 0.12 || shut(X, Z, 0.5)) continue
        const near = shore(X, Z)
        // Away from the water only what can be seen between the trunks is worth drawing.
        if (near > 12 && which > 0.12) continue
        if (near < 4 ? which < 0.7 : which < 0.3) {
          if (bushes.count < 2600) put(bushes, X, Math.min(y, site.heightAt(X + 0.6, Z), site.heightAt(X - 0.6, Z), site.heightAt(X, Z + 0.6), site.heightAt(X, Z - 0.6)) - 0.15, Z, 1.5 + size * 1.7, 1.2 + size * 1.9, turn, shade)
        } else if (near > 2 && fans.count < 2600) put(fans, X, y - 0.05, Z, 1.2 + size * 0.9, 1 + size * 0.8, turn, shade)
      }
    }
    for (const mesh of [fans, bushes, knees]) this.still.add(this.object, mesh)
  }

  /** Forest out to where the hills hide it. */
  private beyond(leaf: MeshLambertNodeMaterial, stand: (g: BufferGeometry, m: MeshLambertNodeMaterial, room: number, shadow: boolean) => InstancedMesh): void {
    const site = this.ground.site
    const rand = randomAt(77, 401)
    const { grid } = site
    const meshes = [1, 2, 5].map((kind) => stand(crownAfar(randomAt(kind, 919), kind < 2), leaf, 9000, false))
    for (let gap = 12, z = -1100; z < 1100; z += gap) {
      for (let x = -1300; x < 1300; x += gap) {
        const X = x + rand() * gap, Z = z + rand() * gap
        const size = rand(), turn = rand() * 6.28, which = Math.floor(rand() * 3)
        if (X > grid.x && X < -grid.x && Z > grid.z && Z < -grid.z) continue
        const y = site.heightAt(X, Z)
        const mesh = meshes[which]!
        if (y < 0.3 || mesh.count >= 9000) continue
        const tall = (17 + 9 * size) * 1.1
        put(mesh, X, y - 1, Z, tall * 1.25, tall, turn, 0.7 + rand() * 0.45)
      }
    }
    for (const mesh of meshes) this.far.add(this.object, mesh)
  }

  setQuality(_: Quality, distance: Quality): void {
    this.reach.value = FULL[distance]
    this.seen.x = Infinity
  }

  update({ time, camera: { position: eye } }: Frame): void {
    this.wind.value = time % 1000
    this.still.face(eye)
    this.far.face(eye)
    if (eye.distanceToSquared(this.seen) < STEP * STEP) return
    this.seen.copy(eye)
    for (const pair of this.near) for (const mesh of pair) mesh.count = 0
    const reach = this.reach.value
    for (const t of this.trees) {
      if (hypot(t.x - eye.x, t.z - eye.z) > reach) continue
      const [wood, leaves] = this.near[t.kind]!
      if (wood.count >= ROOM) continue
      put(wood, t.x, t.y, t.z, t.tall, t.tall, t.turn, 1)
      put(leaves, t.x, t.y, t.z, t.tall, t.tall, t.turn, t.shade)
    }
    for (const pair of this.near) {
      for (const mesh of pair) {
        mesh.layers.set(STILL)
        mesh.visible = mesh.count > 0
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
      }
    }
  }
}

const at = new Object3D()
const tone = new Color()
const white = new Color(1, 1, 1)
const level = new Euler()

function put(mesh: InstancedMesh, x: number, y: number, z: number, wide: number, tall: number, turn: number, shade: number): void {
  at.position.set(x, y, z)
  at.rotation.copy(level.set(0, turn, 0))
  at.scale.set(wide, tall, wide)
  at.updateMatrix()
  mesh.setMatrixAt(mesh.count, at.matrix)
  // No two trees are the same green.
  const warm = ((x * 7.3 + z * 3.1) % 1) * 0.22
  mesh.setColorAt(mesh.count++, tone.setRGB(shade * (1 + warm), shade, shade * (1 - warm)))
}
