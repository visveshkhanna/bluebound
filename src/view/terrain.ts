import {
  Box3,
  BufferAttribute,
  DynamicDrawUsage,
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
  fract,
  length,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  smoothstep,
  sqrt,
  sin,
  cos,
  texture,
  transformNormalToView,
  vec2,
  vec3,
} from 'three/tsl'
import type { Ground } from './ground'
import { TextureLayers } from './layers'

const QUADS = 32
const LEAF = 4
const LEVELS = 11
const MAX_PATCHES = 1500

interface Level {
  min: Float32Array
  max: Float32Array
}

/**
 * One grid patch, drawn once per quadtree node. Each vertex slides onto the next coarser grid
 * before its node meets a coarser one, so there are no cracks and no visible switch.
 */
export class TerrainView {
  readonly mesh: Mesh
  /** Settles once the ground's pictures are loaded. */
  readonly ready: Promise<unknown>
  /** Nodes split when closer than this many times their own size. Must stay above 1.6. */
  private reach = 2.6
  private readonly geometry = new InstancedBufferGeometry()
  private readonly patches = new InstancedBufferAttribute(new Float32Array(MAX_PATCHES * 4), 4)
  private readonly levels: Level[] = []
  private readonly originX: number
  private readonly originZ: number
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly box = new Box3()
  private count = 0

  constructor(
    private readonly ground: Ground,
    noise: Texture,
    private readonly fallback = false,
  ) {
    const { x, z, width, height, cell } = ground.site.grid
    const half = (LEAF * 2 ** (LEVELS - 1)) / 2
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
    this.patches.setUsage(DynamicDrawUsage)
    this.geometry.setAttribute('position', new BufferAttribute(position, 3))
    this.geometry.setAttribute('patch_', this.patches)
    this.geometry.setIndex(index)

    const maps = new Surfaces(fallback)
    this.ready = Promise.all([maps.colours.ready, maps.relief.ready])
    this.mesh = new Mesh(this.geometry, createMaterial(ground, noise, maps, fallback))
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }

  setDetail(reach: number): void {
    this.reach = Math.max(1.7, reach * (this.fallback ? 0.67 : 0.84))
  }

  update(camera: Camera): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth)
    const eye = camera.matrixWorld.elements
    this.count = 0
    this.visit(LEVELS - 1, 0, 0, eye[12]!, eye[13]!, eye[14]!)
    this.geometry.instanceCount = this.count
    this.patches.clearUpdateRanges()
    this.patches.addUpdateRange(0, this.count * 4)
    this.patches.needsUpdate = true
  }

  private visit(level: number, i: number, j: number, ex: number, ey: number, ez: number): void {
    const size = LEAF * 2 ** level
    const x = this.originX + i * size
    const z = this.originZ + j * size
    const across = 2 ** (LEVELS - 1 - level)
    const { min, max } = this.levels[level]!
    this.box.min.set(x, min[j * across + i]! - 0.9, z)
    this.box.max.set(x + size, max[j * across + i]! + 0.9, z + size)
    if (!this.frustum.intersectsBox(this.box)) return
    // The shader morphs by the same measure: distance to the point at sea level.
    const dx = Math.max(x - ex, 0, ex - x - size)
    const dz = Math.max(z - ez, 0, ez - z - size)
    if (level > 0 && Math.hypot(dx, ey, dz) < this.reach * size) {
      for (let c = 0; c < 4; c++) this.visit(level - 1, i * 2 + (c & 1), j * 2 + (c >> 1), ex, ey, ez)
    } else if (this.count < MAX_PATCHES) {
      this.patches.setXYZW(this.count++, x, z, size, this.reach)
    }
  }

  /** Lowest and highest ground in every node, for culling. */
  private bound(): void {
    let highest = 0
    for (const h of this.ground.site.heights) highest = Math.max(highest, h)
    for (let level = 0; level < LEVELS; level++) {
      const across = 2 ** (LEVELS - 1 - level)
      const min = new Float32Array(across * across).fill(Infinity)
      const max = new Float32Array(across * across).fill(-Infinity)
      const below = this.levels[level - 1]
      for (let j = 0; j < across; j++) {
        for (let i = 0; i < across; i++) {
          const a = j * across + i
          if (below) {
            for (let c = 0; c < 4; c++) {
              const b = (j * 2 + (c >> 1)) * across * 2 + i * 2 + (c & 1)
              min[a] = Math.min(min[a]!, below.min[b]!)
              max[a] = Math.max(max[a]!, below.max[b]!)
            }
            continue
          }
          const x = this.originX + i * LEAF
          const z = this.originZ + j * LEAF
          const g = this.ground.site.grid
          const inside = x >= g.x && z >= g.z && x + LEAF < g.x + g.width && z + LEAF < g.z + g.height
          if (!inside) {
            min[a] = Math.min(g.base, -60)
            max[a] = highest
            continue
          }
          for (let v = 0; v <= LEAF; v++) {
            for (let u = 0; u <= LEAF; u++) {
              const h = this.ground.heightAt(x + u, z + v)
              min[a] = Math.min(min[a]!, h)
              max[a] = Math.max(max[a]!, h)
            }
          }
        }
      }
      this.levels.push({ min, max })
    }
  }
}

function createMaterial(
  ground: Ground,
  noise: Texture,
  maps: Surfaces,
  fallback: boolean,
): MeshLambertNodeMaterial {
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
  const h = ground.height(xz).toVar()
  const broken = ground.sampleDetail(xz).b
  const relief = texture(noise, xz.div(5)).b.sub(0.5)
  const amplitude = smoothstep(1.4, 3, h.negate()).mul(broken).mul(0.19).add(0.03)
  const upland = smoothstep(4.1, 9, h)
  const beds = sin(h.mul(5).add(xz.x.mul(0.36))).mul(0.095)
  const gully = texture(noise, xz.div(49)).b.sub(0.5).mul(0.76)
  const surfaceHeight = h.add(relief.mul(amplitude)).add(upland.mul(beds.add(gully)))
  material.positionNode = vec3(xz.x, surfaceHeight, xz.y)

  const p = positionWorld.xz
  const y = positionWorld.y
  const baked = ground.sampleDetail(p).toVar()
  const tilt = baked.rg.mul(255).sub(128).div(127).toVar()
  const up = sqrt(clamp(float(1).sub(tilt.dot(tilt)), 0.01, 1)).toVar()
  const fine = texture(noise, p.div(5)).toVar()
  const broad = texture(noise, p.div(77)).toVar()
  // Turned and stretched against `broad`, so that cover never repeats when seen from high above.
  const vast = texture(noise, vec2(p.x.mul(0.83).add(p.y.mul(0.56)), p.y.mul(0.83).sub(p.x.mul(0.56))).div(337)).toVar()
  const grain = fine.b.add(broad.a).sub(1).toVar()
  const steep = float(1).sub(smoothstep(0.61, 0.92, up.add(grain.mul(0.2))))
  const wet = float(1).sub(smoothstep(0.05, 0.58, y.add(grain.mul(0.32))))
  const submerged = smoothstep(0.04, 0.7, y.negate())
  const rough = smoothstep(
    0.28,
    0.68,
    baked.b
      .add(grain.mul(0.46))
      .add(baked.a.sub(0.5).mul(0.4))
      .sub(smoothstep(7, 16, y.negate()).mul(0.17)),
  ).toVar()
  const rock = clamp(steep.add(smoothstep(0.45, 0.85, baked.b.add(grain.mul(0.32)))), 0, 1)
  const grass = smoothstep(2.9, 5.2, y.add(grain.mul(2))).mul(float(1).sub(steep))
  const warp = broad.ba.sub(0.5).mul(0.52)
  const uv = p.add(warp)
  const sand = maps.surface('sand_01', uv.div(2.6), 113)
  const damp = maps.surface('coast_sand_01', vec2(uv.y, uv.x.negate()).div(1.65), 128, false)
  const dry = maps.surface('dense_sand', uv.div(1.85), 128, !fallback)
  const prints = maps.relief.at('tracks', p.add(warp.mul(0.38)).div(9.65))
  const reef = maps.surface('coral_ground_02', uv.div(2.9), 122)
  const rubble = maps.surface('coral_gravel', uv.div(1.34), 115, !fallback)
  const cliff = maps.surface('rock_face_03', uv.div(4.8), 128, !fallback)
  const fractures = warp.mul(2.5).add(fine.ba.mul(0.085))
  const wall = mix(
    maps.colours.at('rock_face_03', vec2(p.x, y).add(fractures).div(6.7)).rgb,
    maps.colours.at('rock_face_03', vec2(p.y, y).add(fractures).div(8.1)).rgb,
    smoothstep(0.2, 0.75, tilt.x.abs()),
  )
  const meadow = maps.surface('withered_grass', uv.div(3.3), 128, false)
  const swash = wet.mul(float(1).sub(submerged)).mul(0.8).add(0.12)
  const phase = p.x.mul(14).add(p.y.mul(21)).add(fine.a.mul(3)).add(broad.b.mul(17))
  const ripples = submerged
    .mul(float(1).sub(smoothstep(4, 17, length(positionWorld.sub(cameraPosition)))))
    .mul(broad.a)
  const sandColour = mix(sand.rgb.mul(vec3(1.53, 1.65, 2.15)), damp.rgb.mul(1.32), swash).mul(
    float(1).add(submerged.mul(0.22)).add(sin(phase).mul(ripples).mul(0.14)),
  )
  const sandNormal = sand.xy
    .mul(float(1).sub(swash.mul(0.77)))
    .mul(0.48)
    .add(vec2(0.12, 0.19).mul(cos(phase)).mul(ripples))
  const gravel = smoothstep(0.21, 0.49, fine.a.mul(0.65).add(broad.b.mul(0.35)).sub(rough.mul(0.26)))
  const turf = mix(
    vec3(0.26, 0.49, 0.34),
    vec3(1.1, 1.04, 0.91),
    smoothstep(0.32, 0.71, broad.b.add(grain.mul(0.48))),
  )
  const bottom = mix(sandColour, mix(reef.rgb.mul(turf), rubble.rgb.mul(1.39), gravel), rough)
  const bedNormal = mix(sandNormal, mix(reef.xy, rubble.xy, gravel), rough)
  const strata = y.mul(9.4).add(p.x.mul(0.53)).add(p.y.mul(0.16)).add(broad.b.mul(6)).add(fine.a)
  const bedsLight = sin(strata)
    .mul(0.12)
    .add(sin(strata.mul(0.39)).mul(0.09))
  const erosion = smoothstep(0.35, 0.8, broad.a.add(grain.mul(0.16)))
  const tuff = mix(cliff.rgb, wall, steep)
    .mul(vec3(1.27, 1.63, 2.03))
    .mul(bedsLight.add(1))
    .mul(erosion.mul(0.48).add(0.78))
  const lava = tuff.mul(mix(vec3(1), vec3(0.12, 0.15, 0.2), wet))
  const scrub = meadow.rgb.mul(
    mix(vec3(0.26, 0.47, 0.18), vec3(0.96, 1.03, 0.83), smoothstep(0.33, 0.63, broad.a.mul(0.36).add(vast.a.mul(0.37)).add(vast.b.mul(0.27)).add(grain.mul(0.31)))),
  )
  const trail = smoothstep(0.32, 0.91, y).mul(
    float(1).sub(smoothstep(7, 16, length(positionWorld.sub(cameraPosition)))),
  )
  const debris = maps.relief.at('wrack', p.div(6.4))
  const strand = float(1).sub(smoothstep(0.04, 0.23, y.add(grain.mul(0.38)).sub(0.46).abs()))
  const breeze = sin(p.x.mul(18).sub(p.y.mul(13)).add(fine.a.mul(3)).add(broad.b.mul(21)))
    .mul(trail)
    .mul(0.045)
  const cream = dry.rgb
    .mul(vec3(1.98, 2.12, 2.28))
    .mul(mix(float(1), prints.b.mul(1.8).sub(0.8).add(breeze), trail))
  const beach = mix(
    mix(mix(cream, damp.rgb.mul(vec3(1.51, 1.43, 1.39)), wet), vec3(0.95, 0.78, 0.61), debris.r),
    vec3(0.088, 0.068, 0.024),
    debris.g.mul(strand),
  )
  const beachNormal = dry.xy
    .mul(0.36)
    .add(prints.rg.sub(0.5).mul(trail).mul(1.65).add(vec2(breeze, breeze.negate())))
    .mul(float(1).sub(wet.mul(0.78)))
  const land = mix(mix(beach, lava, rock), scrub, grass)
  const landNormal = mix(
    mix(beachNormal, cliff.xy.add(vec2(0, bedsLight)), rock),
    fine.rg.sub(0.5).mul(0.58),
    grass,
  )
  const sea = smoothstep(-0.12, 0.42, y.negate().add(grain.mul(0.21)))
  const bump = mix(landNormal, bedNormal, sea)
  material.normalNode = transformNormalToView(normalize(vec3(tilt.x.add(bump.x), up, tilt.y.sub(bump.y))))
  material.colorNode = mix(land, bottom, sea).mul(baked.a.mul(0.76).add(0.59)).mul(grain.mul(0.36).add(1))
  return material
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

  constructor(fallback: boolean) {
    this.colours = new TextureLayers(COLOURS, fallback ? 1024 : 2048, true, fallback ? 1 : 2)
    this.relief = new TextureLayers(RELIEF, 1024, false, 1)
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
