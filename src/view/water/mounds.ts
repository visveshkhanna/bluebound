import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three/webgpu'

const SIZE = 256
/** Mounds along each side of the tile. */
const ACROSS = 6

/**
 * Round heaps of foam of all sizes, piled up like a cauliflower, on a tile that repeats: their height from 0 in the
 * gaps to 1, and the same as a picture, with the height in R and its slope along u and v in G and B.
 */
export function createMounds(): { height(u: number, v: number): number; map: DataTexture } {
  let seed = 91
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const layer = (count: number) => {
    const px = Float32Array.from({ length: count * count }, random)
    const py = Float32Array.from({ length: count * count }, random)
    const size = Float32Array.from({ length: count * count }, () => 0.62 + 0.45 * random())
    return (u: number, v: number) => {
      const x = u * count, y = v * count
      const i = Math.floor(x), j = Math.floor(y)
      let most = 0
      for (let n = -1; n <= 1; n++)
        for (let m = -1; m <= 1; m++) {
          const c = ((j + n + count) % count) * count + ((i + m + count) % count)
          const d = Math.hypot(i + m + px[c]! - x, j + n + py[c]! - y) / size[c]!
          if (d < 1) most = Math.max(most, Math.sqrt(1 - d * d) * size[c]!)
        }
      return most
    }
  }
  const large = layer(ACROSS), mid = layer(ACROSS * 2), small = layer(ACROSS * 4)
  const tile = new Float32Array(SIZE * SIZE)
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      const u = i / SIZE, v = j / SIZE
      tile[j * SIZE + i] = 0.58 * large(u, v) + 0.29 * mid(u, v) + 0.15 * small(u, v)
    }
  const pixels = new Uint8Array(SIZE * SIZE * 4)
  const at = (i: number, j: number) => tile[((j + SIZE) % SIZE) * SIZE + ((i + SIZE) % SIZE)]!
  const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n * 255)))
  for (let j = 0, a = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++, a += 4) {
      pixels[a] = byte(at(i, j))
      pixels[a + 1] = byte(0.5 + 1.6 * (at(i + 1, j) - at(i - 1, j)))
      pixels[a + 2] = byte(0.5 + 1.6 * (at(i, j + 1) - at(i, j - 1)))
      pixels[a + 3] = 255
    }
  const map = new DataTexture(pixels, SIZE, SIZE, RGBAFormat)
  map.wrapS = map.wrapT = RepeatWrapping
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  const height = (u: number, v: number) => {
    const x = (u - Math.floor(u)) * SIZE, y = (v - Math.floor(v)) * SIZE
    const i = Math.floor(x), j = Math.floor(y)
    const f = x - i, g = y - j
    const a = (j % SIZE) * SIZE, b = ((j + 1) % SIZE) * SIZE
    const p = i % SIZE, q = (i + 1) % SIZE
    return (tile[a + p]! * (1 - f) + tile[a + q]! * f) * (1 - g) + (tile[b + p]! * (1 - f) + tile[b + q]! * f) * g
  }
  return { height, map }
}
