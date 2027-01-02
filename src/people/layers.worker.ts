import { decodeLayers, type Layer } from './pack'

self.onmessage = async ({ data }: MessageEvent<Layer[]>) => {
  const layers = await decodeLayers(data).catch(() => undefined)
  self.postMessage(layers, { transfer: layers?.map(layer => layer.buffer) })
}
