import {
  BufferAttribute, DataArrayTexture, Frustum, Group, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, RGBAFormat, Sphere, SRGBColorSpace, UnsignedByteType, type Material, type Vector3,
} from 'three/webgpu'
import { PITCH, ROOM, ROW, Shoals, type Watcher, X, Y, YAW, Z } from '../../../life/fish/shoals'
import { KINDS, type FishInfo, type Kind, type Resident } from '../../../life/fish/species'
import { openPack, picture, type Pack, type Slice } from '../../../people/pack'
import type { Site } from '../../../site/site'
import { CLOSE } from '../../shadows'
import type { Frame, Layer, Quality, Stage } from '../../stage'
import { ReefBed } from './bed'
import { fishMaterial } from './material'
import { shapes, triangles, VERTICES, type Trace } from './shape'

interface FishPack {
  size: [number, number]
  pictures: Slice[]
  fish: Trace[]
}

/** Share of the surveyed fish, metres out to which they live, and how finely they are drawn. */
const LEVELS: Record<Quality, { share: number; radius: number; detail: number }> = {
  low: { share: 0.25, radius: 15, detail: 0.5 },
  medium: { share: 0.55, radius: 19, detail: 0.75 },
  high: { share: 1, radius: 22, detail: 1 },
}
/** Lengths seen at one metre from which the finer shapes are used, and below which a fish is a speck. */
const NEAR = 0.115
const MIDDLE = 0.035
const SPECK = 0.0035
const FADE = 3.5
const WIDTH = 16

const nowhere = new BufferAttribute(new Int8Array(VERTICES * 4), 4)

/** One level of detail of every fish in sight. */
class Swarm {
  readonly mesh: Mesh<InstancedBufferGeometry, Material>
  readonly rows = new Float32Array(ROOM * WIDTH)
  private readonly buffer = new InstancedInterleavedBuffer(this.rows, WIDTH)
  count = 0

  constructor(index: Uint16Array, material: Material) {
    const geometry = new InstancedBufferGeometry()
    for (const [n, name] of ['place', 'lie', 'stroke', 'look'].entries()) geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, n * 4))
    // Never read, but the renderer looks for it.
    geometry.setAttribute('position', nowhere)
    geometry.setIndex(new BufferAttribute(index, 1))
    geometry.instanceCount = 0
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.layers.set(CLOSE)
  }

  /** A second pass over the same fish. */
  again(material: Material): Mesh {
    const mesh = new Mesh(this.mesh.geometry, material)
    mesh.frustumCulled = false
    mesh.layers.set(CLOSE)
    return mesh
  }

  commit(): void {
    this.mesh.visible = this.count > 0
    if (!this.count) return
    this.mesh.geometry.instanceCount = this.count
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0, this.count * WIDTH)
    this.buffer.needsUpdate = true
  }
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** The reef fish of a site: their lives, and their picture. */
export class Fish implements Layer {
  readonly object = new Group()
  readonly shoals: Shoals
  readonly residents: readonly Resident[]
  private readonly swarms: readonly [Swarm, Swarm, Swarm]
  private readonly thin: Mesh
  private readonly kinds: { kind: Kind; looks: number[] }[]
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly sphere = new Sphere()
  private readonly watchers: Watcher[] = [{ x: Infinity, z: 0 }]
  private level = LEVELS.high
  private part = 0
  private stale = true

  static async load(url: string, seed: number, site: Site, stage: Stage): Promise<Fish> {
    const [pack, info] = await Promise.all([
      openPack<FishPack>(url),
      site.info.fish ?? fetch(`${import.meta.env.BASE_URL}sites/${site.info.id}/fish.json`).then((r) => {
        if (!r.ok) throw new Error(`Could not load the fish of this site (${r.status})`)
        return r.json() as Promise<FishInfo>
      }),
    ])
    const pictures = await stack(pack)
    stage.renderer.initTexture(pictures)
    return new Fish(seed, site, info, pack.head.fish, pictures, stage)
  }

  private constructor(seed: number, site: Site, info: FishInfo, traces: readonly Trace[], pictures: DataArrayTexture, stage: Stage) {
    this.residents = info.species
    this.shoals = new Shoals(seed, info, new ReefBed(stage.ground, stage.noise), site.terrain, site.sea, (x, z) => site.terrain.ice?.underAt(x, z) ?? Infinity)
    const table = shapes(traces)
    const [fine, plain, coarse] = triangles() as [Uint16Array, Uint16Array, Uint16Array]
    const far = fishMaterial(table, pictures, 'far')
    this.swarms = [new Swarm(fine, fishMaterial(table, pictures, 'solid')), new Swarm(plain, far), new Swarm(coarse, far)]
    this.thin = this.swarms[0].again(fishMaterial(table, pictures, 'thin'))
    // Before the water, which shows what was drawn earlier.
    this.thin.renderOrder = 1
    this.swarms[0].mesh.castShadow = this.swarms[1].mesh.castShadow = true
    this.object.add(...this.swarms.map((s) => s.mesh), this.thin)
    this.kinds = info.species.map(({ id }) => ({
      kind: KINDS[id],
      looks: Object.keys(KINDS[id].looks).map((name) => {
        const at = traces.findIndex((t) => t.name === name)
        if (at < 0) throw new Error(`There is no picture of ${name}`)
        return at
      }),
    }))
  }

  setQuality(density: Quality, distance: Quality): void {
    this.level = { ...LEVELS[density], radius: LEVELS[distance].radius }
    this.shoals.setRoom(this.level.share, this.level.radius)
    this.stale = true
  }

  reset(): void {
    this.stale = true
  }

  /** Call for each tick of the world. More watchers could follow: fish only live near them. */
  tick(time: number, { x, z }: Watcher, night = 0): void {
    this.shoals.night = night
    const me = this.watchers[0] as { x: number; z: number }
    const leapt = !(Math.hypot(me.x - x, me.z - z) < this.level.radius / 2)
    me.x = x
    me.z = z
    if (leapt || this.stale) this.shoals.enter(time, this.watchers, !this.stale)
    this.stale = false
    this.shoals.remember()
    this.shoals.tick(time, this.watchers)
  }

  /** How far the present lies between the last two ticks. */
  blend(t: number): void {
    this.part = t
  }

  update({ camera, focus }: Frame): void {
    const { shoals, swarms, part, frustum, sphere, level } = this
    frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
    const zoom = (camera.projectionMatrix.elements[5]! / 1.7) * level.detail
    for (const s of swarms) s.count = 0
    const { now, before } = shoals
    for (let i = 0; i < shoals.top; i++) {
      if (!shoals.alive[i]) continue
      const o = i * ROW
      const at = (slot: number) => mix(before[o + slot]!, now[o + slot]!, part)
      const centre = sphere.center.set(at(X), at(Y), at(Z))
      const away = centre.distanceTo(camera.position)
      let size = shoals.length[i]! * edge(centre, focus, level.radius)
      // A fish across the lens would only be a smear.
      size *= Math.min(1, Math.max(0, (away - 0.1) / 0.15))
      const seen = (size / Math.max(away, 0.05)) * zoom
      sphere.radius = size * 0.6
      if (seen < SPECK || !frustum.intersectsSphere(sphere)) continue
      const swarm = swarms[seen > NEAR ? 0 : seen > MIDDLE ? 1 : 2]!
      const { rows } = swarm
      const r = swarm.count++ * WIDTH
      const { kind, looks } = this.kinds[shoals.who[i]!]!
      rows[r] = centre.x
      rows[r + 1] = centre.y
      rows[r + 2] = centre.z
      rows[r + 3] = size
      rows[r + 4] = at(YAW) % TURN
      for (let n = 5; n < 8; n++) rows[r + n] = at(PITCH + n - 5)
      for (let n = 8; n < 12; n++) rows[r + n] = at(n - 1)
      rows[r + 8] = rows[r + 8]! % TURN
      // The side fins also drive slower ripples, which take ten turns to come round.
      rows[r + 10] = rows[r + 10]! % (TURN * 10)
      rows[r + 12] = looks[shoals.look[i]!]!
      rows[r + 13] = shoals.quirk[i]!
      rows[r + 14] = at(11)
      rows[r + 15] = kind.supple
    }
    for (const s of swarms) s.commit()
    this.thin.visible = swarms[0].count > 0
  }
}

const TURN = 2 * Math.PI

/** Fish come and go at the edge of sight by growing and shrinking. */
function edge(at: Vector3, focus: Vector3, radius: number): number {
  const d = Math.hypot(at.x - focus.x, at.z - focus.z)
  const t = Math.min(1, Math.max(0, (radius - d) / FADE))
  return t * t * (3 - 2 * t)
}

/** The pictures as layers of one texture, unpacked one at a time so that no frame stalls. */
async function stack(pack: Pack<FishPack>): Promise<DataArrayTexture> {
  const { size: [wide, high], pictures } = pack.head
  const area = wide * high * 4
  const data = new Uint8Array(area * pictures.length)
  const context = new OffscreenCanvas(wide, high * 2).getContext('2d', { willReadFrequently: true })!
  for (const [n, at] of pictures.entries()) {
    const bitmap = await picture(pack.bytes(at))
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    // Colour lies above, cover below.
    const both = context.getImageData(0, 0, wide, high * 2).data
    for (let a = 0; a < area; a += 4) both[a + 3] = both[area + a]!
    data.set(both.subarray(0, area), n * area)
    await new Promise((done) => setTimeout(done))
  }
  const texture = new DataArrayTexture(data, wide, high, pictures.length)
  texture.format = RGBAFormat
  texture.type = UnsignedByteType
  texture.colorSpace = SRGBColorSpace
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
