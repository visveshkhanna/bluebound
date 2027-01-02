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
import { clamp, float, Fn, If, floor, fract, ivec2, length, mix, select, smoothstep, step, texture, textureLoad, vec2, vec4 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { Streets } from './shore/streets'
import type { River } from '../site/river'
import type { Grid, HeightGrid, SiteInfo } from '../site/site'

/** Metres past the survey over which the land and seabed sink out of sight. */
const SKIRT = 900
const SKIRT_FLOOR = -60
/** Maps of the caves, in the order they are packed in. */
const CAVE = ['top', 'vault', 'base', 'lid', 'open'] as const

/** The height grid as GPU textures, plus the lookups every shader shares. */
export class Ground {
  /** Heights of the fine grid, below them those of the wider one if there is one, then what there is to know about caves. */
  readonly heights: DataTexture
  /** RG: normal x and z. B: how broken the ground is (sand to reef). A: hollow to raised. */
  readonly detail: DataTexture
  private readonly wide: DataTexture | undefined
  /** The grid that reaches furthest. */
  readonly extent: Grid
  private readonly floor: number
  private caveRow = 0
  private brownRow = 0
  /** Streets, paths and lawns, if there is a town. */
  streets?: Streets

  constructor(
    readonly site: HeightGrid,
    private readonly look: Pick<SiteInfo, 'sands' | 'reef' | 'woods'> & { entries?: SiteInfo['entries'] } = { sands: [], reef: { cover: 1, corals: ['#ffcf89'] } },
    readonly river?: River,
  ) {
    const { grid, far } = site
    this.extent = (far ?? site).grid
    this.floor = Math.min(SKIRT_FLOOR, this.extent.base)
    const layers = [site.heights, ...(far ? [far.heights] : [])]
    const { caves } = site
    if (caves) {
      const { width, height } = caves.box
      // One more texture would be one too many for some shaders, so they share this one.
      const rows = new Float32Array(grid.width * height * CAVE.length)
      CAVE.forEach((name, k) => {
        for (let j = 0; j < height; j++) rows.set(caves[name].subarray(j * width, (j + 1) * width), (k * height + j) * grid.width)
      })
      this.caveRow = layers.length * grid.height
      layers.push(rows)
    }
    if (river) {
      const { width, height } = river.info
      const rows = new Float32Array(grid.width * height)
      for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) rows[j * grid.width + i] = river.brown[j * width + i]! / 255
      this.brownRow = layers.reduce((sum, l) => sum + l.length, 0) / grid.width
      layers.push(rows)
    }
    const heights = new Float32Array(layers.reduce((sum, l) => sum + l.length, 0))
    layers.reduce((at, l) => (heights.set(l, at), at + l.length), 0)
    this.heights = new DataTexture(heights as Float32Array<ArrayBuffer>, grid.width, heights.length / grid.width, RedFormat, FloatType)
    this.heights.minFilter = this.heights.magFilter = NearestFilter
    this.heights.needsUpdate = true
    const land = caves?.land ?? site
    const near = bakeDetail(land)
    if (far) {
      const wide = bakeDetail(far)
      match(land, near, far, wide)
      this.wide = detailTexture(wide, far.grid)
    }
    for (const [x, z, radius] of look.reef.outcrops ?? []) {
      const u = (x - grid.x) / grid.cell, v = (z - grid.z) / grid.cell, r = radius / grid.cell
      for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(grid.height - 1, v + r); j++) {
        for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(grid.width - 1, u + r); i++) {
          const a = (j * grid.width + i) * 4 + 2
          const patch = 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r)
          near[a] = Math.max(near[a]!, patch * (190 + 49 * Math.cos(i * 2.11 + j * 1.34)))
        }
      }
    }
    for (const e of look.entries ?? []) {
      if (!e.sandChannel) continue
      const yaw = Math.atan2(e.facing[0] - e.x, e.facing[1] - e.z)
      const dx = Math.sin(yaw), dz = Math.cos(yaw)
      const r = e.sandChannel + 2
      for (let j = Math.max(0, Math.floor((e.z - r - grid.z) / grid.cell)); j < grid.height && grid.z + j * grid.cell <= e.z + r; j++) {
        for (let i = Math.max(0, Math.floor((e.x - r - grid.x) / grid.cell)); i < grid.width && grid.x + i * grid.cell <= e.x + r; i++) {
          const x = grid.x + i * grid.cell - e.x, z = grid.z + j * grid.cell - e.z
          const along = dx * x + dz * z
          if (along < 0 || along > r) continue
          const outside = Math.abs(dz * x - dx * z) - (1.5 + 0.1 * along)
          const a = (j * grid.width + i) * 4 + 2
          near[a] = near[a]! * Math.min(1, Math.max(0, outside / 2, (along - e.sandChannel) / 2))
        }
      }
    }
    this.detail = detailTexture(near, grid)
  }

  /** Matches HeightGrid.heightAt inside the survey. */
  height(xz: Node<'vec2'>): Node<'float'> {
    const { grid, far } = this.site
    const { width, height, cell, x, z } = this.extent
    const p = xz.sub(vec2(x, z)).div(cell).toVar()
    const end = vec2(width - 1.001, height - 1.001)
    const edge = clamp(p, vec2(0), end).toVar()
    let q: Node<'vec2'> = clamp(edge.mul(2).sub(p), vec2(0), end)
    let row: Node<'float'> = float(0)
    if (far) {
      const near = xz.sub(vec2(grid.x, grid.z)).div(grid.cell).toVar()
      const inside = near.x.greaterThanEqual(0).and(near.y.greaterThanEqual(0)).and(near.x.lessThanEqual(end.x)).and(near.y.lessThanEqual(end.y)).toVar()
      q = select(inside, near, q)
      row = select(inside, float(0), float(grid.height)).toVar()
    }
    q = q.toVar()
    const i = floor(q).toVar()
    const f = fract(q).toVar()
    const at = (dx: number, dz: number) => textureLoad(this.heights, ivec2(i.add(vec2(dx, row.add(dz))))).r
    const north = mix(at(0, 0), at(1, 0), f.x)
    const south = mix(at(0, 1), at(1, 1), f.x)
    const beyond = length(p.sub(edge)).mul(cell)
    return mix(mix(north, south, f.y), float(this.floor), smoothstep(1, SKIRT, beyond))
  }

  /** Place in the map of caves, and whether it reaches here. */
  private cave(xz: Node<'vec2'>) {
    const { box } = this.site.caves!
    const p = xz.sub(vec2(box.x, box.z)).div(box.cell).toVar()
    const inside = p.x.greaterThanEqual(0).and(p.y.greaterThanEqual(0)).and(p.x.lessThan(box.width - 1)).and(p.y.lessThan(box.height - 1))
    const i = floor(p)
    const f = fract(p)
    const read = (name: (typeof CAVE)[number]) => {
      const row = this.caveRow + CAVE.indexOf(name) * box.height
      const at = (dx: number, dz: number) => textureLoad(this.heights, ivec2(i.add(vec2(dx, row + dz)))).r
      return mix(mix(at(0, 0), at(1, 0), f.x), mix(at(0, 1), at(1, 1), f.x), f.y)
    }
    return { inside, read }
  }

  /** Height of the top of the land, over any caves. */
  land(xz: Node<'vec2'>): Node<'float'> {
    if (!this.site.caves) return this.height(xz)
    return Fn(() => {
      const h = this.height(xz).toVar()
      const { inside, read } = this.cave(xz)
      If(inside, () => {
        h.assign(read('top'))
      })
      return h
    })() as unknown as Node<'float'>
  }

  /** Share of brown river water at a place. */
  brown(xz: Node<'vec2'>): Node<'float'> {
    if (!this.river) return float(0)
    const { width, height, cell, x, z } = this.river.info
    const p = clamp(xz.sub(vec2(x, z)).div(cell), vec2(0), vec2(width - 1.001, height - 1.001)).toVar()
    const i = floor(p).toVar()
    const f = fract(p).toVar()
    const at = (dx: number, dz: number) => textureLoad(this.heights, ivec2(i.add(vec2(dx, this.brownRow + dz)))).r
    return mix(mix(at(0, 0), at(1, 0), f.x), mix(at(0, 1), at(1, 1), f.x), f.y)
  }

  /** At a point near a cave: the rock taken out above its floor, and the height of its roof. Without caves, nothing. */
  hollow(xz: Node<'vec2'>): Node<'vec2'> {
    return Fn(() => {
      const out = vec2(0, -100).toVar()
      if (this.site.caves) {
        const { inside, read } = this.cave(xz)
        If(inside, () => {
          out.assign(vec2(read('top').sub(read('base')), read('vault')))
        })
      }
      return out
    })() as unknown as Node<'vec2'>
  }

  /** Share of daylight that reaches a point. 1 except in caves. */
  daylight(at: Node<'vec3'>): Node<'float'> {
    return Fn(() => {
      const open = float(1).toVar()
      if (this.site.caves) {
        const { inside, read } = this.cave(at.xz)
        If(inside, () => {
          If(at.y.lessThan(read('lid')), () => {
            open.assign(read('open'))
          })
        })
      }
      return open
    })() as unknown as Node<'float'>
  }

  /** The height of the ground on the CPU, for culling and cameras. */
  heightAt(x: number, z: number): number {
    return this.extend(this.site, x, z)
  }

  get wooded(): boolean {
    return !!this.look.woods
  }

  /** Top of whatever stands there, for reflections and the shade of a low sun. */
  skylineAt(x: number, z: number): number {
    const land = this.landAt(x, z)
    const { woods } = this.look
    if (!woods || land < 0.2 || woods.clear.some((c) => x > c.west && x < c.east && z > c.north && z < c.south)) return land
    return land + 13 + 4 * Math.sin(x * 0.31 + 2 * Math.sin(z * 0.17)) * Math.sin(z * 0.27)
  }

  landAt(x: number, z: number): number {
    return this.extend(this.site.caves?.land ?? this.site, x, z)
  }

  private extend(site: HeightGrid, x: number, z: number): number {
    const g = this.extent
    const dx = Math.max(g.x - x, x - g.x - (g.width - 1) * g.cell, 0)
    const dz = Math.max(g.z - z, z - g.z - (g.height - 1) * g.cell, 0)
    const t = Math.min(1, Math.max(0, (Math.hypot(dx, dz) - 1) / (SKIRT - 1)))
    const h = site.heightAt(x + (x < g.x ? 2 : -2) * dx, z + (z < g.z ? 2 : -2) * dz)
    return h + (this.floor - h) * t * t * (3 - 2 * t)
  }

  private detailOf(x: number, z: number, channel: number): number {
    const inside = !this.wide || this.site.covers(x, z)
    const g = inside ? this.site.grid : this.extent
    const i = Math.min(g.width - 1, Math.max(0, Math.round((x - g.x) / g.cell)))
    const j = Math.min(g.height - 1, Math.max(0, Math.round((z - g.z) / g.cell)))
    return ((inside ? this.detail : this.wide!).image.data as Uint8Array)[(j * g.width + i) * 4 + channel]! / 255
  }

  /** 0 on clean sand, 1 on broken reef. */
  brokenAt(x: number, z: number): number {
    return this.detailOf(x, z, 2)
  }

  /** 0 in a hollow, 1 on a rise. */
  raisedAt(x: number, z: number): number {
    return this.detailOf(x, z, 3)
  }

  get reef(): SiteInfo['reef'] {
    return this.look.reef
  }

  /** Whether this is a beach that is kept clear of loose rock. */
  sandy(x: number, z: number): boolean {
    return this.look.sands.some((s) => x > s.west && x < s.east && z > s.north && z < s.south)
  }

  /** Darkens the ground under a plant. Call before the first frame. */
  shade(x: number, z: number, r: number): void {
    for (const [map, g] of [[this.detail, this.site.grid], [this.wide, this.extent]] as const) {
      if (!map) continue
      const data = map.image.data as Uint8Array
      const u = (x - g.x) / g.cell
      const v = (z - g.z) / g.cell
      const reach = r / g.cell
      for (let j = Math.max(0, Math.floor(v - reach)); j <= Math.min(g.height - 1, v + reach); j++) {
        for (let i = Math.max(0, Math.floor(u - reach)); i <= Math.min(g.width - 1, u + reach); i++) {
          const d = ((i - u) ** 2 + (j - v) ** 2) / (reach * reach)
          if (d >= 1) continue
          const a = (j * g.width + i) * 4 + 3
          data[a] = data[a]! * (0.25 + 0.75 * d)
        }
      }
    }
  }

  sampleDetail(xz: Node<'vec2'>): Node<'vec4'> {
    const read = (map: DataTexture, { width, height, cell, x, z }: Grid) => {
      const p = xz.sub(vec2(x, z)).div(cell)
      const edge = clamp(p, vec2(0), vec2(width - 1, height - 1))
      return texture(map, edge.mul(2).sub(p).add(0.5).div(vec2(width, height))) as unknown as Node<'vec4'>
    }
    const { grid } = this.site
    const near = read(this.detail, grid)
    if (!this.wide) return near
    const p = xz.sub(vec2(grid.x, grid.z)).div(grid.cell)
    const inside = step(vec2(0), p).mul(step(p, vec2(grid.width - 1, grid.height - 1)))
    return mix(read(this.wide, this.extent), near, vec4(inside.x.mul(inside.y)))
  }
}

function detailTexture(data: Uint8Array<ArrayBuffer>, { width, height }: Grid): DataTexture {
  const map = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType)
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.wrapS = map.wrapT = ClampToEdgeWrapping
  map.generateMipmaps = true
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}

/** Coarse cells look rougher than fine ones. Levels the two out, and eases one into the other over the rim. */
function match(near: HeightGrid, fine: Uint8Array, far: HeightGrid, wide: Uint8Array): void {
  const g = near.grid
  const f = far.grid
  const at = (x: number, z: number, channel: number) => {
    const i = Math.round((x - f.x) / f.cell)
    const j = Math.round((z - f.z) / f.cell)
    return (j * f.width + i) * 4 + channel
  }
  let ours = 0
  let theirs = 0
  for (let j = 20; j < g.height; j += 7) {
    for (let i = 20; i < g.width; i += 7) {
      if (near.heights[j * g.width + i]! > 0) continue
      ours += fine[(j * g.width + i) * 4 + 2]!
      theirs += wide[at(g.x + i * g.cell, g.z + j * g.cell, 2)]!
    }
  }
  const scale = ours / Math.max(1, theirs)
  for (let a = 2; a < wide.length; a += 4) wide[a] = wide[a]! * scale
  const RIM = 30
  for (let j = 0; j < g.height; j++) {
    for (let i = 0; i < g.width; i++) {
      const rim = Math.min(i, j, g.width - 1 - i, g.height - 1 - j)
      if (rim >= RIM) continue
      const a = (j * g.width + i) * 4
      for (let c = 0; c < 4; c++) fine[a + c] = wide[at(g.x + i * g.cell, g.z + j * g.cell, c)]! + ((fine[a + c]! - wide[at(g.x + i * g.cell, g.z + j * g.cell, c)]!) * rim) / RIM
    }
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
