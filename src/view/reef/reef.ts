import {
  PlaneGeometry,
  DoubleSide,
  Box3,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshLambertNodeMaterial,
  Object3D,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type BufferGeometry,
} from 'three/webgpu'
import { positionGeometry, normalWorld, texture, vec3, positionWorld } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Ground } from '../ground'
import type { Frame, Layer, Quality } from '../stage'

export function randomAt(x: number, z: number) {
  let seed = Math.imul(x, 73856093) ^ Math.imul(z, 19349663)
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

const root = import.meta.env.BASE_URL + 'ground/'
const palette = [0xffcf89, 0xe6a77c, 0xbdc67c, 0xcb9aaf, 0xf5e9d7, 0xd2be87]
const transform = new Object3D()
const tint = new Color()

function crag(detail: number, seed: number) {
  const geo = new IcosahedronGeometry(1, detail)
  const p = geo.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const r = 1 + 0.18 * Math.sin(5 * x + seed) * Math.cos(6 * y + z) + 0.12 * Math.sin(z * 9 + x * 4)
    p.setXYZ(i, x * r, y * r, z * r)
  }
  geo.deleteAttribute('uv')
  geo.deleteAttribute('normal')
  const smooth = mergeVertices(geo)
  smooth.computeVertexNormals()
  return smooth
}

function colony(fingers: boolean) {
  const parts: BufferGeometry[] = []
  const rand = randomAt(4, 17)
  for (let i = 0; i < 19; i++) {
    const a = i * 2.4,
      d = Math.sqrt(i / 19) * 0.8
    const r = fingers ? 0.105 + rand() * 0.075 : 0.27 + rand() * 0.14
    const h = (1 - d * 0.57) * (0.6 + rand() * 0.4)
    const g = new IcosahedronGeometry(1, 1)
    g.scale(r, h, r)
      .rotateZ(-d * 0.42)
      .translate(d, 0, 0)
      .rotateY(a)
    parts.push(g)
  }
  return mergeGeometries(parts)
}

interface Head {
  x: number
  y: number
  z: number
  r: number
  h: number
  angle: number
  aspect: number
  kind: number
  colour: number
}

class Batch {
  readonly mesh: InstancedMesh
  constructor(group: Group, geometry: BufferGeometry, material: MeshLambertNodeMaterial, limit: number) {
    const mesh = (this.mesh = new InstancedMesh(geometry, material, limit))
    mesh.count = 0
    mesh.frustumCulled = false
    mesh.castShadow = mesh.receiveShadow = true
    mesh.setColorAt(0, tint)
    group.add(mesh)
  }
  put(head: Head, scale: number) {
    const m = this.mesh
    if (m.count >= m.instanceMatrix.count) return
    transform.position.set(head.x, head.y, head.z)
    transform.rotation.set(0, head.angle, 0)
    transform.scale.set(head.r, head.h, head.r * head.aspect).multiplyScalar(scale)
    transform.updateMatrix()
    m.setMatrixAt(m.count, transform.matrix)
    m.setColorAt(m.count++, tint.setHex(head.colour))
  }
  flush() {
    const m = this.mesh
    m.visible = m.count > 0
    for (const [a, n] of [
      [m.instanceMatrix, 16],
      [m.instanceColor!, 3],
    ] as const) {
      a.clearUpdateRanges()
      if (m.count) a.addUpdateRange(0, m.count * n)
      a.needsUpdate = true
    }
  }
}

const CELL = 6
const RUBBLE = 0,
  ROCK = 1,
  PLATE = 4,
  SCAN = 5,
  TURF = 7
export class Reef implements Layer {
  readonly object = new Group()
  private cells = new Map<string, Head[]>()
  private batches: Batch[][] = Array.from({ length: 8 }, () => [])
  private distance = 19
  private previous = new Vector3(Infinity, 0, 0)
  constructor(private ground: Ground) {
    const map = new TextureLoader().load(root + 'coral_ground_02.webp')
    map.wrapS = map.wrapT = RepeatWrapping
    map.colorSpace = SRGBColorSpace
    const stone = new MeshLambertNodeMaterial()
    const uv = positionWorld.mul(0.95)
    const weight = normalWorld.mul(normalWorld)
    const surface = texture(map, uv.yz)
      .rgb.mul(weight.x)
      .add(texture(map, uv.xz).rgb.mul(weight.y))
      .add(texture(map, uv.xy).rgb.mul(weight.z))
    stone.colorNode = surface.mul(positionGeometry.y.mul(0.58).add(0.82))
    const living = new MeshLambertNodeMaterial()
    living.colorNode = surface.mul(vec3(1.2, 1.65, 2.15)).mul(positionGeometry.y.mul(0.85).add(0.68))
    for (const [kind, g] of [crag(1, 3), crag(2, 8), colony(false), colony(true), crag(2, 5)].entries()) {
      const batch = new Batch(this.object, g, kind < 2 ? stone : living, kind === ROCK ? 4096 : 1024)
      batch.mesh.castShadow = kind !== RUBBLE
      this.batches[kind] = [batch]
    }
    const blade = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
    const grass = new TextureLoader().load(root + 'grass.webp')
    grass.colorSpace = SRGBColorSpace
    const tufts = mergeGeometries([blade, blade.clone().rotateY(1.57)])
    this.batches[TURF] = [
      new Batch(
        this.object,
        tufts,
        new MeshLambertNodeMaterial({ map: grass, side: DoubleSide, alphaTest: 0.4, alphaToCoverage: true }),
        1024,
      ),
    ]
    this.batches[TURF][0]!.mesh.castShadow = false
    for (const [i, name] of ['porites', 'pocillopora'].entries()) {
      new GLTFLoader().load(root + 'coral_' + name + '.glb', ({ scene }) => {
        const box = new Box3().setFromObject(scene)
        const centre = box.getCenter(new Vector3()),
          size = box.getSize(new Vector3())
        const parts: Batch[] = []
        scene.traverse((obj) => {
          const child = obj as Mesh<BufferGeometry, MeshLambertNodeMaterial>
          if (!child.isMesh || !child.material.map) return
          const g = child.geometry.clone().applyMatrix4(child.matrixWorld)
          g.translate(-centre.x, -box.min.y, -centre.z)
            .scale(2 / size.x, 1.24 / size.y, 2 / size.z)
            .translate(0, -0.23, 0)
          if (!g.attributes.normal) g.computeVertexNormals()
          const m = new MeshLambertNodeMaterial({ map: child.material.map })
          parts.push(new Batch(this.object, g, m, 96))
        })
        this.batches[SCAN + i] = parts
        this.previous.x = Infinity
      })
    }
  }
  setQuality(q: Quality) {
    this.distance = q === 'high' ? 19 : q === 'medium' ? 15 : 10
    this.previous.x = Infinity
  }
  private populate(i: number, j: number) {
    const rand = randomAt(i, j),
      heads: Head[] = []
    const { site, detail } = this.ground
    const { grid } = site
    for (let k = 0; k < 125; k++) {
      const x = (i + rand()) * CELL,
        z = (j + rand()) * CELL
      const y = site.heightAt(x, z)
      if (y > 3.5) continue
      const a = (Math.round((z - grid.z) / grid.cell) * grid.width + Math.round((x - grid.x) / grid.cell)) * 4
      const rough = detail.image.data![a + 2]! / 255
      if (y > -0.38) {
        // Keep the sandy crescent clear even where the survey has small pits.
        if ((x < 50 && z < 96) || rough < 0.43 || rand() > 0.22) continue
        const r = 0.14 + rand() ** 2 * 1.06
        heads.push({
          x,
          y: y - 0.12 * r,
          z,
          r,
          h: r * (0.43 + rand() * 0.51),
          angle: rand() * 6.28,
          aspect: 0.57 + rand() * 0.46,
          kind: ROCK,
          colour: y < 0.26 ? 0x4c525b : 0x726f73,
        })
        continue
      }
      const raised = detail.image.data![a + 3]! / 255
      const reef = Math.max(
        0,
        Math.min(1, (rough - 0.27 - Math.min(0.19, -y * 0.013)) * 1.9 + (raised - 0.5) * 0.48),
      )
      if (rand() > reef * 0.82 + 0.012) continue
      const small = rand() < 0.38 || reef < 0.09
      const live = !small && y < -0.52 && rand() < 0.74
      const kind = small ? RUBBLE : live ? 2 + Math.floor(rand() * 5) : ROCK
      const r = small ? 0.018 + rand() * 0.076 : (0.12 + rand() ** 2 * 0.53) * (live ? 1 : 0.87)
      const h = Math.min(r * (kind === PLATE ? 0.26 : 0.48 + rand() * 0.63), Math.max(0.042, (-y - 0.35) * 0.31))
      const colour = live
        ? palette[Math.floor(rand() * palette.length)]!
        : rand() < 0.32
          ? 0x91a86a
          : small
            ? 0xe4d8bd
            : 0x998978
      if (small && reef > 0.5 && r > 0.044) {
        heads.push({
          x,
          y: y - 0.02,
          z,
          r: r * 2.2,
          h: r * 1.6,
          angle: x + z,
          aspect: 1,
          kind: TURF,
          colour: 0x709640,
        })
      }
      heads.push({ x, y: y - h * 0.09, z, r, h, aspect: 0.58 + rand() * 0.55, angle: rand() * 6.28, kind, colour })
    }
    return heads
  }

  /** Conservative top of nearby loaded colonies for a future collision pass. */
  obstacleAt(x: number, z: number, radius = 0) {
    let top = -Infinity
    for (let i = Math.floor((x - radius - 1.7) / CELL); i <= Math.floor((x + radius + 1.7) / CELL); i++) {
      for (let j = Math.floor((z - radius - 1.7) / CELL); j <= Math.floor((z + radius + 1.7) / CELL); j++) {
        const cell = this.cells.get(i + ',' + j)
        if (!cell) continue
        for (const head of cell) {
          if (head.kind === TURF) continue
          if ((head.x - x) ** 2 + (head.z - z) ** 2 < (head.r * 1.35 + radius) ** 2) {
            top = Math.max(top, head.y + head.h * 1.4)
          }
        }
      }
    }
    return top
  }
  update({ camera }: Frame) {
    const p = camera.position
    if (p.distanceToSquared(this.previous) < 0.0025) return
    this.previous.copy(p)
    const reach = this.distance,
      range = Math.ceil(reach / CELL)
    const next = new Map<string, Head[]>()
    for (const parts of this.batches) for (const b of parts) b.mesh.count = 0
    for (let i = Math.floor(p.x / CELL) - range; i <= Math.floor(p.x / CELL) + range; i++) {
      for (let j = Math.floor(p.z / CELL) - range; j <= Math.floor(p.z / CELL) + range; j++) {
        const key = i + ',' + j
        const cell = this.cells.get(key) ?? this.populate(i, j)
        next.set(key, cell)
        for (const head of cell) {
          const d = Math.hypot(p.x - head.x, p.z - head.z, p.y - head.y)
          const limit = head.kind === RUBBLE || head.kind === TURF ? reach * 0.34 : reach
          if (d >= limit) continue
          const scale = Math.min(1, (limit - d) / (limit * 0.28))
          const detail = Math.min(1, Math.max(0, (reach * 0.225 - d) * 0.55))
          const near = this.batches[head.kind]!
          if (head.kind <= ROCK || head.kind === PLATE || head.kind === TURF) {
            near[0]!.put(head, scale)
          } else {
            const blend = near.length ? detail : 0
            if (blend < 1) this.batches[ROCK]![0]!.put(head, scale * (1 - blend * blend))
            if (blend > 0) for (const b of near) b.put(head, Math.sqrt(blend))
          }
        }
      }
    }
    this.cells = next
    for (const parts of this.batches) for (const b of parts) b.flush()
  }
}
