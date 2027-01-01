// With Vite on port 5302, run node scripts/sharks.mjs /tmp/sharks [white|tiger|reef|leopard] [gpu|gl].
import { chromium } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const [, , folder, only, backend] = process.argv
const subjects = {
  white: ['White shark', 4.2], tiger: ['Tiger shark', 3.5],
  reef: ['Caribbean reef shark', 2], leopard: ['Leopard shark', 1.4],
}
const views = {
  side: [0.91, 0, 0, 0, 0, 0],
  closed: [0.30, -0.06, 0.55, 0.38, -0.025, 0],
  quarter: [0.31, -0.015, 0.64, 0.32, -0.01, 0.12],
  front: [0, -0.065, 0.725, 0.42, -0.025, 1],
  bite: [0.31, -0.04, 0.56, 0.38, -0.015, 1],
  below: [0.10, -0.56, 0.63, 0.30, -0.03, 0.54],
  top: [0.03, 1.53, 0.04, 0, 0, 0],
  distant: [0, 0, 0, 0, 0, 0],
  warn: [0.77, 0.15, 0.48, 0.12, -0.01, 0.17],
}
await mkdir(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: false })
try {
  for (const renderer of backend ? [backend] : ['gpu', 'gl']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const errors = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
      if (['error', 'warning'].includes(msg.type())) console.log(msg.text().slice(0, 900))
    })
    page.on('pageerror', (error) => errors.push(error))
    await page.goto('http://127.0.0.1:5302/?site=waimea-bay' + (renderer === 'gl' ? '&webgl' : ''))
    await page.waitForFunction(() => window.bluebound?.fish, undefined, { timeout: 90000 })
    await page.addStyleTag({ content: '#app > :not(canvas) { display:none !important }' })
    const actual = await page.evaluate(async (subjects) => {
      const { sharks } = await import('/src/view/life/large/sharks.ts')
      const { stage, game, world, teleport } = window.bluebound
      const position = { x: -480, y: -3.5, z: 80 }
      teleport(position.x - 9, position.z + 6, position.y)
      const animals = Object.entries(subjects).map(([id, [species, length]]) => ({
        id, species, position, length, velocity: { x: 0, y: 0, z: 1.2 }, jaw: 0,
        beat: 0, yaw: 0, pitch: 0, roll: 0, mood: 'cruise', since: world.time, health: 1, stamina: 1,
      }))
      let cast = animals
      const layer = await sharks(game.stage, () => cast)
      await stage.prepare(layer.object, window.bluebound.camera)
      stage.add(layer)
      window.pose = (id, name, [x, y, z, aim, lift, jaw]) => {
        const animal = animals.find((c) => c.id === id)
        cast = [animal]
        const l = animal.length
        position.y = name === 'top' ? -8 : -3.5
        x = -x
        animal.jaw = jaw
        animal.beat = name === 'front' ? 0 : 2.8
        animal.mood = name === 'warn' ? 'warn' : jaw === 1 ? 'bite' : 'cruise'
        if (name === 'distant') {
          x = 14.4 / l
          y = -4.2 / l
        }
        const yaw = Math.atan2(x, z - aim)
        const pitch = Math.atan2(lift - y, Math.hypot(x, z - aim))
        window.bluebound.setCamera(position.x + x*l, position.y + y*l, position.z + z*l, yaw, pitch)
      }
      return stage.backend
    }, subjects)
    console.log(actual)
    if (actual !== (renderer === 'gpu' ? 'WebGPU' : 'WebGL 2')) throw new Error('Unexpected renderer')
    for (const id of only ? [only] : Object.keys(subjects)) {
      for (const [name, view] of Object.entries(views)) {
        await page.evaluate((args) => window.pose(...args), [id, name, view])
        await page.waitForTimeout(name === 'warn' || name === 'side' ? 1100 : 320)
        await page.screenshot({ path: folder + '/' + renderer + '-' + id + '-' + name + '.png' })
      }
      console.log(id)
    }
    await page.close()
    if (errors.length) throw new Error(errors.join('\n').slice(0, 1000))
  }
} finally {
  await browser.close()
}
