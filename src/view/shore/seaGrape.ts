import { CanvasTexture } from 'three/webgpu'

export function broadleaf(rand: () => number, grape: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 768
  const ctx = canvas.getContext('2d')!
  const leaves = []
  for (let i = 0; i < 28; i++) {
    const a = 2.4 * i
    const x = 384 + Math.sin(a) * (185 + rand() * 141)
    const y = 336 + Math.cos(a) * (187 + rand() * 96)
    ctx.strokeStyle = '#61483a'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(384, 768)
    ctx.quadraticCurveTo(384, 390, x, y)
    ctx.stroke()
    for (let j = 0; j < (grape ? 17 : 32); j++) {
      const t = 0.33 + 0.67 * Math.sqrt(rand())
      const u = 384 + (x - 384) * t * t
      const v = 768 * (1 - t) ** 2 + 780 * t * (1 - t) + y * t * t
      const angle = Math.atan2(x - 384, 390 - y) + (j % 2 ? 1 : -1) * (0.26 + rand() * 1.54)
      const r = (grape ? 24 : 17) * (0.74 + rand() * 0.95)
      leaves.push({ x: u, y: v, angle, r })
    }
  }
  for (const { x, y, angle, r } of leaves) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.scale((grape ? 0.99 : 0.6) * (0.56 + rand() * 0.55), 1)
    ctx.translate(0, -r)
    const green = rand() > 0.045
    const light = 22 + (1 - y / 768) * 17 + rand() * 25
    const hue = green ? (grape ? 77 : 68) + rand() * 26 : 19
    const colour = ctx.createLinearGradient(-r, 0, r, 0)
    for (const [t, k] of [[0, 1], [0.48, 0.8], [0.51, 1.23], [1, 0.94]] as const) {
      colour.addColorStop(t, `hsl(${hue}, ${green ? (grape ? 34 : 16) : 52}%, ${k * light}%)`)
    }
    ctx.fillStyle = colour
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.lineWidth = r * 0.045
    ctx.strokeStyle = grape ? '#d68c5e' : '#c9cf91aa'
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
