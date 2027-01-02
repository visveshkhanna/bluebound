import { expect, test } from 'vitest'
import { Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3 } from 'three/webgpu'
import { Afar } from './afar'
import type { Head } from './reef'

const rock = (x: number, z: number, r: number): Head => ({ x, y: -2, z, r, h: r, angle: 1, aspect: 1, kind: 8, colour: 0xffffff })
const inCell = (i: number, j: number) => (i === 3 && j === 3 ? [rock(20, 20, 0.9), rock(21, 21, 0.1)] : [])
const sight = 170

/** Size of the large rock, seen from straight above. */
const seen = (afar: Afar, up: number) => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 1000)
  camera.position.set(20, up - 2, 20)
  camera.lookAt(20, -2, 20)
  camera.updateMatrixWorld()
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
  let size = 0
  afar.draw(camera.position, 18, Infinity, () => sight, sight, frustum, new Sphere(), (_kind, _form, rows, at, scale) => {
    if (rows[at + 16]! > 0.5) size = scale
  })
  return size
}

test('a rock grows slowly out of a speck on the way in, and is whole long before it is drawn finely', () => {
  const afar = new Afar(6, inCell, () => ({ r: 1, g: 1, b: 1 }))
  afar.build(new Vector3(20, 0, 20), 200, 0, 1e4, true)
  expect(seen(afar, 160)).toBe(0)
  let last = 0
  for (let up = 160; up > 18; up -= 1) {
    const size = seen(afar, up)
    expect(size - last).toBeGreaterThanOrEqual(0)
    expect(size - last).toBeLessThan(0.02)
    last = size
  }
  expect(seen(afar, 90)).toBe(1)
  expect(seen(afar, 17.9)).toBe(0)
})

test('rocks made late rise instead of appearing', () => {
  const afar = new Afar(6, inCell, () => ({ r: 1, g: 1, b: 1 }))
  const eye = new Vector3(20, 0, 20)
  afar.build(eye, 200, 0, 1e4, false)
  expect(seen(afar, 40)).toBe(0)
  expect(afar.build(eye, 200, 0.3, 1, false)).toBe(true)
  expect(seen(afar, 40)).toBeCloseTo(0.2)
  for (let i = 0; i < 10; i++) afar.build(eye, 200, 0.3, 1, false)
  expect(seen(afar, 40)).toBe(1)
  expect(afar.build(eye, 200, 0.3, 1, false)).toBe(false)
})

test('a stretch of reef is made over several frames and comes out the same', () => {
  const drawn = (afar: Afar) => {
    const rows: number[] = []
    const camera = new PerspectiveCamera(120, 1, 0.1, 1000)
    camera.position.set(18, 30, 18)
    camera.lookAt(18, -2, 18.01)
    camera.updateMatrixWorld()
    const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    afar.draw(camera.position, 0, Infinity, () => 900, 900, frustum, new Sphere(), (_kind, _form, from, at) => rows.push(from[at + 12]!, from[at + 14]!))
    return rows
  }
  let cells = 0
  const slow = (i: number, j: number) => {
    cells++
    const until = performance.now() + 0.3
    while (performance.now() < until);
    return [rock(i * 6 + 3, j * 6 + 3, 1)]
  }
  const grey = () => ({ r: 1, g: 1, b: 1 })
  const eye = new Vector3(18, 0, 18)
  const pieces = new Afar(6, slow, grey)
  let most = 0
  let frames = 0
  do {
    const before = cells
    pieces.build(eye, 10, 0.3, 1, false)
    most = Math.max(most, cells - before)
  } while (++frames < 400 && (drawn(pieces).length < 72 || cells % 36))
  for (let i = 0; i < 10; i++) pieces.build(eye, 10, 0.3, 1, false)
  expect(most).toBeLessThan(12)
  const whole = new Afar(6, slow, grey)
  whole.build(eye, 10, 0, 1e4, true)
  expect(drawn(pieces)).toEqual(drawn(whole))
})
