/** Reading a picture back from the graphics card holds up whoever asks for it, which here is nobody. */
self.onmessage = async ({ data }: MessageEvent<ImageBitmap>) => {
  const canvas = new OffscreenCanvas(data.width, data.height)
  canvas.getContext('2d')!.drawImage(data, 0, 0)
  data.close()
  self.postMessage(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 }))
}
