import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type Node,
} from 'three/webgpu'
import { int, texture } from 'three/tsl'

/**
 * Same-sized pictures in one texture. A material may only read 16 textures, and the water and
 * light already need most of them.
 */
export class TextureLayers {
  readonly ready: Promise<void>
  private readonly texture: DataArrayTexture

  constructor(
    private readonly names: readonly string[],
    size: number,
    colour: boolean,
    anisotropy: number,
    /** Other files to use for some of the names. */
    private readonly files: Readonly<Record<string, string>> = {},
  ) {
    const data = new Uint8ClampedArray(size * size * 4 * names.length)
    const t = (this.texture = new DataArrayTexture(new Uint8Array(data.buffer), size, size, names.length))
    t.colorSpace = colour ? SRGBColorSpace : NoColorSpace
    t.wrapS = t.wrapT = RepeatWrapping
    t.magFilter = LinearFilter
    t.minFilter = LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = anisotropy
    this.ready = this.load(data, size)
  }

  /** The named picture at `uv`. */
  at(name: string, uv: Node<'vec2'>): Node<'vec4'> {
    const layer = this.names.indexOf(name)
    if (layer < 0) throw new Error(`No texture layer called ${name}`)
    return texture(this.texture, uv).depth(int(layer)) as unknown as Node<'vec4'>
  }

  private async load(data: Uint8ClampedArray, size: number): Promise<void> {
    await Promise.all(
      this.names.map(async (name, layer) => {
        const response = await fetch(`${import.meta.env.BASE_URL}ground/${this.files[name] ?? name}.webp`)
        if (!response.ok) throw new Error(`Could not load ${name} (${response.status})`)
        const picture = await createImageBitmap(await response.blob(), {
          resizeWidth: size,
          resizeHeight: size,
          resizeQuality: 'high',
          imageOrientation: 'flipY',
          colorSpaceConversion: 'none',
        })
        const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!
        context.drawImage(picture, 0, 0)
        picture.close()
        data.set(context.getImageData(0, 0, size, size).data, layer * size * size * 4)
      }),
    )
    this.texture.needsUpdate = true
  }
}
