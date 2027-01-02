/**
 * Open elevation tiles of the whole world, land and sea floor in one: https://registry.opendata.aws/terrain-tiles.
 * They are PNG pictures whose colours spell out metres. Only the numbers of a tile are ever sent.
 */

export const TILE_HOST = 'https://elevation-tiles-prod.s3.amazonaws.com'
export const tileUrl = (zoom: number, x: number, y: number) => `${TILE_HOST}/terrarium/${zoom}/${x}/${y}.png`
/** Pixels along a side. */
export const SIDE = 256

export type Tiles = (zoom: number, x: number, y: number) => Promise<Float32Array>

const { PI, floor, ceil, cos, tan, asinh, abs, min, max, round } = Math
const RAD = PI / 180
const EQUATOR = 2 * PI * 6378137

/** Metres across a pixel. */
export const pixelAt = (zoom: number, latitude: number) => (EQUATOR * cos(latitude * RAD)) / (SIDE * 2 ** zoom)

/** The zoom whose pixels are nearest to so many metres. */
export const zoomFor = (metres: number, latitude: number) => min(14, max(5, round(Math.log2((EQUATOR * cos(latitude * RAD)) / (SIDE * metres)))))

/** Undoes the filters of an 8 bit PNG without going through a canvas, as some browsers add noise to what those give back. */
export async function decodeTile(bytes: ArrayBuffer): Promise<Float32Array> {
  const view = new DataView(bytes)
  if (view.getUint32(0) !== 0x89504e47) throw new Error('This is not a tile')
  const parts: Uint8Array<ArrayBuffer>[] = []
  let channels = 3
  for (let at = 8; at < bytes.byteLength; ) {
    const long = view.getUint32(at)
    const kind = view.getUint32(at + 4)
    if (kind === 0x49484452) {
      const colour = view.getUint8(at + 17)
      if (view.getUint32(at + 8) !== SIDE || view.getUint32(at + 12) !== SIDE || view.getUint8(at + 16) !== 8 || (colour !== 2 && colour !== 6) || view.getUint8(at + 20)) throw new Error('This tile has an unknown form')
      channels = colour === 6 ? 4 : 3
    } else if (kind === 0x49444154) parts.push(new Uint8Array(bytes, at + 8, long))
    at += 12 + long
  }
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
  const row = SIDE * channels
  if (raw.length !== (row + 1) * SIDE) throw new Error('This tile is cut short')
  const out = new Float32Array(SIDE * SIDE)
  let above = new Uint8Array(row)
  let line = new Uint8Array(row)
  for (let j = 0; j < SIDE; j++) {
    const from = j * (row + 1)
    const filter = raw[from]!
    for (let i = 0; i < row; i++) {
      const a = i >= channels ? line[i - channels]! : 0
      const b = above[i]!
      const c = i >= channels ? above[i - channels]! : 0
      let guess = 0
      if (filter === 1) guess = a
      else if (filter === 2) guess = b
      else if (filter === 3) guess = (a + b) >> 1
      else if (filter === 4) {
        const [pa, pb, pc] = [abs(b - c), abs(a - c), abs(a + b - 2 * c)]
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      line[i] = raw[from + 1 + i]! + guess
    }
    for (let i = 0; i < SIDE; i++) out[j * SIDE + i] = line[i * channels]! * 256 + line[i * channels + 1]! + line[i * channels + 2]! / 256 - 32768
    ;[above, line] = [line, above]
  }
  return out
}

/** Heights around a point, asked for in metres east and south of it. */
export interface Sheet {
  at(x: number, z: number): number
  /** Metres across its pixels. */
  pixel: number
}

/** Fetches what covers `half` metres each way about (x, z), which is measured from a place on the globe. */
export async function sheet(tiles: Tiles, latitude: number, longitude: number, zoom: number, half: number, x = 0, z = 0): Promise<Sheet> {
  const scale = 1 / pixelAt(zoom, latitude)
  const across = 2 ** zoom
  const px = ((longitude + 180) / 360) * across * SIDE - 0.5
  const py = ((1 - asinh(tan(latitude * RAD)) / PI) / 2) * across * SIDE - 0.5
  const west = floor((px + (x - half) * scale) / SIDE)
  const east = floor((px + (x + half) * scale + 1) / SIDE)
  const north = max(0, floor((py + (z - half) * scale) / SIDE))
  const south = min(across - 1, floor((py + (z + half) * scale + 1) / SIDE))
  const wide = (east - west + 1) * SIDE
  const tall = (south - north + 1) * SIDE
  const all = new Float32Array(wide * tall)
  const jobs: Promise<void>[] = []
  for (let v = north; v <= south; v++) {
    for (let u = west; u <= east; u++) {
      jobs.push(tiles(zoom, ((u % across) + across) % across, v).then((tile) => {
        for (let j = 0; j < SIDE; j++) all.set(tile.subarray(j * SIDE, (j + 1) * SIDE), ((v - north) * SIDE + j) * wide + (u - west) * SIDE)
      }))
    }
  }
  await Promise.all(jobs)
  return {
    pixel: 1 / scale,
    at(ax, az) {
      const fx = min(wide - 1.001, max(0, px + ax * scale - west * SIDE))
      const fy = min(tall - 1.001, max(0, py + az * scale - north * SIDE))
      const i = floor(fx), j = floor(fy), s = fx - i, t = fy - j, a = j * wide + i
      const top = all[a]! + (all[a + 1]! - all[a]!) * s
      return top + (all[a + wide]! + (all[a + wide + 1]! - all[a + wide]!) * s - top) * t
    },
  }
}

/** How many tiles `sheet` will fetch. */
export const tilesFor = (latitude: number, zoom: number, half: number) => ceil((2 * half) / (pixelAt(zoom, latitude) * SIDE) + 0.5) ** 2
