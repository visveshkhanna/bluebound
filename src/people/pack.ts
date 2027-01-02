import { unpack } from '../site/site'

/** Where a file sits inside a pack: offset and length. */
export type Slice = readonly [number, number]

export interface Pack<T> {
  head: T
  bytes(at: Slice): Uint8Array<ArrayBuffer>
}

/** Several small files in one download: header length, JSON header, then the files. */
export async function openPack<T>(url: string): Promise<Pack<T>> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`)
  const data = await response.arrayBuffer()
  const length = new DataView(data).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as T
  return { head, bytes: ([at, size]) => new Uint8Array(data, 4 + length + at, size) }
}

export const unzip = (bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> => unpack(bytes.slice().buffer)

export const picture = (bytes: Uint8Array<ArrayBuffer>): Promise<ImageBitmap> =>
  createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })

/** Pixels of a picture, for a layer of an array texture. */
export async function pixels(bytes: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8ClampedArray> {
  const bitmap = await picture(bytes)
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, size, size)
  bitmap.close()
  return context.getImageData(0, 0, size, size).data
}

export interface Layer {
  size: number
  pictures: (Uint8Array<ArrayBuffer> | undefined)[]
}

export async function decodeLayers(layers: Layer[]): Promise<Uint8Array<ArrayBuffer>[]> {
  const result = []
  for (const { size, pictures } of layers) {
    const stride = size * size * 4
    const data = new Uint8Array(stride * pictures.length)
    for (const [i, bytes] of pictures.entries()) {
      if (bytes) data.set(await pixels(bytes, size), i * stride)
    }
    result.push(data)
  }
  return result
}
