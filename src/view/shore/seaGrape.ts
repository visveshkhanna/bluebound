import { CanvasTexture } from 'three/webgpu'

export function seaGrape(rand: () => number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 768
  const ctx = canvas.getContext('2d')!
  const leaves = []
  for (let i = 0; i < 22; i++) {
    const a = 2.4 * i
    const x = 384 + Math.sin(a) * (195 + rand() * 139)
    const y = 376 + Math.cos(a) * (213 + rand() * 105)
    ctx.strokeStyle = '#61483a'
    ctx.lineWidth = 10
    ctx.beginPath()
    ctx.moveTo(385, 750)
    ctx.quadraticCurveTo(369, 371, x, y)
    ctx.stroke()
    for (let j = 0; j < 18; j++) {
      const t = Math.sqrt(rand())
      leaves.push([384 + (x - 384) * t + rand() * 96 - 48, 384 + (y - 384) * t + rand() * 96 - 48] as const)
    }
  }
  for (const [x, y] of leaves) {
    const r = 24 + rand() * 29
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rand() * Math.PI)
    ctx.scale(1, 0.49 + rand() * 0.6)
    const green = rand() > 0.045
    const light = 18 + rand() * 28
    const hue = green ? 77 + rand() * 21 : 19
    const colour = ctx.createLinearGradient(-r, 0, r, 0)
    for (const [t, k] of [[0, 1], [0.48, 0.8], [0.51, 1.23], [1, 0.94]] as const) {
      colour.addColorStop(t, `hsl(${hue}, ${green ? 34 : 52}%, ${k * light}%)`)
    }
    ctx.fillStyle = colour
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.lineWidth = r * 0.045
    ctx.strokeStyle = '#d68c5e'
    ctx.beginPath()
    ctx.moveTo(0, r)
    ctx.lineTo(0, -r * 0.93)
    ctx.stroke()
    ctx.strokeStyle = '#d9be8c88'
    ctx.lineWidth = 0.95
    for (const side of [-1, 1]) for (let j = -2; j <= 2; j++) {
      const h = j * r * 0.32
      ctx.beginPath()
      ctx.moveTo(0, h)
      ctx.quadraticCurveTo(side * r * 0.51, h + r * 0.07, side * Math.sqrt(r * r - h * h) * 0.89, h - r * 0.19)
      ctx.stroke()
    }
    ctx.restore()
  }
  return new CanvasTexture(canvas)
}
