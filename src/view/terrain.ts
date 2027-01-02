import { phone } from '../input/device'
import {
  Box3,
  DoubleSide,
  BufferAttribute,
  Frustum,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshLambertNodeMaterial,
  type Camera,
  type Node,
  type Texture,
} from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  clamp,
  float,
  Fn,
  fract,
  If,
  length,
  max,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  property,
  select,
  smoothstep,
  sqrt,
  sin,
  cos,
  texture,
  transformNormalToView,
  vec2,
  vec3,
} from 'three/tsl'
import type { Area, SiteInfo } from '../site/site'
import type { Ground } from './ground'
import type { Streets } from './shore/streets'
import { TextureLayers } from './layers'
import { joints, kindOf, layers, shoreline } from './shore/cliff'
import { weathered } from './lake/granite'
import { lamplight } from './shore/town'
import { snowfield } from './polar/snow'
import { planOf } from '../site/sealife'
import type { Daylight } from './water/sun'

const QUADS = 32
const LEAF = 4
/** Nodes smaller than this level share the height range of the one they lie in. */
const BOUNDED = 2
const MAX_PATCHES = 1500
/** As far as a cliff is pushed in or out of the survey, in metres. */
const PUSHED = 1.6

interface Level {
  min: Float32Array
  max: Float32Array
}

/** Patches drawn together. */
class Sheet {
  readonly mesh: Mesh
  private readonly patches = new InstancedBufferAttribute(new Float32Array(MAX_PATCHES * 4), 4)
  private readonly geometry = new InstancedBufferGeometry()
  private count = 0

  constructor(position: BufferAttribute, index: BufferAttribute, material: MeshLambertNodeMaterial) {
    this.geometry.setAttribute('position', position)
    this.geometry.setAttribute('patch_', this.patches)
    this.geometry.setIndex(index)
    this.mesh = new Mesh(this.geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }

  clear(): void {
    this.count = 0
  }

  add(x: number, z: number, size: number, reach: number): void {
    if (this.count < MAX_PATCHES) this.patches.setXYZW(this.count++, x, z, size, reach)
  }

  commit(): void {
    this.geometry.instanceCount = this.count
    this.patches.clearUpdateRanges()
    if (!this.count) return
    this.patches.addUpdateRange(0, this.count * 4)
    this.patches.needsUpdate = true
  }
}

/**
 * One grid patch, drawn once per quadtree node. Each vertex slides onto the next coarser grid
 * before its node meets a coarser one, so there are no cracks and no visible switch.
 */
export class TerrainView {
  readonly mesh: Mesh
  private readonly open: Sheet
  /** The patches near a cave, or where a pool and its deck take the place of the ground. */
  private readonly cut?: Sheet
  private readonly paved?: Area
  /** Settles once the ground's pictures are loaded. */
  readonly ready: Promise<unknown>
  /** Nodes split when closer than this many times their own size. Must stay above 1.6. */
  private reach = 2.6
  private readonly levels: Level[] = []
  /** Enough for the survey and the land that sinks away past it. */
  private readonly top: number
  private readonly originX: number
  private readonly originZ: number
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly box = new Box3()

  constructor(
    private readonly ground: Ground,
    noise: Texture,
    info: Pick<SiteInfo, 'land' | 'bounds' | 'reef' | 'waters' | 'pool' | 'polar' | 'frost'>,
    light: Daylight,
    private readonly fallback: boolean,
    tide: Tidemarks,
  ) {
    const { x, z, width, height, cell } = ground.extent
    this.top = Math.ceil(Math.log2((Math.max(width, height) * cell + 1800) / LEAF))
    const half = (LEAF * 2 ** this.top) / 2
    this.originX = x + Math.round((width * cell) / 2) - half
    this.originZ = z + Math.round((height * cell) / 2) - half
    this.bound()

    const side = QUADS + 1
    const position = new Float32Array(side * side * 3)
    const index: number[] = []
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const a = j * side + i
        position.set([i, 0, j], a * 3)
        if (i < QUADS && j < QUADS) index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1)
      }
    }
    const points = new BufferAttribute(position, 3)
    const order = new BufferAttribute(new Uint16Array(index), 1)
    const maps = new Surfaces(fallback, info.land.pictures)
    this.ready = Promise.all([maps.colours.ready, maps.relief.ready])
    this.open = new Sheet(points, order, createMaterial(ground, noise, info, maps, light, fallback, tide))
    this.mesh = this.open.mesh
    this.paved = info.pool?.paved
    if (ground.site.caves || this.paved) {
      this.cut = new Sheet(points, order, createMaterial(ground, noise, info, maps, light, fallback, tide, true))
      this.mesh.add(this.cut.mesh)
    }
  }

  setDetail(reach: number): void {
    this.reach = Math.max(1.7, reach * (this.fallback ? 0.67 : 0.84))
  }

  update(camera: Camera): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth)
    const eye = camera.matrixWorld.elements
    this.open.clear()
    this.cut?.clear()
    this.visit(this.top, 0, 0, eye[12]!, eye[13]!, eye[14]!)
    this.open.commit()
    this.cut?.commit()
  }

  private hollowed(x: number, z: number, size: number): boolean {
    const { paved } = this
    if (paved) return x < paved.east && x + size > paved.west && z < paved.south && z + size > paved.north
    const box = this.ground.site.caves?.box
    return !!box && x < box.x + box.width * box.cell && x + size > box.x && z < box.z + box.height * box.cell && z + size > box.z
  }

  private visit(level: number, i: number, j: number, ex: number, ey: number, ez: number): void {
    const size = LEAF * 2 ** level
    const x = this.originX + i * size
    const z = this.originZ + j * size
    const held = Math.max(0, BOUNDED - level)
    const { min, max } = this.levels[Math.max(0, level - BOUNDED)]!
    const a = (j >> held) * 2 ** (this.top - Math.max(level, BOUNDED)) + (i >> held)
    this.box.min.set(x - PUSHED, min[a]! - 0.9, z - PUSHED)
    this.box.max.set(x + size + PUSHED, max[a]! + 0.9, z + size + PUSHED)
    if (!this.frustum.intersectsBox(this.box)) return
    // The shader morphs by the same measure: distance to the point at sea level.
    const dx = Math.max(x - ex, 0, ex - x - size)
    const dz = Math.max(z - ez, 0, ez - z - size)
    if (level > 0 && Math.hypot(dx, ey, dz) < this.reach * size) {
      // The nearest first, which hides much of the rest.
      const near = Number(ex > x + size / 2) + 2 * Number(ez > z + size / 2)
      for (let k = 0; k < 4; k++) {
        const c = near ^ k
        this.visit(level - 1, i * 2 + (c & 1), j * 2 + (c >> 1), ex, ey, ez)
      }
    } else (this.cut && this.hollowed(x, z, size) ? this.cut : this.open).add(x, z, size, this.reach)
  }

  /** Lowest and highest ground in every node, for culling. */
  private bound(): void {
    const { ground, originX, originZ } = this
    const { site, extent } = ground
    const size = LEAF * 2 ** BOUNDED
    let across = 2 ** (this.top - BOUNDED)
    let min = new Float32Array(across * across).fill(Infinity)
    let max = new Float32Array(across * across).fill(-Infinity)
    let highest = 0
    const land = site.caves?.land ?? site
    for (const { grid, heights } of site.far ? [land, site.far] : [land]) {
      for (let v = 0, a = 0; v < grid.height; v++) {
        const z = (grid.z + v * grid.cell - originZ) / size
        for (let u = 0; u < grid.width; u++, a++) {
          const h = heights[a]!
          highest = Math.max(highest, h)
          const x = (grid.x + u * grid.cell - originX) / size
          const reach = grid.cell / size
          // A height also shapes the cells either side of it.
          for (let j = Math.floor(z - reach); j <= z + reach; j++) {
            for (let i = Math.floor(x - reach); i <= x + reach; i++) {
              const b = j * across + i
              if (h < min[b]!) min[b] = h
              if (h > max[b]!) max[b] = h
            }
          }
        }
      }
    }
    for (let j = 0; j < across; j++) {
      for (let i = 0; i < across; i++) {
        const x = originX + i * size
        const z = originZ + j * size
        const { x: west, z: north, cell, width, height } = extent
        if (x >= west && z >= north && x + size < west + (width - 1) * cell && z + size < north + (height - 1) * cell) continue
        min[j * across + i] = Math.min(extent.base, -60)
        max[j * across + i] = highest
      }
    }
    this.levels.push({ min, max })
    while (across > 1) {
      const below = { min, max, across }
      across /= 2
      min = new Float32Array(across * across).fill(Infinity)
      max = new Float32Array(across * across).fill(-Infinity)
      for (let j = 0; j < below.across; j++) {
        for (let i = 0; i < below.across; i++) {
          const a = (j >> 1) * across + (i >> 1)
          min[a] = Math.min(min[a]!, below.min[j * below.across + i]!)
          max[a] = Math.max(max[a]!, below.max[j * below.across + i]!)
        }
      }
      this.levels.push({ min, max })
    }
  }
}

/** Heights of the sea, and of the line up to which it left the shore wet. */
type Tidemarks = Record<'level' | 'damp', Node<'float'>>
/** Tint of hard ground under water in its hollows and on its rises, and how bright the rubble is. */
const FILM = {
  warm: { low: [0.26, 0.49, 0.34], high: [1.1, 1.04, 0.91], rubble: 1.39 },
  cold: { low: [0.24, 0.27, 0.13], high: [0.78, 0.56, 0.42], rubble: 0.72 },
  granite: { low: [0.72, 0.66, 0.46], high: [1.2, 1.15, 1.02], rubble: 1.15 },
} as const

type Written<T extends 'vec3'> = Node<T> & { assign(v: Node<T>): void }

const tint = (colour: readonly [number, number, number] = [1, 1, 1]) => vec3(...colour).toVar()

function createMaterial(
  ground: Ground,
  noise: Texture,
  { land: look, bounds, reef: { growth }, waters, pool, polar: surveyed, frost }: Pick<SiteInfo, 'land' | 'bounds' | 'reef' | 'waters' | 'pool' | 'polar' | 'frost'>,
  maps: Surfaces,
  light: Daylight,
  fallback: boolean,
  tide: Tidemarks,
  /** Leaves room for the caves. Only for patches near one: cutting holes stops the card from skipping what is hidden. */
  caves = false,
): MeshLambertNodeMaterial {
  const polar = surveyed ?? (frost && planOf(frost))
  const inland = !!waters?.body && waters.body !== 'sea'
  const boulders = growth === 'granite' && !polar
  const kind = kindOf({ land: look, reef: { growth } as SiteInfo['reef'], ...(waters && { waters }), ...(polar && { polar }) })
  const film = FILM[growth === 'none' ? 'granite' : growth ?? 'warm']
  const material = new MeshLambertNodeMaterial()
  if (fallback) ground.detail.anisotropy = 1
  const node = attribute('patch_', 'vec4') as unknown as Node<'vec4'>
  const grid = positionGeometry.xz
  const flat = node.xy.add(grid.mul(node.z.div(QUADS)))
  const away = length(vec3(flat.x.sub(cameraPosition.x), cameraPosition.y, flat.y.sub(cameraPosition.z)))
  const reach = node.w
  const morph = clamp(away.div(node.z).sub(reach.add(1.5)).div(reach.sub(1.5)), 0, 1)
  const snapped = grid.sub(fract(grid.mul(0.5)).mul(2).mul(morph))
  const xz = node.xy.add(snapped.mul(node.z.div(QUADS))).toVar()
  const h = (caves && !pool ? ground.land(xz) : ground.height(xz)).toVar()
  const survey = ground.sampleDetail(xz).toVar()
  const broken = survey.b
  const relief = texture(noise, xz.div(5)).b.sub(0.5)
  const amplitude = smoothstep(1.4, 3, h.negate()).mul(broken).mul(0.19).add(0.03)
  // Ground people can reach is drawn where they stand on it.
  const upland = smoothstep(bounds.maxLandHeight + 0.1, bounds.maxLandHeight + 5, h)
  const beds = sin(h.mul(5).add(xz.x.mul(0.36))).mul(0.095)
  const gully = texture(noise, xz.div(49)).b.sub(0.5).mul(0.76)
  const surfaceHeight = h.add(relief.mul(amplitude)).add(upland.mul(beds.add(gully)))
  // Ledges and buttresses, where nobody can climb to find the rock elsewhere than it is.
  const outward = survey.rg.mul(255).sub(128).div(127).toVar()
  const sheer = smoothstep(0.5, 0.82, length(outward)).mul(upland)
  const box = ground.site.caves?.box
  // Firefox refuses to work out a blend of plain numbers, so without a box there is none.
  const aside = box ? smoothstep(1, 12, max(xz.x.sub(box.x + box.width * box.cell), float(box.x).sub(xz.x), xz.y.sub(box.z + box.height * box.cell), float(box.z).sub(xz.y))) : float(1)
  const ledge = texture(noise, vec2(xz.x.add(xz.y).div(260), h.div(67))).b.add(texture(noise, xz.div(139)).b).sub(1)
  const moved = xz.add(outward.mul(ledge.mul(4.4).clamp(-PUSHED, PUSHED)).mul(sheer).mul(aside))
  material.positionNode = vec3(moved.x, surfaceHeight, moved.y)

  const p = positionWorld.xz
  const y = positionWorld.y
  if (caves && pool) {
    const { west, east, north, south } = pool.paved
    material.maskNode = p.x.lessThan(west).or(p.x.greaterThan(east)).or(p.y.lessThan(north)).or(p.y.greaterThan(south)) as never
  } else if (caves) {
    // The rock of a cave is drawn by itself, and shows through the gap this leaves.
    const hollow = ground.hollow(p).toVar()
    material.side = DoubleSide
    material.maskNode = hollow.x.lessThan(ground.site.caves!.deep ? 0.3 : 0.1).or(y.greaterThan(hollow.y)) as never
  }
  /** Filled in with the colour, which comes first. */
  const lie = property('vec3', 'lie') as unknown as Written<'vec3'>
  const lamps = property('vec3', 'lamps') as unknown as Written<'vec3'>
  // Each kind of ground is looked up only where some of it shows, since its pictures are most of the work.
  material.colorNode = Fn(() => {
    const baked = ground.sampleDetail(p).toVar()
    const tilt = baked.rg.mul(255).sub(128).div(127).toVar()
    const up = sqrt(clamp(float(1).sub(tilt.dot(tilt)), 0.01, 1)).toVar()
    const fine = texture(noise, p.div(5)).toVar()
    // On a wall, looked up as if it leant, so that nothing is drawn out down it.
    const wall = smoothstep(0.72, 0.5, up).toVar()
    const facing = select(tilt.x.abs().greaterThan(tilt.y.abs()), vec2(tilt.x.sign(), 0), vec2(0, tilt.y.sign()))
    const leant = p.sub(facing.mul(y)).toVar()
    If(wall.greaterThan(0), () => {
      fine.assign(mix(fine, texture(noise, leant.div(5)), wall))
    })
    const broad = texture(noise, p.div(77)).toVar()
    const grain = fine.b.add(broad.a).sub(1).toVar()
    const steep = float(1).sub(smoothstep(0.61, 0.92, up.add(grain.mul(0.2)))).toVar()
    const above = y.sub(tide.damp).toVar()
    const wet = float(1).sub(smoothstep(0.05, 0.58, above.add(grain.mul(0.32)))).toVar()
    const submerged = smoothstep(0.04, 0.7, tide.level.sub(y)).toVar()
    const away = length(positionWorld.sub(cameraPosition)).toVar()
    const warp = broad.ba.sub(0.5).mul(0.52).toVar()
    const uv = p.add(warp).toVar()
    const swash = wet.mul(float(1).sub(submerged)).mul(0.8).add(0.12).toVar()
    const damp = () => {
      const { rgb } = maps.surface('coast_sand_01', vec2(uv.y, uv.x.negate()).div(1.65), 128, false)
      return polar ? vec3(0.62, 0.68, 0.76).mul(rgb.dot(vec3(0.3, 0.59, 0.11)).mul(0.75)) : rgb
    }
    const sea = smoothstep(-0.12, 0.42, y.negate().add(grain.mul(0.21))).toVar()

    const bottom = vec3(0).toVar()
    const bedNormal = vec2(0).toVar()
    If(sea.greaterThan(0), () => {
      const rough = smoothstep(
        0.28,
        0.68,
        baked.b
          .add(grain.mul(0.46))
          .add(baked.a.sub(0.5).mul(0.4))
          .sub(smoothstep(7, 16, y.negate()).mul(0.17)),
      ).toVar()
      If(rough.lessThan(1), () => {
        const sand = maps.surface('sand_01', uv.div(2.6), 113)
        const phase = p.x.mul(14).add(p.y.mul(21)).add(fine.a.mul(3)).add(broad.b.mul(17)).toVar()
        const ripples = submerged.mul(float(1).sub(smoothstep(4, 17, away))).mul(broad.a).toVar()
        bottom.assign(
          mix(sand.rgb.mul(vec3(1.53, 1.65, 2.15)), damp().mul(1.32), swash)
            .mul(float(1).add(submerged.mul(0.22)).add(sin(phase).mul(ripples).mul(0.14)))
            .mul(tint(look.sand)),
        )
        bedNormal.assign(
          sand.xy
            .mul(float(1).sub(swash.mul(0.77)))
            .mul(0.48)
            .add(vec2(0.12, 0.19).mul(cos(phase)).mul(ripples)),
        )
      })
      If(rough.greaterThan(0), () => {
        const reef = maps.surface('coral_ground_02', uv.div(2.9), 122)
        const rubble = maps.surface('coral_gravel', uv.div(1.34), 115, !fallback)
        const gravel = smoothstep(0.21, 0.49, fine.a.mul(0.65).add(broad.b.mul(0.35)).sub(rough.mul(0.26))).toVar()
        const turf = mix(
          vec3(...film.low),
          vec3(...film.high),
          smoothstep(0.32, 0.71, broad.b.add(grain.mul(0.48))),
        )
        bottom.assign(mix(bottom, mix(reef.rgb.mul(turf), rubble.rgb.mul(film.rubble), gravel), rough))
        bedNormal.assign(mix(bedNormal, mix(reef.xy, rubble.xy, gravel), rough))
      })
      for (const m of ground.reef.meadows ?? []) {
        const edge = length(p.sub(vec2(m.x, m.z))).add(broad.b.sub(0.5).mul(28)).add(fine.a.sub(0.5).mul(4))
        const density = broad.b.mul(0.55).add(fine.b.mul(0.45)).add(grain.mul(0.12))
        const grown = smoothstep(m.radius - 7, m.radius + 5, edge).oneMinus().mul(smoothstep(0.17, 0.71, density))
        bottom.assign(mix(bottom, bottom.mul(vec3(0.17, 0.33, 0.15)), grown))
      }
    })

    const land = vec3(0).toVar()
    const snowed = float(0).toVar()
    const landNormal = vec2(0).toVar()
    const carved = float(0).toVar()
    lamps.assign(vec3(0))
    If(sea.lessThan(1), () => {
      // Round outcrops of granite are bare on top as well.
      const dome = boulders ? smoothstep(0.54, 0.66, baked.a.add(grain.mul(0.16))) : float(0)
      const rock = clamp(steep.add(smoothstep(0.45, 0.85, baked.b.add(grain.mul(0.32)))).add(dome), 0, 1).toVar()
      // In a wet valley everything but sheer rock is overgrown.
      const bare = look.lush ? mix(steep, float(1).sub(smoothstep(0.3, 0.62, up.add(grain.mul(0.5)))), float(look.lush)) : steep
      const grass = smoothstep(...look.grass, y.add(grain.mul(2))).mul(float(1).sub(bare)).mul(dome.oneMinus()).toVar()
      const { rain } = light
      If(max(rock, grass).lessThan(1), () => {
        const dry = maps.surface('dense_sand', uv.div(1.85), 128, !fallback)
        const prints = maps.relief.at('tracks', p.add(warp.mul(0.38)).div(9.65)).toVar()
        const debris = maps.relief.at('wrack', p.div(6.4)).mul(inland || polar ? 0 : 1).toVar()
        const trail = smoothstep(0.32, 0.91, above).mul(float(1).sub(smoothstep(7, 16, away))).toVar()
        const strand = float(1).sub(smoothstep(0.04, 0.23, above.add(grain.mul(0.38)).sub(0.46).abs()))
        const breeze = sin(p.x.mul(18).sub(p.y.mul(13)).add(fine.a.mul(3)).add(broad.b.mul(21)))
          .mul(trail)
          .mul(0.045)
          .toVar()
        const cream = dry.rgb
          .mul(vec3(1.98, 2.12, 2.28))
          .mul(mix(float(1), prints.b.mul(1.8).sub(0.8).add(breeze), trail))
        const dampness = wet.add(rain.mul(wet.oneMinus()).mul(grain.mul(0.3).add(0.42))).toVar()
        const beach = mix(
          mix(mix(cream, damp().mul(vec3(1.51, 1.43, 1.39)), dampness), vec3(0.95, 0.78, 0.61), debris.r),
          vec3(0.088, 0.068, 0.024),
          debris.g.mul(strand),
        )
        land.assign(beach.mul(tint(look.sand)).mul(rain.mul(-0.1).add(1)))
        landNormal.assign(
          dry.xy
            .mul(0.36)
            .add(prints.rg.sub(0.5).mul(trail).mul(1.65).add(vec2(breeze, breeze.negate())))
            .mul(float(1).sub(dampness.mul(0.78))),
        )
      })
      If(rock.greaterThan(0).and(grass.lessThan(1)), () => {
        const cliff = maps.surface('rock_face_03', uv.div(boulders ? 1.1 : 4.8), 128, !fallback)
        const beds = layers(positionWorld, broad, noise, kind)
        const erosion = smoothstep(0.35, 0.8, broad.a.add(grain.mul(0.16)))
        const face = cliff.rgb.toVar()
        const bump = cliff.xy.toVar()
        const eastward = smoothstep(0.42, 0.58, tilt.x.abs().div(tilt.x.abs().add(tilt.y.abs()).add(0.001))).toVar()
        /** Along the wall and up it. */
        const wallAt = vec2(mix(p.x, p.y, eastward.round()), y).toVar()
        If(steep.greaterThan(0), () => {
          const fractures = warp.mul(2.5).add(fine.ba.mul(0.085)).toVar()
          const near = mix(
            maps.colours.at('rock_face_03', vec2(p.x, y).add(fractures).div(boulders ? 1.1 : 6.7)).rgb,
            maps.colours.at('rock_face_03', vec2(p.y, y).add(fractures).div(boulders ? 1.2 : 8.1)).rgb,
            eastward,
          )
          // The same rock again, turned and five times as large, so that no patch of it is seen twice.
          const large = maps.colours.at('rock_face_03', vec2(y.sub(wallAt.x.mul(0.31)), wallAt.x.add(y.mul(0.31))).div(37)).rgb
          const split = joints(wallAt.x, y, broad, noise, away)
          face.assign(mix(face, near.mul(large.dot(vec3(0.3, 0.59, 0.11)).mul(1.9).add(0.64)).mul(split.shade), steep))
          const relief = fallback ? vec2(0) : maps.relief.at('rock_face_03_n', wallAt.add(fractures).div(boulders ? 1.1 : 7.4)).rg.sub(0.502).mul(1.5)
          const sideways = relief.x.add(split.slope)
          bump.assign(mix(bump, vec2(sideways.mul(eastward.oneMinus()), sideways.mul(eastward).negate()), steep))
          carved.assign(relief.y.add(beds.ledge).mul(steep))
        })
        // The same stone as the loose boulders that lie on it.
        const tuff = boulders ? weathered(mix(face, vec3(0.325, 0.28, 0.23), 0.34), up, broad.b) : face
          .mul(vec3(1.27, 1.63, 2.03))
          .mul(mix(vec3(1), beds.shade, steep.mul(0.75).add(0.25)))
          .mul(erosion.mul(0.48).add(0.78))
          .mul(tint(look.rock))
        const dark = look.lava ? tuff.mul(mix(vec3(0.27, 0.27, 0.29).toVar(), vec3(1 - 0.5 * look.lush).toVar(), smoothstep(look.lava * 0.7, look.lava * 1.25, y.add(grain.mul(3))))) : tuff
        const soaked = dark.mul(mix(vec3(1), look.lava ? vec3(0.5, 0.54, 0.6) : inland ? vec3(0.78, 0.76, 0.72) : vec3(0.5, 0.52, 0.55), wet))
        const marked = shoreline(soaked, y, mix(p, wallAt, steep), fine, broad, noise, kind, away)
        land.assign(mix(land, marked, rock))
        landNormal.assign(mix(landNormal, bump, rock))
      })
      If(grass.greaterThan(0), () => {
        const meadow = maps.colours.at('withered_grass', uv.div(3.3)).rgb.toVar()
        If(wall.greaterThan(0), () => {
          meadow.assign(mix(meadow, maps.colours.at('withered_grass', leant.add(warp).div(3.3)).rgb, wall))
        })
        // Turned and stretched against `broad`, so that cover never repeats when seen from high above.
        const vast = texture(noise, vec2(p.x.mul(0.83).add(p.y.mul(0.56)), p.y.mul(0.83).sub(p.x.mul(0.56))).div(337)).toVar()
        const moss = look.lush * 0.85
        const pale = [0.96, 1.03, 0.83].map((v, i) => v + ([0.3, 0.55, 0.17][i]! - v) * moss) as [number, number, number]
        const low = look.litter ? vec3(...look.litter[0]) : vec3(0.26, 0.47, 0.18).mul(1 - 0.4 * look.lush)
        const scrub = meadow.mul(
          mix(low, vec3(...(look.litter?.[1] ?? pale)), smoothstep(0.33, 0.63, broad.a.mul(0.36).add(vast.a.mul(0.37)).add(vast.b.mul(0.27)).add(grain.mul(0.31)))),
        )
        land.assign(mix(land, scrub, grass))
        landNormal.assign(mix(landNormal, fine.rg.sub(0.5).mul(0.58), grass))
      })
      if (polar) {
        const s = snowfield(polar, look.snow?.from ?? 1, { p, y, up, tilt, fine, broad, grain, baked, away, noise })
        snowed.assign(s.cover)
        land.assign(mix(land, s.colour, s.cover))
        landNormal.assign(mix(landNormal, s.bump, s.cover))
      }
      if (ground.streets) {
        const laid = pave(ground.streets, p, steep.max(smoothstep(look.grass[0] * 0.65, look.grass[0] * 0.5, y)), fine, broad, land)
        land.assign(laid.colour)
        landNormal.mulAssign(laid.hard.oneMinus())
        lamps.assign(land.mul(lamplight(light)).mul(laid.lamps).mul(sea.oneMinus()).mul(0.9))
      }
    })

    const bump = mix(landNormal, bedNormal, sea).toVar()
    lie.assign(vec3(tilt.x.add(bump.x), up.add(carved.mul(sea.oneMinus())), tilt.y.sub(bump.y)))
    // Snow throws light into its own hollows.
    const relief = baked.a.mul(0.76).add(0.59).mul(grain.mul(0.36).add(1))
    return mix(land, bottom, sea).mul(polar ? mix(relief, float(1), snowed.mul(0.93).mul(sea.oneMinus())) : relief)
  })()
  material.normalNode = transformNormalToView(normalize(lie))
  if (ground.streets) material.emissiveNode = lamps
  return material
}

/** Streets, pavements, paths, lawns and gardens over what would be there without them. `steep` is 1 where no garden would hold. */
function pave(streets: Streets, p: Node<'vec2'>, steep: Node<'float'>, fine: Node<'vec4'>, broad: Node<'vec4'>, wild: Node<'vec3'>) {
  const at = streets.at(p).toVar()
  const grain = fine.b.mul(0.5).add(0.75)
  const level = smoothstep(0.55, 0.15, steep).toVar()
  const garden = smoothstep(-7.6, -3.5, at.z).mul(0.85).mul(level)
  const plot = mix(vec3(0.085, 0.125, 0.045), vec3(0.34, 0.31, 0.26), smoothstep(0.5, 0.62, broad.a.add(fine.a.mul(0.16)).sub(0.08)))
  const lawn = mix(vec3(0.075, 0.15, 0.03), vec3(0.13, 0.19, 0.05), broad.b)
  const green = mix(mix(wild, plot.mul(grain), garden), lawn.mul(grain), smoothstep(-0.3, 0.3, at.z.add(fine.a.sub(0.5))).mul(level))
  const walked = smoothstep(-0.25, 0.25, at.y).max(smoothstep(-2.1, -1.8, at.x)).mul(level.mul(0.6).add(0.4)).toVar()
  const concrete = vec3(0.36, 0.345, 0.315).mul(grain)
  const driven = smoothstep(-0.12, 0.12, at.x).toVar()
  const kerb = smoothstep(0.45, 0.1, at.x.abs()).mul(0.35).oneMinus()
  const asphalt = vec3(0.085, 0.087, 0.092).mul(grain).mul(broad.a.mul(0.5).add(0.75))
  return { colour: mix(mix(green, concrete, walked), asphalt, driven).mul(kerb), hard: walked.max(driven).mul(0.85), lamps: at.w }
}

const COLOURS = [
  'sand_01',
  'coast_sand_01',
  'dense_sand',
  'coral_ground_02',
  'coral_gravel',
  'rock_face_03',
  'withered_grass',
]
const RELIEF = [
  'sand_01_n',
  'dense_sand_n',
  'coral_ground_02_n',
  'coral_gravel_n',
  'rock_face_03_n',
  'tracks',
  'wrack',
]

class Surfaces {
  readonly colours: TextureLayers
  readonly relief: TextureLayers

  constructor(fallback: boolean, files: Readonly<Record<string, string>> = {}) {
    const reliefs = Object.fromEntries(Object.entries(files).map(([a, b]) => [`${a}_n`, `${b}_n`]))
    this.colours = new TextureLayers(COLOURS, phone || fallback ? 1024 : 2048, true, fallback ? 1 : 2, files)
    this.relief = new TextureLayers(RELIEF, phone ? 512 : 1024, false, 1, reliefs)
  }

  surface(name: string, uv: Node<'vec2'>, neutral: number, normal = true) {
    return {
      rgb: this.colours.at(name, uv).rgb,
      xy: normal
        ? this.relief
            .at(name + '_n', uv)
            .rg.sub(neutral / 255)
            .mul(1.7)
        : vec2(0),
    }
  }
}
