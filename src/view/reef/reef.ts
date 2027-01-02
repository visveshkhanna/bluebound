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
  Frustum,
  Matrix4,
  Sphere,
  type BufferGeometry,
  type Node,
  type Texture,
} from 'three/webgpu'
import {
  positionGeometry,
  normalWorld,
  texture,
  vec3,
  positionWorld,
  smoothstep,
  mix,
  transformNormalToView,
  normalize,
  cameraPosition,
  length,
  vec2,
} from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { Afar, grown, type Put } from './afar'
import { BRAIN, FORMS, GRASS, garden, growth, ribbons } from './caribbean'
import { boulder, granite } from '../lake/granite'
import { Standing } from './standing'
import { trail } from './trail'
import type { SwellNodes } from '../water/swell'
import type { Ground } from '../ground'
import { shoreline, type Kind } from '../shore/cliff'
import { CLOSE } from '../shadows'
import type { Frame, Layer, Quality } from '../stage'

export function randomAt(x: number, z: number) {
  let seed = Math.imul(x, 73856093) ^ Math.imul(z, 19349663)
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

const root = import.meta.env.BASE_URL + 'ground/'
const transform = new Object3D()
const tint = new Color()

/** Planes along which a boulder broke: which way each faces and how far out it lies. */
const BREAKS = Array.from({ length: 17 }, (_, i) => {
  const y = 0.92 - (i / 16) * 1.6, a = i * 2.4 + 0.5 * Math.sin(i * 7.3), c = Math.sqrt(1 - y * y)
  return [c * Math.cos(a), y, c * Math.sin(a), 0.8 + 0.15 * Math.abs(Math.sin(i * 4.7))] as const
})

function crag(detail: number, seed: number) {
  const geo = new IcosahedronGeometry(1, detail)
  const p = geo.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const folds = Math.sin(4 * x + seed) * Math.cos(5 * y + z) + 0.72 * Math.sin(z * 8 + x * 5)
    const pits =
      Math.sin(14 * x + 8 * y) * Math.cos(17 * z + y) + 0.6 * Math.sin(31 * y + z * 9) * Math.cos(x * 23)
    const fracture =
      seed === 19
        ? Math.floor((y + x * 0.34) * 7) * 0.019 - y * 0.13 + 0.075 * Math.abs(Math.sin(13 * z + 4 * x))
        : 0
    let r = 1 + fracture + folds * 0.16 + pits * 0.042 + 0.044 * Math.sin(17 * y + folds)
    if (seed === 19) {
      const worn = 1 + folds * 0.035 + pits * 0.022
      for (const [a, b, c, d] of BREAKS) r = Math.min(r, (d * worn) / Math.max(0.2, a * x + b * y + c * z))
    }
    // Extend the buried half through sloping pavement.
    const depth = y < 0 && (seed === 8 || seed === 5) ? 2.15 : 1
    p.setXYZ(i, x * r, y * r * (1.27 - 0.27 * y * y) * depth, z * r)
  }
  geo.deleteAttribute('uv')
  geo.deleteAttribute('normal')
  const smooth = mergeVertices(geo)
  smooth.computeVertexNormals()
  return smooth
}

function colony(fingers: boolean, form: number) {
  const parts: BufferGeometry[] = []
  const rand = randomAt(4 + form, 17)
  const count = fingers ? 9 + form * 6 : 6 + form * 4
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + rand() * 0.54
    const d = Math.sqrt(i / count) * (fingers ? 0.74 : 0.63)
    const r = fingers ? 0.095 + rand() * 0.12 : 0.29 + rand() * 0.23
    const h = (1 - d * (0.31 + 0.21 * form)) * (0.72 + rand() * 0.43)
    const g = new IcosahedronGeometry(1, fingers ? 1 : 2)
    const p = g.getAttribute('position')
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j), y = p.getY(j), z = p.getZ(j)
      const bulge = 1 + y * (fingers ? 0.36 : 0.14) + 0.11 * Math.sin(6 * x + 3 * z + i)
      p.setXYZ(j, x * r * bulge + d * (1 + y * 0.4), y * h, z * r * bulge)
    }
    g.rotateY(a)
    g.deleteAttribute('uv')
    g.deleteAttribute('normal')
    const branch = mergeVertices(g)
    branch.computeVertexNormals()
    parts.push(branch)
  }
  return mergeGeometries(parts)
}

export interface Head {
  x: number
  y: number
  z: number
  r: number
  h: number
  angle: number
  aspect: number
  kind: number
  colour: number
  shelf?: Head
  form?: number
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
  put(head: Head, scale: number, attached = 1) {
    const m = this.mesh
    if (m.count >= m.instanceMatrix.count) return
    transform.position.set(head.x, head.y, head.z)
    if (head.shelf) transform.position.lerp(head.shelf, 1 - attached)
    transform.rotation.set(0, head.angle, 0)
    transform.scale.set(head.r, head.h, head.r * head.aspect).multiplyScalar(scale)
    transform.updateMatrix()
    m.setMatrixAt(m.count, transform.matrix)
    m.setColorAt(m.count++, tint.setHex(head.colour))
  }
  /** Copies a row made for a distance. */
  copy(rows: Float32Array, at: number, scale: number) {
    const m = this.mesh
    if (m.count >= m.instanceMatrix.count) return
    const to = m.instanceMatrix.array
    const o = m.count * 16
    for (let k = 0; k < 12; k++) to[o + k] = rows[at + k]! * scale
    for (let k = 12; k < 16; k++) to[o + k] = rows[at + k]!
    const c = m.instanceColor!.array
    const q = m.count++ * 3
    for (let k = 0; k < 3; k++) c[q + k] = rows[at + 17 + k]!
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

/** Colours of the bare rock: the usual one, then two others. */
const WARM = [0x849368, 0xb59886, 0xbdb084] as const
const COLD = [0x7d6e48, 0x8a5f5c, 0x94855f] as const
const PALE = [0xffffff, 0xe9e2d6, 0xd3d6d6] as const

export const CELL = 6
const RUBBLE = 0,
  ROCK = 1,
  LOBES = 2,
  FINGERS = 3,
  PLATE = 4,
  SCAN = 5
export const TURF = 7
/** How much of the living reef each density keeps. */
export const SHARE: Record<Quality, number> = { low: 0.4, medium: 0.7, high: 1 }
const LEDGE = 8,
  BASALT = 9,
  FAR = 10,
  DISTANT_BASALT = 11,
  MOUND = 19
/** Blades are too many to draw as far off as rocks. */
const MEADOW = 75
/** Corals are many and small, and sit on rocks that show from further off. */
const CORAL = 110 / 170
export class Reef implements Layer {
  readonly object = new Group()
  private cells = new Map<string, Head[]>()
  private share = 1
  private batches: Batch[][] = Array.from({ length: MOUND + 1 }, () => [])
  private distance = 18
  /** How many times its own radius away a thing can be seen. */
  private sight = 170
  private readonly afar: Afar
  private readonly rocks: Standing
  private readonly mounds?: Standing
  private frustum = new Frustum()
  private matrix = new Matrix4()
  private sphere = new Sphere()
  private direction = new Vector3()
  private previous = new Vector3(Infinity, 0, 0)
  constructor(
    private ground: Ground,
    swell: SwellNodes,
    private fallback = false,
    /** Metres at which things disappear in the clearest water. */
    private clear = 20,
    noise?: Texture,
    kind: Kind = { beds: 0, shells: 0 },
  ) {
    this.afar = new Afar(CELL, (i, j) => this.grow(i, j), (hex) => tint.setHex(hex), (kind) =>
      kind === LEDGE ? this.rocks : kind >= LOBES && kind < TURF ? this.mounds : undefined)
    const map = new TextureLoader().load(root + 'coral_ground_02.webp')
    map.wrapS = map.wrapT = RepeatWrapping
    map.colorSpace = SRGBColorSpace
    const lava = new TextureLoader().load(root + 'seaside_rock.webp')
    const cracks = new TextureLoader().load(root + 'rock_face_03.webp')
    cracks.colorSpace = SRGBColorSpace
    cracks.wrapS = cracks.wrapT = RepeatWrapping
    const normal = new TextureLoader().load(root + 'seaside_rock_n.webp')
    lava.colorSpace = SRGBColorSpace
    for (const t of [lava, normal]) t.wrapS = t.wrapT = RepeatWrapping
    const uv = positionWorld.mul(0.92)
    const weight = normalWorld.mul(normalWorld)
    const project = (t: typeof map) =>
      texture(t, uv.yz)
        .rgb.mul(weight.x)
        .add(texture(t, uv.xz).rgb.mul(weight.y))
        .add(texture(t, uv.xy).rgb.mul(weight.z))
    const surface = project(map)
    const shade = smoothstep(-0.15, 0.84, positionGeometry.y).mul(0.86).add(0.38)
    const bare = ground.reef.growth === 'granite'
    const stone = bare ? granite() : new MeshLambertNodeMaterial()
    if (!bare) stone.colorNode = surface.mul(shade).mul(vec3(1.12, 1.28, 1.55))
    const living = new MeshLambertNodeMaterial()
    living.colorNode = mix(
      surface.mul(vec3(1.65, 2.12, 2.45)),
      vec3(0.84, 0.71, 0.52),
      smoothstep(0.55, 0.93, positionGeometry.y).mul(0.54),
    ).mul(shade)
    const polypMap = new TextureLoader().load(root + 'coral_gravel_n.webp')
    polypMap.wrapS = polypMap.wrapT = RepeatWrapping
    const pores = texture(polypMap, positionWorld.xz.add(positionWorld.y.mul(0.65)).mul(3.7)).rg.sub(0.45)
    const roughNormal = transformNormalToView(
      normalize(normalWorld.add(vec3(pores.x, pores.y.mul(0.42), pores.y).mul(1.25))),
    )
    living.normalNode = roughNormal
    if (!fallback && !bare) stone.normalNode = roughNormal
    const basalt = new MeshLambertNodeMaterial()
    const fissures = project(cracks)
    basalt.colorNode = mix(project(lava), fissures.mul(vec3(0.32, 0.42, 0.55)), 0.62)
      .mul(smoothstep(0.06, 0.24, fissures.r).mul(0.81).add(0.42))
      .mul(shade)
      .mul(mix(vec3(0.58, 0.62, 0.72), vec3(2.6, 2.56, 2.44), smoothstep(-0.1, 0.87, positionWorld.y)))
    const rind = texture(normal, uv.xz.mul(3.2).add(uv.y)).rg.sub(0.5)
    const algae = smoothstep(-0.47, -0.05, positionWorld.y).mul(
      smoothstep(0.0, 0.35, positionWorld.y.add(rind.x)).oneMinus(),
    )
    basalt.colorNode = basalt.colorNode
      .mul(mix(vec3(1), vec3(0.65, 1.18, 0.47), algae))
      .mul(rind.x.mul(0.65).add(1))
      .mul(vec3(...(ground.reef.stones ?? [1, 1, 1])))
    if (noise) {
      const p = positionWorld
      const at = vec2(p.x.add(p.z.mul(0.6)), p.y.add(p.z.mul(0.5)))
      const wide = texture(noise, p.xz.div(77)) as unknown as Node<'vec4'>
      const near = texture(noise, at.div(5)) as unknown as Node<'vec4'>
      basalt.colorNode = shoreline(basalt.colorNode as Node<'vec3'>, p.y, at, near.toVar(), wide.toVar(), noise, kind, length(p.sub(cameraPosition)))
    }
    const bumps = project(normal).rg.sub(0.5).mul(1.8).add(rind.mul(0.75))
    basalt.normalNode = transformNormalToView(normalize(normalWorld.add(vec3(bumps.x, bumps.y, bumps.x.mul(0.4)))))
    const add = (kind: number, g: BufferGeometry, m: MeshLambertNodeMaterial, limit: number, shadow = true) => {
      const batch = new Batch(this.object, g, m, limit)
      batch.mesh.castShadow = shadow
      if (kind !== BASALT && kind !== DISTANT_BASALT) batch.mesh.layers.set(CLOSE)
      this.batches[kind]!.push(batch)
    }
    add(RUBBLE, bare ? boulder(1, 0) : crag(1, 3), stone, 4096, false)
    add(ROCK, bare ? boulder(3, 1) : crag(4, 8), stone, 2048)
    if (!ground.reef.garden && !bare) {
      for (let form = 0; form < FORMS; form++) {
        add(LOBES, colony(false, form), living, 128, !fallback)
        add(FINGERS, colony(true, form), living, 128, !fallback)
      }
      add(PLATE, crag(fallback ? 4 : 5, 5), living, 512, false)
    }
    add(LEDGE, bare ? boulder(6, 1) : crag(fallback ? 6 : 10, 8), stone, 512)
    add(BASALT, bare ? boulder(6, 2) : crag(fallback ? 11 : 19, 19), bare ? stone : basalt, 512)
    add(DISTANT_BASALT, bare ? boulder(1, 2) : crag(3, 19), bare ? stone : basalt, 6144)
    const rock = bare ? boulder(1, 1) : crag(1, 8)
    add(FAR, rock, stone, 4096, false)
    this.rocks = new Standing(this.object, rock, stone, this.afar.view)
    if (bare) return
    if (!ground.reef.garden) {
      const mound = crag(2, 5)
      add(MOUND, mound, living, 4096, false)
      this.mounds = new Standing(this.object, mound, living, this.afar.view)
    }
    if (ground.reef.trail) this.object.add(trail(ground, ground.reef.trail))
    if (ground.reef.growth === 'none') {
      ribbons(add, randomAt(943, 106))
      return
    }
    if (ground.reef.garden) {
      garden(add, swell, randomAt(943, 106), fallback, roughNormal, surface)
      return
    }
    const blade = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
    const grass = new TextureLoader().load(root + 'grass.webp')
    grass.colorSpace = SRGBColorSpace
    const tufts = mergeGeometries([blade, blade.clone().rotateY(1.57)])
    this.batches[TURF] = [
      new Batch(
        this.object,
        tufts,
        new MeshLambertNodeMaterial({ map: grass, side: DoubleSide, alphaTest: 0.4, alphaToCoverage: false }),
        8192,
      ),
    ]
    this.batches[TURF][0]!.mesh.castShadow = false
    this.batches[TURF][0]!.mesh.layers.set(CLOSE)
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
          const part = new Batch(this.object, g, m, 96)
          part.mesh.castShadow = !fallback
          part.mesh.layers.set(CLOSE)
          parts.push(part)
        })
        this.batches[SCAN + i] = parts
        this.previous.x = Infinity
      })
    }
  }
  /** What grows in a cell, or as much of it as the settings ask for. Bare rock always stays. */
  private grow(i: number, j: number): Head[] {
    const heads = Reef.populate(this.ground, i, j)
    if (this.share === 1) return heads
    return heads.filter((h) => h.kind === LEDGE || h.kind === BASALT || (Math.abs(h.x * 73.7 + h.z * 41.3) % 1) < this.share)
  }

  setQuality(density: Quality, q: Quality) {
    const share = SHARE[density]
    if (share !== this.share) {
      this.share = share
      this.cells.clear()
      this.afar.clear()
    }
    this.distance = q === 'high' ? (this.fallback ? 13 : 18) : q === 'medium' ? 13 : 9
    this.sight = (q === 'high' ? 170 : q === 'medium' ? 115 : 70) * (this.fallback ? 0.8 : 1)
    this.previous.x = Infinity
  }
  /** Everything that grows in one square cell. It depends on nothing but the place. */
  static populate(ground: Pick<Ground, 'site' | 'brokenAt' | 'raisedAt' | 'sandy' | 'reef'>, i: number, j: number) {
    const rand = randomAt(i, j),
      heads: Head[] = []
    const { site, reef: look } = ground
    if (look.growth === 'none' && !look.meadows) return heads
    for (let k = 0; k < 125; k++) {
      const x = (i + rand()) * CELL,
        z = (j + rand()) * CELL
      const y = site.heightAt(x, z)
      if (y > 3.5 || !site.firm(x, z)) continue
      const rough = ground.brokenAt(x, z)
      if (y > -0.38) {
        if (look.growth === 'none') continue
        // The survey has small pits in the sand, which are no place for a rock.
        if (ground.sandy(x, z) || rough < 0.43 || rand() > 0.22) continue
        const r = 0.12 + rand() ** 2 * 0.92
        const slope = Math.hypot(site.heightAt(x + 0.6, z) - y, site.heightAt(x, z + 0.6) - y)
        if (slope > 0.48) continue
        heads.push({
          x,
          y: y - 0.12 * r,
          z,
          r,
          h: r * (0.43 + rand() * 0.51),
          angle: rand() * 6.28,
          aspect: 0.57 + rand() * 0.46,
          kind: BASALT,
          colour: look.growth === 'granite' ? PALE[Math.floor(r * 31) % 3]! : r > 0.63 ? 0xb7b2ab : r > 0.3 ? 0xe6dfd9 : 0xc3c3c3,
        })
        continue
      }
      if (look.trail?.some((s) => (x - s.x) ** 2 + (z - s.z) ** 2 < 2.54)) continue
      let tall = 1
      if (look.meadows && (rough < 0.27 || look.growth === 'none') && look.meadows.some((m) => {
        tall = m.tall ?? 1
        const edge = m.radius + 2 * Math.sin(x * 0.43) + 1.5 * Math.sin(z * 0.64)
        return (x - m.x) ** 2 + (z - m.z) ** 2 < edge ** 2
      })) {
        const patch = Math.sin(0.73 * x + 0.21 * z) * Math.cos(0.38 * z)
        if (rand() < 0.78 + patch * 0.45) {
          heads.push({ x, y, z, r: 0.32 + rand() * 0.24, h: (0.21 + 0.09 * rand()) * tall, angle: rand() * 6.28,
            aspect: 1, kind: GRASS, colour: rand() < 0.6 ? 0x90b057 : 0x71944c })
        }
        continue
      }
      if (look.growth === 'none') continue
      const raised = ground.raisedAt(x, z)
      const reef = Math.max(
        0,
        Math.min(1, (rough - 0.27 - Math.min(0.19, -y * 0.013)) * 1.9 + (raised - 0.5) * 0.48),
      )
      const cluster = Math.sin(x * 1.9 + z * 0.8) * Math.sin(z * 1.53 - x * 0.43)
      if (rand() > reef * (0.74 + cluster * 0.35) + 0.009) continue
      const angle = rand() * 6.28
      if (reef < 0.16 || rand() < 0.23) {
        const r = 0.025 + rand() * 0.076
        heads.push({ x, y, z, r, h: r * 0.58, aspect: 0.67, angle, kind: RUBBLE, colour: 0xd4c8ae })
        continue
      }
      // Broad low shelves overlap in broken ground, with gaps in depressions.
      const r = (0.26 + rand() * 0.57) * (0.7 + reef * 0.43)
      const clearance = Math.max(0.034, (-y - 0.36) * 0.31)
      const h = Math.min(r * (0.31 + rand() * 0.39), clearance * 0.75)
      const aspect = 0.64 + rand() * 0.47
      const base = y - h * 0.19
      const [often, some, rest] = look.growth === 'granite' ? PALE : look.growth ? COLD : WARM
      const colour = rand() < 0.48 ? often : rand() < 0.5 ? some : rest
      const shelf = { x, y: base, z, r, h, aspect, angle, kind: LEDGE, colour }
      heads.push(shelf)
      if (look.garden) {
        if (y < -0.84 && rand() < look.cover) {
          for (const head of growth(shelf, rand, clearance * 1.53)) {
            if (!look.trail?.some((s) => (head.x - s.x) ** 2 + (head.z - s.z) ** 2 < (1 + head.r) ** 2)) heads.push(head)
          }
        }
        continue
      }
      if (!look.cover) continue
      const count = 1 + Math.floor(rand() * 5)
      const patch = Math.sin(x * 0.57 + z * 0.84) * Math.cos(z * 0.38)
      const species = patch > 0.51 ? FINGERS : patch < -0.53 ? SCAN : LOBES + Math.floor(rand() * 5)
      const tone = parseInt(look.corals[Math.floor(rand() * look.corals.length)]!.slice(1), 16)
      for (let k = 0; k < count; k++) {
        if (look.cover < 1 && rand() > look.cover) continue
        const a = angle + k * 2.4 + rand() * 0.74
        const d = k ? 0.28 + rand() * 0.31 : rand() * 0.23
        const X = x + r * d * Math.cos(a),
          Z = z + r * d * Math.sin(a)
        const R = r * (k ? 0.15 + rand() * 0.36 : 0.38 + rand() * 0.52)
        const kind = rand() < 0.23 ? TURF : rand() < 0.71 ? species : LOBES + Math.floor(rand() * 5)
        const height = Math.min(
          clearance * 0.64,
          R * (kind === PLATE ? 0.13 + rand() * 0.21 : kind === TURF ? 0.52 : 0.53 + rand() * 0.74),
        )
        const Y = base + h * (0.93 - 0.68 * d * d) - height * (kind === TURF ? 0.26 : 0.14)
        if (Y + height < site.heightAt(X, Z)) continue
        heads.push({
          shelf,
          x: X,
          y: Y,
          z: Z,
          r: R,
          h: height,
          angle: a,
          aspect: 0.55 + rand() * 0.69,
          form: kind === LOBES || kind === FINGERS ? Math.floor(rand() * FORMS) : 0,
          kind,
          colour: kind === TURF ? 0x89a64d : tint.setHex(tone).multiplyScalar(0.61 + rand() * 0.69).getHex(),
        })
      }
    }
    return heads
  }

  private sightOf = (kind: number) => (kind === GRASS ? Math.min(MEADOW, this.sight) : kind >= LOBES && kind <= TURF ? this.sight * CORAL : this.sight)
  private readonly putFar: Put = (kind, form, rows, at, scale) => {
    const batch = kind === BASALT ? DISTANT_BASALT : kind
    const forms = this.batches[batch]!
    forms[batch === kind ? (kind === BRAIN ? form + FORMS : form) : 0]?.copy(rows, at, scale)
  }
  update({ camera, dt }: Frame) {
    const p = camera.position
    const leapt = !(p.distanceTo(this.previous) < 30)
    if (this.afar.build(p, 1.05 * this.sight, dt, leapt ? 80 : 1.5, leapt)) this.direction.set(0, 0, 0)
    const forward = camera.getWorldDirection(this.sphere.center)
    if (p.distanceToSquared(this.previous) < 0.001 && this.direction.dot(forward) > 0.999) return
    this.direction.copy(forward)
    this.frustum.setFromProjectionMatrix(
      this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    this.previous.copy(p)
    const reach = this.distance,
      range = Math.ceil(reach / CELL)
    const next = new Map<string, Head[]>()
    for (const parts of this.batches) for (const b of parts) b.mesh.count = 0
    for (let i = Math.floor(p.x / CELL) - range; i <= Math.floor(p.x / CELL) + range; i++) {
      for (let j = Math.floor(p.z / CELL) - range; j <= Math.floor(p.z / CELL) + range; j++) {
        const key = i + ',' + j
        const cell = this.cells.get(key) ?? this.grow(i, j)
        next.set(key, cell)
        for (const head of cell) {
          const kind = head.kind
          this.sphere.center.set(head.x, head.y, head.z)
          this.sphere.radius = head.r * 1.5 + 0.8
          const d = this.sphere.center.distanceTo(p)
          if (d >= reach || !this.frustum.intersectsSphere(this.sphere)) continue
          const fade = grown(head.r, d, this.sightOf(kind))
          const root = head.shelf ?? head
          const distance = head.shelf ? Math.hypot(p.x - root.x, p.y - root.y, p.z - root.z) : d
          const attached = Math.min(1, Math.max(0, (distance - 0.15) / (root.r * 1.5)))
          const scale = fade * attached
          if (!scale) continue
          // The same displaced hull at both resolutions keeps the silhouette steady.
          const near = this.batches[kind]!
          const lod = d / Math.max(0.35, head.r)
          if (kind === LEDGE || kind === BASALT) {
            const transition = this.fallback ? 5 : 7
            const high = Math.min(1, Math.max(0, (transition + 2 - lod) * 0.5))
            const mid = Math.min(1, Math.max(0, Math.min((18 - lod) * 0.25, (reach * 0.97 - d) / (reach * 0.15))))
            if (high > 0) near[0]!.put(head, scale * Math.sqrt(high))
            if (kind === BASALT) {
              if (high < 1) this.batches[DISTANT_BASALT]![0]!.put(head, scale * (1 - high * high))
              continue
            }
            if (high < 1 && mid > 0) this.batches[ROCK]![0]!.put(head, scale * (1 - high * high) * Math.sqrt(mid))
            if (mid < 1) this.batches[FAR]![0]!.put(head, scale * (1 - mid * mid))
          } else if (kind >= BRAIN || kind === RUBBLE || (kind === PLATE && d < reach * 0.32) || kind === TURF) {
            near[head.form ?? 0]!.put(head, scale, attached)
          } else {
            const blend = near.length ? Math.max(0, Math.min(1, (reach * 0.249 - d) * 0.86)) : 0
            const flat = Math.min(1, Math.max(0, (reach * 0.42 - d) / (reach * 0.1)))
            if (blend < 1 && flat > 0) this.batches[PLATE]![0]!.put(head, scale * (1 - blend * blend) * Math.sqrt(flat), attached)
            if (flat < 1) this.batches[MOUND]![0]!.put(head, scale * (1 - flat * flat), attached)
            if (blend > 0) {
              const size = scale * Math.sqrt(blend)
              if (kind >= SCAN) {
                for (const b of near) b.put(head, size, attached)
              } else near[head.form ?? 0]!.put(head, size, attached)
            }
          }
        }
      }
    }
    this.rocks.sight.value = this.sightOf(LEDGE)
    if (this.mounds) this.mounds.sight.value = this.sightOf(LOBES)
    this.afar.draw(p, reach, p.y < -1 ? this.clear * 1.8 : Infinity, this.sightOf, this.sight, this.frustum, this.sphere, this.putFar)
    this.cells = next
    for (const parts of this.batches) for (const b of parts) b.flush()
  }
}
