import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, type Material } from 'three/webgpu'

/** A surface of strips laid side by side, which is built anew for each frame. */
export class Ribbon {
  readonly mesh: Mesh
  /** Three numbers for each point, written by whoever lays a strip. */
  readonly at: Float32Array
  /** Four for each point, for the material: `along`. */
  readonly more: Float32Array
  private readonly normals: Float32Array
  private readonly attributes: BufferAttribute[] = []
  private used = 0
  private gap = true

  constructor(private readonly strips: number, readonly rows: number, material: Material) {
    const geometry = new BufferGeometry()
    const add = (name: string, size: number) => {
      const a = new BufferAttribute(new Float32Array(strips * rows * size), size)
      a.setUsage(DynamicDrawUsage)
      geometry.setAttribute(name, a)
      this.attributes.push(a)
      return a.array as Float32Array
    }
    this.at = add('position', 3)
    this.normals = add('normal', 3)
    this.more = add('along', 4)
    const index: number[] = []
    for (let i = 0; i < strips - 1; i++)
      for (let j = 0; j < rows - 1; j++) {
        const a = i * rows + j
        index.push(a, a + 1, a + rows, a + 1, a + rows + 1, a + rows)
      }
    geometry.setIndex(index)
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
  }

  begin(): void {
    this.used = 0
    this.gap = true
  }

  /** Room for the next strip. Returns the number of its first point, or -1 when there is none left. */
  next(): number {
    if (this.used >= this.strips) return -1
    this.gap = false
    return this.used++ * this.rows
  }

  /** Ends a run of strips. What follows lies somewhere else, and nothing is drawn between. */
  rest(): void {
    if (this.gap || !this.used || this.used > this.strips - 2) return
    this.gap = true
    const { at, more, rows } = this
    const from = (this.used - 1) * rows
    at.copyWithin((from + rows) * 3, from * 3, (from + rows) * 3)
    more.copyWithin((from + rows) * 4, from * 4, (from + rows) * 4)
    this.hide(this.used++)
  }

  /** The last number of a hidden point is below nothing. */
  private hide(strip: number): void {
    for (let j = 0; j < this.rows; j++) this.more[(strip * this.rows + j) * 4 + 3] = -1
  }

  /** Works out the normals and hands everything over. */
  end(): void {
    const { used, rows, mesh, attributes } = this
    mesh.visible = used > 1
    if (!mesh.visible) return
    this.shade()
    mesh.geometry.setDrawRange(0, (used - 1) * (rows - 1) * 6)
    for (const a of attributes) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, used * rows * a.itemSize)
      a.needsUpdate = true
    }
  }

  /** Normals from the neighbours of each point. On the whole a strip faces the sky, though parts of it may hang over. */
  private shade(): void {
    const { at, normals: out, used, rows } = this
    const wide = rows * 3
    for (let i = 0; i < used; i++) {
      const o = i * wide
      const left = i > 0 ? -wide : 0
      const right = i < used - 1 ? wide : 0
      let high = 0
      for (let j = 0; j < rows; j++) {
        const a = o + j * 3
        const up = j > 0 ? -3 : 0
        const down = j < rows - 1 ? 3 : 0
        const ux = at[a + right]! - at[a + left]!, uy = at[a + right + 1]! - at[a + left + 1]!, uz = at[a + right + 2]! - at[a + left + 2]!
        const vx = at[a + down]! - at[a + up]!, vy = at[a + down + 1]! - at[a + up + 1]!, vz = at[a + down + 2]! - at[a + up + 2]!
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
        const l = 1 / (Math.hypot(x, y, z) || 1)
        out[a] = x * l
        out[a + 1] = y * l
        out[a + 2] = z * l
        high += y * l
      }
      if (high < 0) for (let a = o; a < o + wide; a++) out[a] = -out[a]!
    }
  }
}
