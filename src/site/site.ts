import type { Offshore } from '../life/large/cetaceans'
import type { Mooring } from '../sim/boat'
import type { RayRange } from '../life/large/ray'
import type { HonuHome } from '../life/large/honu'
import type { Bounds, Terrain, Vec3 } from '../sim/types'
import { buildSwell, Sea, type SeaInfo } from '../sim/waves'

export interface Entry {
  id: string
  name: string
  x: number
  z: number
  /** Point the swimmer looks at on arrival. */
  facing: [number, number]
}

/** A named part of a site, as shown from the air. */
export interface Region {
  name: string
  about: string
  life: string[]
  x: number
  z: number
  radius: number
}

export interface SiteInfo {
  latitude: number
  longitude: number
  regions: Region[]
  moorings?: Mooring[]
  honu?: HonuHome[]
  eagleRay?: RayRange
  offshore?: Offshore
  id: string
  name: string
  region: string
  /** x and z are the centre of the north-west cell. */
  grid: { width: number; height: number; cell: number; x: number; z: number; base: number }
  bounds: Bounds
  sea: SeaInfo
  entries: Entry[]
  credits: string[]
}

export interface Site {
  info: SiteInfo
  terrain: HeightGrid
  sea: Sea
}

export class HeightGrid implements Terrain {
  constructor(
    readonly grid: SiteInfo['grid'],
    /** Metres, row by row from north to south, each row west to east. */
    readonly heights: Float32Array,
  ) {}

  heightAt(x: number, z: number): number {
    const { width, height, cell } = this.grid
    const u = Math.min(width - 1.001, Math.max(0, (x - this.grid.x) / cell))
    const v = Math.min(height - 1.001, Math.max(0, (z - this.grid.z) / cell))
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = j * width + i
    const h = this.heights
    const north = h[a]! + (h[a + 1]! - h[a]!) * (u - i)
    const south = h[a + width]! + (h[a + width + 1]! - h[a + width]!) * (u - i)
    return north + (south - north) * (v - j)
  }

  normalAt(x: number, z: number, out: Vec3): Vec3 {
    const d = this.grid.cell
    const nx = this.heightAt(x - d, z) - this.heightAt(x + d, z)
    const nz = this.heightAt(x, z - d) - this.heightAt(x, z + d)
    const length = Math.hypot(nx, 2 * d, nz)
    out.x = nx / length
    out.y = (2 * d) / length
    out.z = nz / length
    return out
  }
}

export function decodeHeights(bytes: ArrayBuffer, grid: SiteInfo['grid']): Float32Array {
  const { width, height, base } = grid
  const deltas = new Int16Array(bytes)
  if (deltas.length !== width * height) throw new Error('Height data does not match the site size')
  const heights = new Float32Array(deltas.length)
  for (let j = 0; j < height; j++) {
    let cm = 0
    for (let i = j * width, end = i + width; i < end; i++) {
      cm += deltas[i]!
      heights[i] = base + cm / 100
    }
  }
  return heights
}

/** Some hosts mark the file as gzip, so the browser has already unpacked it. */
export async function unpack(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(bytes, 0, 2)
  if (head[0] !== 0x1f || head[1] !== 0x8b) return bytes
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

async function get(url: string): Promise<Response> {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Could not load ${url} (${response.status})`)
  return response
}

export async function loadSite(id: string): Promise<Site> {
  const root = `${import.meta.env.BASE_URL}sites/${id}`
  const [info, packed] = await Promise.all([
    get(`${root}/site.json`).then((r) => r.json() as Promise<SiteInfo>),
    get(`${root}/height.dat`),
  ])
  const bytes = await unpack(await packed.arrayBuffer())
  const terrain = new HeightGrid(info.grid, decodeHeights(bytes, info.grid))
  return { info, terrain, sea: new Sea(buildSwell(info.grid, (x, z) => terrain.heightAt(x, z), info.sea)) }
}
