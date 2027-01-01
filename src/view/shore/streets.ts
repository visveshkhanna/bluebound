import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, type Node } from 'three/webgpu'
import { texture, vec2, vec4 } from 'three/tsl'
import type { Town } from '../../site/town'
import { away, boxOf, edge, inside } from '../../site/walls'

const CELL = 2
/** Steps of a byte per metre, which leaves room for 8 metres either side of an edge. */
const STEPS = 15
const EDGE = 128
const REACH = 8
/** Metres round a building that are somebody's garden. */
const GARDEN = 9
/** Metres that the light of a street lamp carries. */
const LAMP = 13

const { min, max, floor, ceil, hypot } = Math

/** What people have laid on the ground of a town, as a map for the ground to be painted by. */
export class Streets {
  private readonly map: DataTexture
  private readonly solid: Uint8Array
  private readonly x: number
  private readonly z: number
  private readonly width: number
  private readonly height: number

  constructor(town: Town) {
    const every = town.roads.flatMap((r) => r.line)
    this.x = min(...every.map((p) => p[0])) - 20
    this.z = min(...every.map((p) => p[1])) - 20
    this.width = ceil((max(...every.map((p) => p[0])) + 20 - this.x) / CELL)
    this.height = ceil((max(...every.map((p) => p[1])) + 20 - this.z) / CELL)
    // R: metres into a street from its edge, G: into a path, B: into a lawn, or a little where there are gardens, A: lamplight.
    const data = new Uint8Array(this.width * this.height * 4)
    this.solid = new Uint8Array(this.width * this.height)
    const raise = (a: number, channel: number, metres: number) => {
      const v = min(255, EDGE + metres * STEPS)
      if (v > data[a * 4 + channel]!) data[a * 4 + channel] = v
    }
    for (const { way, half, line } of town.roads) {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1]!, line[i]!]
        this.visit(min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1]), half + REACH, (cell, x, z) => {
          const into = half - away(a, b, x, z)
          raise(cell, way === 2 ? 1 : 0, into)
          if (into > (way === 2 ? -0.4 : -2)) this.solid[cell] = 1
        })
      }
    }
    for (const lawn of town.lawns) {
      this.visit(...boxOf(lawn), REACH, (cell, x, z) => {
        const into = inside(lawn, x, z) ? edge(lawn, x, z) : -edge(lawn, x, z)
        raise(cell, 2, into)
        if (into > 0) this.solid[cell] = 1
      })
    }
    for (const { outline } of town.buildings) {
      this.visit(...boxOf(outline), GARDEN, (cell, x, z) => {
        const off = inside(outline, x, z) ? 0 : edge(outline, x, z)
        if (off < 1.6) this.solid[cell] = 1
        const shade = 105 * (1 - off / GARDEN)
        if (shade > data[cell * 4 + 2]!) data[cell * 4 + 2] = shade
      })
    }
    for (const { x: X, z: Z } of town.lamps) {
      this.visit(X, Z, X, Z, LAMP, (cell, x, z) => {
        const t = max(0, 1 - hypot(x - X, z - Z) / LAMP)
        data[cell * 4 + 3] = min(255, data[cell * 4 + 3]! + 255 * t * t)
      })
    }
    const map = (this.map = new DataTexture(data, this.width, this.height))
    map.magFilter = LinearFilter
    map.minFilter = LinearMipmapLinearFilter
    map.wrapS = map.wrapT = ClampToEdgeWrapping
    map.generateMipmaps = true
    map.anisotropy = 4
    map.needsUpdate = true
  }

  private visit(west: number, north: number, east: number, south: number, room: number, each: (cell: number, x: number, z: number) => void): void {
    const i1 = min(this.width - 1, ceil((east + room - this.x) / CELL))
    const j1 = min(this.height - 1, ceil((south + room - this.z) / CELL))
    for (let j = max(0, floor((north - room - this.z) / CELL)); j <= j1; j++)
      for (let i = max(0, floor((west - room - this.x) / CELL)); i <= i1; i++) each(j * this.width + i, this.x + i * CELL, this.z + j * CELL)
  }

  /** Whether something built, paved or mown is here, so that nothing grows wild. */
  built(x: number, z: number): boolean {
    const i = Math.round((x - this.x) / CELL)
    const j = Math.round((z - this.z) / CELL)
    return i >= 0 && j >= 0 && i < this.width && j < this.height && this.solid[j * this.width + i] === 1
  }

  /** XY: metres into a street and into a path. Z: metres into a lawn, where -1.5 and less are gardens. W: lamplight, 0 to 1. */
  at(xz: Node<'vec2'>): Node<'vec4'> {
    const t = texture(this.map, xz.sub(vec2(this.x, this.z)).div(CELL).add(0.5).div(vec2(this.width, this.height))) as unknown as Node<'vec4'>
    return vec4(t.rgb.mul(255).sub(EDGE).div(STEPS), t.a)
  }
}
