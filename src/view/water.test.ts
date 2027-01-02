import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { expect, test } from 'vitest'
import { wedgesIn } from './water'

const WEDGES = 32

function view(yaw: number, pitch: number, roll = 0): PerspectiveCamera {
  const camera = new PerspectiveCamera(58, 16 / 9, 0.08, 9000)
  camera.position.set(40, 1.5, -25)
  camera.rotation.set(pitch, yaw, roll, 'YXZ')
  camera.updateMatrixWorld()
  return camera
}

test('no part of the sea in view is left out, whichever way the eye looks', () => {
  const p = new Vector3()
  for (let yaw = -3.1; yaw < 3.2; yaw += 0.37) {
    for (const pitch of [-1.5, -0.8, -0.3, 0, 0.4, 1, 1.5]) {
      for (const roll of [0, 0.5]) {
        const camera = view(yaw, pitch, roll)
        const { first, count } = wedgesIn(camera)
        for (let a = 0; a < 2 * Math.PI; a += 0.05) {
          for (const far of [0.5, 5, 60, 900]) {
            for (const y of [-3, 0, 5]) {
              p.set(40 + Math.cos(a) * far, y, -25 + Math.sin(a) * far).project(camera)
              const shown = Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z > -1 && p.z < 1
              if (!shown) continue
              const wedge = Math.floor((a / (2 * Math.PI)) * WEDGES)
              expect((wedge - first + WEDGES) % WEDGES).toBeLessThan(count)
            }
          }
        }
      }
    }
  }
})

test('the sea behind a level eye is not drawn', () => {
  expect(wedgesIn(view(1, 0)).count).toBeLessThan(WEDGES * 0.6)
})
