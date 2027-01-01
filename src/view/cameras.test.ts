import { Vector3 } from 'three/webgpu'
import { expect, test } from 'vitest'
import { createBoat, point } from '../sim/boat'
import { createSwimmer } from '../sim/step'
import type { Character } from './character/character'
import { CameraRig } from './cameras'

test.each(['surface', 'underwater'] as const)('a boat never swallows the camera of a swimmer beside it: %s', (mode) => {
  const boat = createBoat({ x: 0, z: 0, yaw: 0.6 })
  const terrain = { heightAt: () => -8 }
  const s = createSwimmer('me', { position: [0, 0], facing: [0, 1] } as never, { terrain } as never)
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
