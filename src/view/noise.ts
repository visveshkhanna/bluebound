import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three/webgpu'

const SIZE = 256

/** A tiling noise. RG: slope, B: value, A: a second, coarser value. */
export function noiseTexture(): DataTexture {
  let seed = 7
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const layer = (cells: number) => {
    const grid = Float32Array.from({ length: cells * cells }, random)
    const at = (i: number, j: number) => grid[(j % cells) * cells + (i % cells)]!
    const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
    return (x: number, y: number) => {
      const u = (x / SIZE) * cells
      const v = (y / SIZE) * cells
      const i = Math.floor(u)
      const j = Math.floor(v)
      const s = ease(u - i)
      const t = ease(v - j)
      const top = at(i, j) + (at(i + 1, j) - at(i, j)) * s
      const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * s
      return top + (low - top) * t
    }
  }
  const sum = (cells: number[]) => {
    const layers = cells.map(layer)
    const total = cells.reduce((t, _, i) => t + 0.5 ** i, 0)
    return Float32Array.from({ length: SIZE * SIZE }, (_, a) =>
      layers.reduce((t, l, i) => t + (l(a % SIZE, Math.floor(a / SIZE)) * 0.5 ** i) / total, 0),
    )
  }
  const fine = sum([12, 27, 55, 101])
  const coarse = sum([5, 11, 23])
  const data = new Uint8Array(SIZE * SIZE * 4)
  const wrap = (i: number, j: number) => ((j + SIZE) % SIZE) * SIZE + ((i + SIZE) % SIZE)
  for (let a = 0; a < SIZE * SIZE; a++) {
    const i = a % SIZE
    const j = Math.floor(a / SIZE)
    data[a * 4] = 128 + 127 * Math.max(-1, Math.min(1, 6 * (fine[wrap(i - 1, j)]! - fine[wrap(i + 1, j)]!)))
    data[a * 4 + 1] = 128 + 127 * Math.max(-1, Math.min(1, 6 * (fine[wrap(i, j - 1)]! - fine[wrap(i, j + 1)]!)))
    data[a * 4 + 2] = 255 * fine[a]!
    data[a * 4 + 3] = 255 * coarse[a]!
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
