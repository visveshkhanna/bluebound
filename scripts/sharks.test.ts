import { readFileSync } from 'node:fs'
import { PerspectiveCamera, Texture, Vector3, type SkinnedMesh } from 'three/webgpu'
import { uniform } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { TICK, type Creature } from '../src/sim/types'
import { sharks } from '../src/view/life/large/sharks'
import type { Stage } from '../src/view/stage'

// Run the real meshes and skinning without a browser image decoder.
beforeAll(() => {
  vi.stubGlobal('self', globalThis)
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 1, height: 1 }))
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation((url) => {
    const bytes = readFileSync('public/' + url.slice(url.indexOf('life/')))
    return new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  })
})

afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function scene(species: string) {
  const animal: Creature = {
    id: 'one', species, length: 3, yaw: 0, pitch: 0, roll: 0, jaw: 0, beat: 0, since: 0,
    position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 1 }, mood: 'cruise', health: 1, stamina: 1,
  }
  const light = { ambient: uniform(new Vector3(1, 1, 1)) } as Stage['light']
  const layer = await sharks({ noise: new Texture(), light, waterAt: () => 0 } as Stage, () => [animal])
  const camera = new PerspectiveCamera()
  const focus = new Vector3()
  const mesh = layer.object.getObjectByName('near') as SkinnedMesh
  function draw(tick: number) {
    layer.update!({ time: tick * TICK, dt: TICK, camera, focus, light })
    layer.object.updateMatrixWorld(true)
  }
  draw(0)
  return { animal, camera, mesh, draw }
}

test.each(['Leopard shark', 'Tiger shark', 'White shark', 'Caribbean reef shark'])('%s opens a real gap between the lips', async (species) => {
  const { animal, mesh, draw, camera } = await scene(species)
  const p = new Vector3()
  const lip = (joint: string) => {
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes
    const bone = mesh.skeleton.bones.findIndex((b) => b.name === joint)
    let front = -Infinity, index = -1
    for (let i = 0; i < position!.count; i++) {
      if (Math.abs(position!.getX(i)) > 0.001 || position!.getZ(i) <= front) continue
      for (let j = 0; j < 4; j++) {
        if (skinIndex!.getComponent(i, j) !== bone || skinWeight!.getComponent(i, j) < 0.99) continue
        front = position!.getZ(i)
        index = i
      }
    }
    expect(index).toBeGreaterThanOrEqual(0)
    return index
  }
  const upper = lip('snout'), lower = lip('jaw')
  const gap = () => mesh.getVertexPosition(upper, p).y - mesh.getVertexPosition(lower, p).y
  expect(Math.abs(gap())).toBeLessThan(0.004)
  animal.jaw = 1
  animal.position.x = 0.1
  draw(1.5)
  const halfway = gap()
  expect(mesh.parent!.position.x).toBeCloseTo(0.05)
  draw(2)
  expect(gap()).toBeGreaterThan(0.024)
  expect(halfway).toBeGreaterThan(0.01)
  expect(halfway).toBeLessThan(gap())
  const near = mesh.geometry.index!.count
  camera.position.z = 15
  draw(3)
  expect(mesh.geometry.index!.count).toBeLessThan(near / 5)
  camera.position.z = 120
  draw(4)
  expect(mesh.parent!.visible).toBe(false)
})

test('the tail beats sideways with a larger stroke in a charge', async () => {
  const { animal, mesh, draw } = await scene('White shark')
  const positions = mesh.geometry.attributes.position!
  let tip = 0
  for (let i = 1; i < positions.count; i++) if (positions.getZ(i) < positions.getZ(tip)) tip = i
  const p = new Vector3()
  function stroke(start: number) {
    let min = Infinity, max = -Infinity
    for (let i = 0; i <= 60; i++) {
      animal.beat = i * Math.PI / 30
      draw(start + i)
      mesh.getVertexPosition(tip, p)
      expect(p.y).toBeCloseTo(positions.getY(tip), 4)
      min = Math.min(min, p.x)
      max = Math.max(max, p.x)
    }
    return max - min
  }
  const cruise = stroke(1)
  animal.velocity.z = 6
  animal.mood = 'charge'
  expect(cruise).toBeGreaterThan(0.04)
  expect(stroke(62)).toBeGreaterThan(1.6 * cruise)
})

test('a warning drops both pectoral fins and hunches the back', async () => {
  const { animal, mesh, draw } = await scene('Caribbean reef shark')
  const positions = mesh.geometry.attributes.position!
  let left = 0, right = 0, nose = 0
  for (let i = 1; i < positions.count; i++) {
    if (positions.getX(i) < positions.getX(left)) left = i
    if (positions.getX(i) > positions.getX(right)) right = i
    if (positions.getZ(i) > positions.getZ(nose)) nose = i
  }
  const point = new Vector3()
  const height = (i: number) => mesh.getVertexPosition(i, point).y
  const port = height(left), starboard = height(right), snout = height(nose)
  animal.mood = 'warn'
  for (let i = 1; i <= 60; i++) draw(i)
  expect(height(left)).toBeLessThan(port - 0.065)
  expect(height(right)).toBeLessThan(starboard - 0.065)
  expect(height(nose)).toBeLessThan(snout - 0.015)
})
