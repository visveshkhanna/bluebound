import { DataTexture, FloatType, NearestFilter, RGBAFormat, type Matrix4 } from 'three/webgpu'
import { swell } from './builds'
import type { Posture } from '../view/character/posture'
import { BONE, BONE_COUNT } from '../view/character/skeleton'

/** Texels before the bones: placement, then looks. */
export const FIRST_BONE = 16
export const HAIR_BONES = 96
export const FIELD = { skin: 3, hair: 4, top: 5, bottom: 6, cover: 7, head: 8, layers: 9, hat: 10, eyes: 11, build: 14 } as const
export type Field = keyof typeof FIELD

/** How much wider than modelled each bone's flesh is, across it and from front to back. */
export interface Girth {
  /** Chest and arms. */
  upper: number
  /** Waist and hips, more to the front than the back. */
  waist: number
  legs: number
  neck: number
}

const LIMBS: readonly (readonly [number, number, 'upper' | 'legs'])[] = (['R', 'L'] as const).flatMap((s) => [
  [BONE[`cap${s}`], BONE[`fore${s}`], 'upper'] as const,
  [BONE[`arm${s}`], BONE[`fore${s}`], 'upper'] as const,
  [BONE[`fore${s}`], BONE[`hand${s}`], 'upper'] as const,
  [BONE[`hip${s}`], BONE[`shin${s}`], 'legs'] as const,
  [BONE[`thigh${s}`], BONE[`shin${s}`], 'legs'] as const,
  [BONE[`shin${s}`], BONE[`foot${s}`], 'legs'] as const,
])

/** One row of numbers per person, read by every shader that draws people. */
export class Table {
  readonly texture: DataTexture
  private readonly data: Float32Array<ArrayBuffer>
  private readonly m = new Float32Array(9)
  private readonly width: number

  /** `strands` leaves room for the bones of loose hair. */
  constructor(readonly rows: number, strands = false) {
    this.width = FIRST_BONE + (BONE_COUNT + (strands ? HAIR_BONES : 0)) * 3
    this.data = new Float32Array(this.width * rows * 4)
    this.texture = new DataTexture(this.data, this.width, rows, RGBAFormat, FloatType)
    this.texture.minFilter = this.texture.magFilter = NearestFilter
    this.texture.needsUpdate = true
  }

  set(row: number, field: Field, x: number, y: number, z: number, w: number): void {
    const o = (row * this.width + FIELD[field]) * 4
    this.data[o] = x
    this.data[o + 1] = y
    this.data[o + 2] = z
    this.data[o + 3] = w
  }

  copy(from: number, to: number): void {
    this.data.copyWithin(to * this.width * 4, from * this.width * 4, (from + 1) * this.width * 4)
  }

  setW(row: number, field: Field, w: number): void {
    this.data[(row * this.width + FIELD[field]) * 4 + 3] = w
  }

  /** `dx` and the rest move the body on since the matrix was made. */
  place(row: number, root: Matrix4, dx = 0, dy = 0, dz = 0): void {
    const e = root.elements
    const o = row * this.width * 4
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) this.data[o + r * 4 + c] = e[c * 4 + r]!
    this.data[o + 3]! += dx
    this.data[o + 7]! += dy
    this.data[o + 11]! += dz
  }

  /** Writes what moves each point of the skin from where it was modelled to where it is now. */
  bones(row: number, posture: Posture, girth?: Girth, hidden = false): void {
    const { turn, at, build } = posture
    const { m } = this
    for (let b = 0; b < BONE_COUNT; b++) {
      const x = turn[b * 4]!, y = turn[b * 4 + 1]!, z = turn[b * 4 + 2]!, w = turn[b * 4 + 3]!
      m[0] = 1 - 2 * (y * y + z * z)
      m[1] = 2 * (x * y - w * z)
      m[2] = 2 * (x * z + w * y)
      m[3] = 2 * (x * y + w * z)
      m[4] = 1 - 2 * (x * x + z * z)
      m[5] = 2 * (y * z - w * x)
      m[6] = 2 * (x * z - w * y)
      m[7] = 2 * (y * z + w * x)
      m[8] = 1 - 2 * (x * x + y * y)
      let back = 0
      if (girth) {
        if (b <= BONE.chest) {
          const g = b === BONE.chest ? girth.upper : b === BONE.ribs ? (girth.upper + girth.waist) / 2 : girth.waist
          const { across, deep, ahead } = swell(g)
          scale(m, across, 1, deep)
          // Grows from the spine, so a belly goes forward and the back stays put.
          back = ahead / deep
        } else {
          if (b === BONE.neck) scale(m, girth.neck, 1, girth.neck)
          const limb = LIMBS.find((l) => l[0] === b)
          if (limb) stretchAcross(m, build.at, limb[0], limb[1], girth[limb[2]])
        }
      }
      const gone = hidden && b >= BONE.neck && b <= BONE.jaw
      if (gone) m.fill(0)
      // All of a hidden head shrinks to one point, or slivers of it would span the view.
      this.write(row, FIRST_BONE + b * 3, m, build.at, at, gone ? BONE.neck : b, back, build.pivot)
    }
  }

  private write(row: number, texel: number, m: Float32Array, rest: Float32Array, at: Float32Array, b: number, back: number, pivot: number): void {
    const o = (row * this.width + texel) * 4
    const x = rest[b * 3]!, y = rest[b * 3 + 1]! + pivot, z = rest[b * 3 + 2]!
    for (let r = 0; r < 3; r++) {
      const [a, c, d] = [m[r * 3]!, m[r * 3 + 1]!, m[r * 3 + 2]!]
      this.data[o + r * 4] = a
      this.data[o + r * 4 + 1] = c
      this.data[o + r * 4 + 2] = d
      this.data[o + r * 4 + 3] = at[b * 3 + r]! - a * x - c * y - d * z + d * back
    }
  }

  /** A bone of loose hair: a turn and where its rest point has gone, both within the body. */
  strand(row: number, index: number, m: ArrayLike<number>): void {
    const o = (row * this.width + FIRST_BONE + (BONE_COUNT + index) * 3) * 4
    for (let k = 0; k < 12; k++) this.data[o + k] = m[k]!
  }

  commit(): void {
    this.texture.needsUpdate = true
  }
}

function scale(m: Float32Array, x: number, y: number, z: number): void {
  for (let r = 0; r < 3; r++) {
    m[r * 3]! *= x
    m[r * 3 + 1]! *= y
    m[r * 3 + 2]! *= z
  }
}

function stretchAcross(m: Float32Array, at: Float32Array, a: number, b: number, g: number): void {
  let x = at[b * 3]! - at[a * 3]!, y = at[b * 3 + 1]! - at[a * 3 + 1]!, z = at[b * 3 + 2]! - at[a * 3 + 2]!
  const l = Math.hypot(x, y, z)
  x /= l
  y /= l
  z /= l
  for (let r = 0; r < 3; r++) {
    const o = r * 3
    const along = (m[o]! * x + m[o + 1]! * y + m[o + 2]! * z) * (1 - g)
    m[o] = m[o]! * g + along * x
    m[o + 1] = m[o + 1]! * g + along * y
    m[o + 2] = m[o + 2]! * g + along * z
  }
}
