import { phone } from '../input/device'
import {
  BufferAttribute, BufferGeometry, DataArrayTexture, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh,
  NoColorSpace, RGBAFormat, SRGBColorSpace, Texture, UnsignedByteType, type Material,
} from 'three/webgpu'
import { decodeLayers, picture, unzip, type Layer, type Pack, type Slice } from './pack'

export interface MeshInfo {
  vertices: number
  /** Index count of each level of detail. */
  lods: number[]
  /** Metres that the extra shape's largest step stands for, if the mesh has one. */
  reach?: number
  data: Slice
}

export interface Shape {
  attributes: Record<string, BufferAttribute>
  lods: Uint16Array[]
}

export async function loadShape<T>(pack: Pack<T>, info: MeshInfo): Promise<Shape> {
  const data = await unzip(pack.bytes(info.data))
  const n = info.vertices
  let at = 0
  const take = <A>(Type: new (buffer: ArrayBuffer, offset: number, length: number) => A, size: number, count: number) => {
    const view = new Type(data, at, count)
    at += size * count
    return view
  }
  const position = take(Int16Array, 2, n * 4)
  const normal = take(Int8Array, 1, n * 4)
  const uv = take(Uint16Array, 2, n * 2)
  const bones = take(Uint8Array, 1, n * 4)
  const weights = take(Uint8Array, 1, n * 4)
  const marks = take(Uint8Array, 1, n * 4)
  const morph = info.reach ? take(Int8Array, 1, n * 4) : undefined
  return {
    attributes: {
      position: new BufferAttribute(position, 4, true), normal: new BufferAttribute(normal, 4, true), uv: new BufferAttribute(uv, 2, true),
      bones: new BufferAttribute(bones, 4, true), weights: new BufferAttribute(weights, 4, true), marks: new BufferAttribute(marks, 4, true),
      ...(morph ? { morph: new BufferAttribute(morph, 4, true) } : {}),
    },
    lods: info.lods.map((count) => take(Uint16Array, 2, count)),
  }
}

/** One mesh drawn for many people at once. Each entry is a row of the table. */
export class Troop {
  readonly mesh: Mesh<InstancedBufferGeometry, Material>
  private readonly rows: InstancedBufferAttribute
  private count = 0

  constructor(shape: Shape, lod: number, material: Material, room: number) {
    const geometry = new InstancedBufferGeometry()
    for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute)
    geometry.setIndex(new BufferAttribute(shape.lods[lod]!, 1))
    this.rows = new InstancedBufferAttribute(new Float32Array(room), 1)
    geometry.setAttribute('person', this.rows)
    geometry.instanceCount = 0
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.visible = false
  }

  clear(): void {
    this.count = 0
  }

  add(row: number): void {
    this.rows.array[this.count++] = row
  }

  commit(): void {
    const { geometry } = this.mesh
    this.mesh.visible = this.count > 0
    if (!this.count) return
    geometry.instanceCount = this.count
    this.rows.needsUpdate = true
  }
}

const NOTHING = new Uint32Array(0)

/** Many different meshes drawn as one, each belonging to one row of the table. */
export class Patchwork {
  readonly mesh: Mesh<BufferGeometry, Material>
  private readonly index: BufferAttribute
  private readonly lods: Uint32Array[][]
  private readonly shown: Int8Array
  private readonly wanted: Int8Array
  /** Where in the index each part that is shown has its triangles. */
  private readonly places: Uint32Array
  /** How many numbers fit there. It stays theirs when they go out of sight. */
  private readonly rooms: Uint32Array
  private end = 0

  constructor(parts: readonly { row: number; shape: Shape }[], material: Material) {
    const geometry = new BufferGeometry()
    const counts = parts.map((p) => p.shape.attributes.position!.count)
    const total = counts.reduce((a, b) => a + b, 0)
    for (const [name, like] of Object.entries(parts[0]?.shape.attributes ?? {})) {
      const array = new (like.array.constructor as new (n: number) => Int16Array)(total * like.itemSize)
      let at = 0
      for (const { shape } of parts) {
        array.set(shape.attributes[name]!.array, at)
        at += shape.attributes[name]!.array.length
      }
      geometry.setAttribute(name, new BufferAttribute(array, like.itemSize, like.normalized))
    }
    const person = new Float32Array(total)
    let first = 0
    this.lods = parts.map(({ row, shape }, i) => {
      person.fill(row, first, first + counts[i]!)
      const lists = shape.lods.map((l) => Uint32Array.from(l, (v) => v + first))
      first += counts[i]!
      return lists
    })
    geometry.setAttribute('person', new BufferAttribute(person, 1))
    this.index = new BufferAttribute(new Uint32Array(this.lods.reduce((n, l) => n + l[0]!.length, 0)), 1)
    geometry.setIndex(this.index)
    this.shown = new Int8Array(parts.length).fill(-1)
    this.wanted = new Int8Array(parts.length).fill(-1)
    this.places = new Uint32Array(parts.length)
    this.rooms = new Uint32Array(parts.length)
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.visible = false
  }

  /** Asks for a part at a level of detail, or -1 to leave it out. */
  want(part: number, lod: number): void {
    this.wanted[part] = lod
  }

  commit(): void {
    const { shown, wanted, lods, places, rooms } = this
    let more = 0
    for (let i = 0; i < lods.length; i++) {
      const need = this.list(i, wanted[i]!).length
      if (need > rooms[i]!) more += need
    }
    if (this.end + more > this.index.count) {
      // The room of those who are gone is given to others.
      rooms.fill(0)
      shown.fill(-1)
      this.end = 0
    }
    let changed = false
    for (let i = 0; i < lods.length; i++) {
      if (wanted[i] === shown[i]) continue
      changed = true
      const list = this.list(i, wanted[i]!)
      const before = this.list(i, shown[i]!).length
      shown[i] = wanted[i]!
      if (list.length > rooms[i]!) {
        if (before) this.write(places[i]!, NOTHING, before)
        places[i] = this.end
        rooms[i] = list.length
        this.end += list.length
        this.write(places[i]!, list, list.length)
      } else this.write(places[i]!, list, Math.max(before, list.length))
    }
    if (!changed) return
    this.mesh.geometry.setDrawRange(0, this.end)
    this.mesh.visible = shown.some((lod) => lod >= 0)
  }

  private list(part: number, lod: number): Uint32Array {
    const lists = this.lods[part]!
    return lod < 0 ? NOTHING : lists[Math.min(lod, lists.length - 1)]!
  }

  /** Puts triangles at a place, and nothing in what is left of its room. */
  private write(at: number, list: Uint32Array, room: number): void {
    const { index } = this
    if (!room) return
    index.array.set(list, at)
    index.array.fill(0, at + list.length, at + room)
    index.addUpdateRange(at, room)
    index.needsUpdate = true
  }
}

export async function loadPicture<T>(pack: Pack<T>, at: Slice, colour: boolean): Promise<Texture> {
  const texture = new Texture(await picture(pack.bytes(at)) as unknown as HTMLImageElement)
  texture.flipY = false
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace
  texture.anisotropy = 8
  texture.minFilter = LinearMipmapLinearFilter
  texture.needsUpdate = true
  return texture
}

export function layer<T>(pack: Pack<T>, slices: readonly (Slice | null | undefined)[], full: number, colour: boolean) {
  return { size: phone ? full / 2 : full, colour, pictures: slices.map(at => at ? pack.bytes(at) : undefined) }
}

export async function loadLayers<K extends string>(layers: Record<K, Layer & { colour: boolean }>) {
  const names = Object.keys(layers) as K[]
  const data = await decode(names.map(name => layers[name]))
  const textures = {} as Record<K, DataArrayTexture>
  names.forEach((name, i) => textures[name] = textureOf(data[i]!, layers[name]))
  return textures
}

async function decode(layers: Layer[]) {
  try {
    const worker = new Worker(new URL('./layers.worker.ts', import.meta.url), { type: 'module' })
    try {
      const result = await new Promise<Uint8Array<ArrayBuffer>[] | undefined>(resolve => {
        worker.onmessage = e => resolve(e.data)
        worker.onerror = () => resolve(undefined)
        worker.postMessage(layers)
      })
      if (result) return result
    } finally {
      worker.terminate()
    }
  } catch {
    // Some browsers only support canvas decoding on the main thread.
  }
  return decodeLayers(layers)
}

function textureOf(data: Uint8Array<ArrayBuffer>, { size, colour }: Layer & { colour: boolean }): DataArrayTexture {
  const texture = new DataArrayTexture(data, size, size, data.length / (size * size * 4))
  texture.format = RGBAFormat
  texture.type = UnsignedByteType
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
