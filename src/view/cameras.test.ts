import { Vector3 } from 'three/webgpu'
import { expect, test } from 'vitest'
import { createBoat, point } from '../sim/boat'
import { createSwimmer } from '../sim/step'
import type { Character } from './character/character'
import { CameraRig } from './cameras'

test.each(['surface', 'underwater'] as const)('a boat never swallows the camera of a swimmer beside it: %s', (mode) => {
  const boat = createBoat({ x: 0, z: 0, yaw: 0.6 })
  const terrain = { heightAt: () => -8 }
  const s = createSwimmer('me', { x: 0, z: 0, facing: [0, 1] } as never, { terrain } as never)
  s.mode = mode
  s.prone = 1
  const around = { dt: 1 / 60, time: 0, groundAt: () => -8, waterAt: () => 0 }
  for (const [side, aft] of [[1.8, 0], [-1.8, 1], [0, 4.4], [2.5, -3]] as const) {
    const at = point(boat, side, aft)
    const centre = new Vector3(at.x, mode === 'surface' ? -0.1 : -1.5, at.z)
    const rig = new CameraRig()
    rig.boats = [boat]
    for (let i = 0; i < 360; i++) {
      rig.update(s, { centre, eye: centre } as Character, (i * Math.PI) / 90, -0.1, around)
      const { x, y, z } = rig.camera.position
      const across = Math.abs(x * Math.cos(boat.yaw) - z * Math.sin(boat.yaw))
      const along = Math.abs(x * Math.sin(boat.yaw) + z * Math.cos(boat.yaw))
      if (across < 1.3 && along < 3.5) expect(y > 1.9 || y < -0.9, `${side} ${aft} ${i}: ${y}`).toBe(true)
    }
  }
})

test('the view from the eyes turns a little towards something unseen, and not with reduced motion', () => {
  const s = createSwimmer('me', { x: 0, z: 0, facing: [0, 1] } as never, { terrain: { heightAt: () => -8 } } as never)
  const at = new Vector3(0, -2, 0)
  const turned = (view: 'first' | 'third', reducedMotion: boolean) => {
    const rig = Object.assign(new CameraRig(), { view, reducedMotion, aside: 0.17 })
    for (let i = 0; i < 180; i++) rig.update(s, { centre: at, eye: at } as Character, 0, 0, { dt: 1 / 60, time: 0, groundAt: () => -8, waterAt: () => 0 })
    return rig.camera.rotation.y
  }
  expect(turned('first', false)).toBeCloseTo(0.17, 2)
  expect(turned('first', true)).toBe(0)
  expect(turned('third', false)).toBe(0)
})

test('the eyes stay above the water while swimming, and go down with the swimmer who looks down to dive', () => {
  const s = createSwimmer('me', { x: 0, z: 0, facing: [0, 1] } as never, { terrain: { heightAt: () => -8 } } as never)
  Object.assign(s, { mode: 'surface', prone: 1 })
  const eye = new Vector3(0, -0.1, -0.7)
  const height = (pitch: number) => {
    const rig = Object.assign(new CameraRig(), { view: 'first' })
    rig.update(s, { centre: new Vector3(0, -0.2, 0), eye } as Character, 0, pitch, { dt: 1 / 60, time: 0, groundAt: () => -8, waterAt: () => 0 })
    return rig.camera.position.y
  }
  for (const pitch of [0.3, 0, -0.55]) expect(height(pitch), `${pitch}`).toBeCloseTo(0.14)
  for (const pitch of [-0.85, -1.2, -1.5]) expect(height(pitch), `${pitch}`).toBeCloseTo(eye.y)
})

test('a release at depth comes into view beside the swimmer and the camera returns afterwards', () => {
  const s = createSwimmer('me', { x: 0, z: 0, facing: [0, 1] } as never, { terrain: { heightAt: () => -8 } } as never)
  Object.assign(s, { mode: 'surface', prone: 1 })
  const centre = new Vector3(0, -0.2, 0)
  const rig = new CameraRig()
  const turtle = new Vector3(1, -4, -18)
  const frame = () => rig.update(s, { centre, eye: centre } as Character, 0, -0.4, { dt: 1 / 60, time: 0, groundAt: () => -8, waterAt: () => 0 })
  frame()
  rig.watch(turtle, 2, 3.8, 0)
  frame()
  expect(rig.camera.position.y).toBeLessThan(-0.5)
  for (let i = 0; i < 90; i++) frame()
  expect(rig.camera.position.x).toBeGreaterThan(turtle.x + 3)
  expect(rig.camera.position.distanceTo(turtle)).toBeCloseTo(3.8, 1)
  const point = turtle.clone().project(rig.camera)
  expect(Math.hypot(point.x, point.y)).toBeLessThan(0.05)
  expect(rig.camera.position.y).toBeLessThan(-0.5)
  for (let i = 0; i < 120; i++) frame()
  expect(rig.camera.position.y).toBeGreaterThan(0)
})
