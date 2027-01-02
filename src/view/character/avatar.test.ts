import { expect, test } from 'vitest'
import { leftOut } from './avatar'

const centre = { x: 0, y: -3, z: 0 }
/** From the middle to the shoulder joint of the narrower body. */
const SHOULDER = 0.172
const lying = { x: 0, y: -2.9, z: -0.7 }

test('the view from the eyes of someone lying leaves out the chest, and the upper arms too when they hang', () => {
  expect(leftOut(lying, centre, 0, -0.35)).toBeGreaterThan(SHOULDER + 0.1)
  expect(leftOut(lying, centre, 0, 0.45)).toBeLessThan(SHOULDER)
  expect(leftOut(lying, centre, 0, 0.45)).toBeGreaterThan(0)
})

test('the body is whole for someone upright, and for someone who looks back over a shoulder', () => {
  expect(leftOut({ x: 0, y: -2.3, z: -0.1 }, centre, 0, -0.35)).toBe(-1)
  for (const yaw of [Math.PI / 2, Math.PI, -Math.PI / 2]) expect(leftOut(lying, centre, yaw, -0.35), `${yaw}`).toBe(-1)
})

test('rolling past vertical during a dive cannot expose the shoulder', () => {
  for (const z of [-0.05, 0, 0.05]) expect(leftOut({ x: 0, y: -3.7, z }, centre, 0, 0.4)).toBeGreaterThan(SHOULDER)
})
