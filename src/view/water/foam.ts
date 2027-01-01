import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three/webgpu'

const SIZE = 512

/**
 * A tiling picture of foam. R: packed bubbles, G: the lace left as they burst, B: fine bubbles,
 * A: soft patches for wind. Brighter parts are the last to dissolve.
 */
export function foamTexture(): DataTexture {
  let seed = 23
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32

  /** Distance to the nearest and second nearest of a scatter of points, in cells. */
  const cells = (count: number) => {
    const px = Float32Array.from({ length: count * count }, random)
    const py = Float32Array.from({ length: count * count }, random)
    return (u: number, v: number): [number, number] => {
      const x = u * count
      const y = v * count
      const i = Math.floor(x)
      const j = Math.floor(y)
      let a = 9
      let b = 9
      for (let n = -1; n <= 1; n++) {
        for (let m = -1; m <= 1; m++) {
          const c = ((j + n + count) % count) * count + ((i + m + count) % count)
          const d = Math.hypot(i + m + px[c]! - x, j + n + py[c]! - y)
          if (d < a) {
            b = a
            a = d
          } else if (d < b) b = d
        }
      }
      return [a, b]
    }
  }
  const noise = (count: number) => {
    const grid = Float32Array.from({ length: count * count }, random)
    const at = (i: number, j: number) => grid[(((j % count) + count) % count) * count + (((i % count) + count) % count)]!
    const ease = (t: number) => t * t * (3 - 2 * t)
    return (u: number, v: number) => {
      const x = u * count
      const y = v * count
      const i = Math.floor(x)
      const j = Math.floor(y)
      const s = ease(x - i)
      const t = ease(y - j)
      return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t
    }
  }
  const clumps = [noise(5), noise(11), noise(23), noise(47)]
  const large = cells(9)
  const mid = cells(21)
  const small = cells(54)
  const fine = cells(110)
  const warp = [noise(7), noise(7), noise(19), noise(19)]
  const data = new Uint8Array(SIZE * SIZE * 4)
  const clamp = (v: number) => Math.max(0, Math.min(1, v))
  for (let j = 0, a = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++, a += 4) {
      const u = i / SIZE
      const v = j / SIZE
      // Bending the grid first keeps the cells from looking drawn with a ruler.
      const x = u + (warp[0]!(u, v) - 0.5) * 0.11 + (warp[2]!(u, v) - 0.5) * 0.035
      const y = v + (warp[1]!(u, v) - 0.5) * 0.11 + (warp[3]!(u, v) - 0.5) * 0.035
      const wrap = (t: number) => t - Math.floor(t)
      const [a1, b1] = large(wrap(x), wrap(y))
      const [a2, b2] = mid(wrap(x), wrap(y))
      const [a3, b3] = small(wrap(x), wrap(y))
      const [a4] = fine(u, v)
      const soft = clumps[0]!(u, v) * 0.5 + clumps[1]!(u, v) * 0.28 + clumps[2]!(u, v) * 0.14 + clumps[3]!(u, v) * 0.08
      // Walls between cells are where the two nearest points are equally far.
      const wall = Math.max(clamp(1 - (b1 - a1) * 2.6), clamp(1 - (b2 - a2) * 2.2) * 0.85, clamp(1 - (b3 - a3) * 1.9) * 0.6)
      const grain = clamp(1 - a4 * 1.1)
      data[a] = 255 * clamp(soft * 0.85 + wall * 0.25 + grain * 0.14 - 0.08)
      data[a + 1] = 255 * clamp(wall * 0.72 + soft * 0.38 + grain * 0.1 - 0.12)
      data[a + 2] = 255 * grain
      data[a + 3] = 255 * clamp(soft * 1.6 - 0.3)
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}
