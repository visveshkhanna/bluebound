import {
  ClampToEdgeWrapping,
  DataTexture,
  FloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu'
import { clamp, float, floor, fract, ivec2, length, mix, smoothstep, texture, textureLoad, vec2 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { HeightGrid } from '../site/site'

/** Metres past the survey over which the land and seabed sink out of sight. */
const SKIRT = 900
const SKIRT_FLOOR = -60

/** The height grid as GPU textures, plus the lookups every shader shares. */
export class Ground {
  readonly heights: DataTexture
  /** RG: normal x and z. B: how broken the ground is (sand to reef). A: hollow to raised. */
  readonly detail: DataTexture

  constructor(readonly site: HeightGrid) {
    const { width, height } = site.grid
    this.heights = new DataTexture(site.heights as Float32Array<ArrayBuffer>, width, height, RedFormat, FloatType)
    this.heights.minFilter = this.heights.magFilter = NearestFilter
    this.heights.needsUpdate = true
    this.detail = new DataTexture(bakeDetail(site), width, height, RGBAFormat, UnsignedByteType)
    this.detail.minFilter = LinearMipmapLinearFilter
    this.detail.magFilter = LinearFilter
    this.detail.wrapS = this.detail.wrapT = ClampToEdgeWrapping
    this.detail.generateMipmaps = true
    this.detail.anisotropy = 8
    this.detail.needsUpdate = true
  }

  /** Matches HeightGrid.heightAt inside the survey. */
  height(xz: Node<'vec2'>): Node<'float'> {
    const { width, height, cell, x, z } = this.site.grid
    const p = xz.sub(vec2(x, z)).div(cell).toVar()
    const end = vec2(width - 1.001, height - 1.001)
    const edge = clamp(p, vec2(0), end).toVar()
    const q = clamp(edge.mul(2).sub(p), vec2(0), end).toVar()
    const i = floor(q).toVar()
    const f = fract(q).toVar()
    const at = (dx: number, dz: number) => textureLoad(this.heights, ivec2(i.add(vec2(dx, dz)))).r
    const north = mix(at(0, 0), at(1, 0), f.x)
    const south = mix(at(0, 1), at(1, 1), f.x)
    const beyond = length(p.sub(edge)).mul(cell)
    return mix(mix(north, south, f.y), float(SKIRT_FLOOR), smoothstep(1, SKIRT, beyond))
  }

  /** The same extrapolation on the CPU, for culling and cameras. */
  heightAt(x: number, z: number): number {
    const g = this.site.grid
    const dx = Math.max(g.x - x, x - g.x - (g.width - 1) * g.cell, 0)
    const dz = Math.max(g.z - z, z - g.z - (g.height - 1) * g.cell, 0)
    const t = Math.min(1, Math.max(0, (Math.hypot(dx, dz) - 1) / (SKIRT - 1)))
    const h = this.site.heightAt(x + (x < g.x ? 2 : -2) * dx, z + (z < g.z ? 2 : -2) * dz)
    return h + (SKIRT_FLOOR - h) * t * t * (3 - 2 * t)
  }

  /** 0 on clean sand, 1 on broken reef. */
  brokenAt(x: number, z: number): number {
    const g = this.site.grid
    const i = Math.round((x - g.x) / g.cell)
    const j = Math.round((z - g.z) / g.cell)
    if (i < 0 || j < 0 || i >= g.width || j >= g.height) return 0
    return (this.detail.image.data as Uint8Array)[(j * g.width + i) * 4 + 2]! / 255
  }

  sampleDetail(xz: Node<'vec2'>): Node<'vec4'> {
    const { width, height, cell, x, z } = this.site.grid
    const p = xz.sub(vec2(x, z)).div(cell)
    const edge = clamp(p, vec2(0), vec2(width - 1, height - 1))
    return texture(this.detail, edge.mul(2).sub(p).add(0.5).div(vec2(width, height)))
  }
}

function blur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  const rows = new Float32Array(source.length)
  const out = new Float32Array(source.length)
  const n = 2 * radius + 1
  for (let j = 0; j < height; j++) {
    const at = (i: number) => source[j * width + Math.min(width - 1, Math.max(0, i))]!
    let sum = 0
    for (let i = -radius; i <= radius; i++) sum += at(i)
    for (let i = 0; i < width; i++) {
      rows[j * width + i] = sum / n
      sum += at(i + radius + 1) - at(i - radius)
    }
  }
  for (let i = 0; i < width; i++) {
    const at = (j: number) => rows[Math.min(height - 1, Math.max(0, j)) * width + i]!
    let sum = 0
    for (let j = -radius; j <= radius; j++) sum += at(j)
    for (let j = 0; j < height; j++) {
      out[j * width + i] = sum / n
      sum += at(j + radius + 1) - at(j - radius)
    }
  }
  return out
}

function bakeDetail({ grid, heights }: HeightGrid): Uint8Array<ArrayBuffer> {
  const { width, height, cell } = grid
  const wide = blur(heights, width, height, 4)
  const near = blur(heights, width, height, 1)
  const broken = blur(
    near.map((mean, a) => Math.abs(heights[a]! - mean)),
    width,
    height,
    3,
  )
  const out = new Uint8Array(width * height * 4)
  for (let j = 0, a = 0; j < height; j++) {
    for (let i = 0; i < width; i++, a++) {
      const nx = heights[i > 0 ? a - 1 : a]! - heights[i < width - 1 ? a + 1 : a]!
      const nz = heights[j > 0 ? a - width : a]! - heights[j < height - 1 ? a + width : a]!
      const scale = 127 / Math.hypot(nx, 2 * cell, nz)
      out[a * 4] = 128 + nx * scale
      out[a * 4 + 1] = 128 + nz * scale
      out[a * 4 + 2] = Math.min(255, broken[a]! * 1700)
      out[a * 4 + 3] = Math.min(255, Math.max(0, 128 + (heights[a]! - wide[a]!) * 130))
    }
  }
  return out
}
