export interface Cut { x: number; y: number; width: number; height: number }

const WIDTH = 224
const HEIGHT = 168
export const SHAPE = WIDTH / HEIGHT

/** Makes small pictures of what is on a canvas, one at a time, without holding up the game. */
export class Sketch {
  private worker: Worker | undefined
  /** One is being made. */
  busy = false

  /** Call it in the frame that drew the canvas. */
  async take(canvas: HTMLCanvasElement, { x, y, width, height }: Cut): Promise<Blob> {
    this.busy = true
    try {
      const picture = await createImageBitmap(canvas, x, y, width, height, { resizeWidth: WIDTH, resizeHeight: HEIGHT, resizeQuality: 'medium' })
      return await (typeof OffscreenCanvas === 'undefined' ? here(picture) : this.away(picture))
    } finally {
      this.busy = false
    }
  }

  private away(picture: ImageBitmap): Promise<Blob> {
    const worker = (this.worker ??= new Worker(new URL('./sketch.worker.ts', import.meta.url), { type: 'module' }))
    return new Promise((done, fail) => {
      worker.onmessage = ({ data }: MessageEvent<Blob>) => done(data)
      worker.onerror = (e) => {
        this.worker = undefined
        fail(new Error(e.message))
      }
      worker.postMessage(picture, [picture])
    })
  }
}

function here(picture: ImageBitmap): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  canvas.getContext('2d')!.drawImage(picture, 0, 0)
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('No picture'))), 'image/jpeg', 0.82))
}
