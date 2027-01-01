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
  texture,
  transformNormalToView,
  vec2,
  vec3,
} from 'three/tsl'
import type { Ground } from './ground'

const QUADS = 32
const LEAF = 16
const LEVELS = 9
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

    this.mesh = new Mesh(this.geometry, createMaterial(ground, noise))
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }

  setDetail(reach: number): void {
    this.reach = Math.max(1.7, reach)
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
    this.box.min.set(x, min[j * across + i]!, z)
    this.box.max.set(x + size, max[j * across + i]!, z + size)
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
          const stride = inside ? 1 : LEAF
          for (let v = 0; v <= LEAF; v += stride) {
            for (let u = 0; u <= LEAF; u += stride) {
              const h = this.ground.heightAt(x + u, z + v)
              min[a] = Math.min(min[a]!, h)
              max[a] = Math.max(max[a]!, h)
            }
          }
          if (!inside) {
            min[a]! -= 8
            max[a]! += 8
          }
        }
      }
      this.levels.push({ min, max })
    }
  }
}

function createMaterial(ground: Ground, noise: Texture): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial()
  const node = attribute('patch_', 'vec4') as unknown as Node<'vec4'>
  const grid = positionGeometry.xz
  const flat = node.xy.add(grid.mul(node.z.div(QUADS)))
  const away = length(vec3(flat.x.sub(cameraPosition.x), cameraPosition.y, flat.y.sub(cameraPosition.z)))
  const reach = node.w
  const morph = clamp(away.div(node.z).sub(reach.add(1.5)).div(reach.sub(1.5)), 0, 1)
  const snapped = grid.sub(fract(grid.mul(0.5)).mul(2).mul(morph))
  const xz = node.xy.add(snapped.mul(node.z.div(QUADS))).toVar()
  material.positionNode = vec3(xz.x, ground.height(xz), xz.y)

  const baked = ground.sampleDetail(positionWorld.xz).toVar()
  const tilt = baked.rg.mul(255).sub(128).div(127).toVar()
  const upward = sqrt(clamp(float(1).sub(tilt.dot(tilt)), 0.01, 1)).toVar()

  const close = texture(noise, positionWorld.xz.div(0.9)).b.sub(0.5)
  const fine = texture(noise, positionWorld.xz.div(7))
  const broad = texture(noise, positionWorld.xz.div(83))
  // A second, skewed scale keeps the tile from repeating across the hills.
  const wide = texture(noise, vec2(positionWorld.x.add(positionWorld.z.mul(0.6)), positionWorld.z.sub(positionWorld.x.mul(0.6))).div(347))
  const grain = fine.b.sub(0.5).add(broad.a.sub(0.5)).toVar()
  const y = positionWorld.y.toVar()
  const edge = y.add(grain.mul(0.5))

  const bump = fine.rg.sub(0.5).mul(mix(float(0.12), float(0.5), smoothstep(0.1, 0.5, baked.b)))
  material.normalNode = transformNormalToView(normalize(vec3(tilt.x.add(bump.x), upward, tilt.y.add(bump.y))))

  const rough = smoothstep(0.16, 0.42, baked.b.add(grain.mul(0.25)))
  const steep = float(1).sub(smoothstep(0.66, 0.86, upward.add(grain.mul(0.15))))
  const shade = mix(float(0.72), float(1.15), baked.a)

  const sand = mix(vec3(0.5, 0.4, 0.27), vec3(0.64, 0.54, 0.38), fine.b)
  const wet = vec3(0.3, 0.225, 0.14)
  const beach = mix(wet, sand, smoothstep(0.15, 0.55, edge)).mul(close.mul(0.3).add(1))
  const pale = mix(vec3(0.55, 0.5, 0.37), vec3(0.68, 0.64, 0.5), fine.b)
  const growth = fine.b.mul(0.55).add(broad.b.mul(0.35)).add(baked.a.mul(0.35))
  const reef = mix(vec3(0.035, 0.036, 0.022), vec3(0.44, 0.37, 0.22), smoothstep(0.42, 0.85, growth))
  const bottom = mix(pale, reef, rough).mul(shade).mul(close.mul(mix(float(0.2), float(1.1), rough)).add(1))

  const rock = mix(vec3(0.12, 0.09, 0.065), vec3(0.3, 0.235, 0.17), fine.b.mul(0.5).add(broad.b.mul(0.5)))
  const scrub = mix(vec3(0.085, 0.1, 0.035), vec3(0.29, 0.25, 0.12), smoothstep(0.4, 0.62, broad.a.mul(0.45).add(wide.a.mul(0.55)).add(grain.mul(0.25)).add(baked.a.sub(0.5).mul(0.3))))
  const upland = mix(scrub.mul(shade), rock.mul(shade), steep)
  // Low, smooth, gentle ground is beach. Broken low ground is the lava ledge.
  const low = float(1).sub(smoothstep(3.2, 5.5, y.add(grain.mul(2.5))))
  const shore = mix(beach, rock.mul(shade), smoothstep(0.7, 1.15, rough.mul(0.8).add(steep).add(smoothstep(0.3, 0.6, baked.b).mul(0.3))))
  const land = mix(upland, shore, low)
  material.colorNode = mix(bottom, land, smoothstep(-0.15, 0.1, edge))
  return material
}
