import { Matrix4 } from 'three/webgpu'
import { expect, test } from 'vitest'
import { BONE } from '../character/skeleton'
import { createBoat } from '../../sim/boat'
import { Limbs, type Bather } from './limbs'

const STEP = 1 / 60
const EYE = { x: 0, z: 3 }

/** A body lying 30 cm down whose right hand goes where it is told, over a bed `deep` metres below. */
function bath({ deep = 9, broken = 0 } = {}) {
  const count = { push: 0, foam: 0, drop: 0, bubble: 0, sand: 0 }
  let fastest = 0
  const limbs = new Limbs({
    touch: (_x, _z, _r, push, foam) => {
      count.push += Math.abs(push)
      count.foam += foam
    },
    drop: (_x, _y, _z, _vx, vy) => {
      count.drop++
      fastest = Math.max(fastest, vy)
    },
    mist: () => {},
    bubble: () => count.bubble++,
    sand: () => count.sand++,
    levelAt: () => 0,
    groundAt: () => -deep,
    brokenAt: () => broken,
  })
  const at = new Float32Array(Object.keys(BONE).length * 3)
  const zero = { x: 0, y: -0.3, z: 0 }
  const who: Bather = { id: 'me', position: zero, velocity: { x: 0, y: 0, z: 0 }, yaw: 0, mode: 'surface', prone: 1 }
  const root = new Matrix4()
  let sway = 0
  /** Moves the hand along `path` for `seconds`, and tells what the water did meanwhile. */
  const move = (seconds: number, path: (t: number) => [number, number, number], body = (_t: number) => -0.3) => {
    Object.assign(count, { push: 0, foam: 0, drop: 0, bubble: 0, sand: 0 })
    for (let t = 0; t < seconds; t += STEP) {
      // Hips that do not move at all mean a body that was not posed again.
      sway = 1e-5 - sway
      for (let i = 0; i < at.length; i += 3) at.set([sway, body(t), 0], i)
      at.set(path(t), BONE.fingersR * 3)
      limbs.follow([who], () => ({ posture: { at }, root }), STEP, EYE)
    }
    return { ...count }
  }
  return { limbs, count, move, fastest: () => fastest }
}

test('a body lying still leaves the water alone', () => {
  const still = bath().move(1, () => [0.3, -0.3, 0])
  expect(still).toMatchObject({ foam: 0, drop: 0, sand: 0 })
  expect(still.push).toBeLessThan(0.01)
})

test('a hand going in splashes and drags air down, and one coming out drips', () => {
  const { move } = bath()
  move(0.3, () => [0.3, 0.3, 0])
  const entry = move(0.3, (t) => [0.3, 0.3 - 2 * t, 0])
  expect(entry.drop).toBeGreaterThan(3)
  expect(entry.bubble).toBeGreaterThan(3)
  expect(entry.foam).toBeGreaterThan(0)
  move(2, () => [0.3, -0.3, 0])
  const exit = move(0.8, (t) => [0.3, Math.min(0.3, -0.3 + 2 * t), 0])
  expect(exit.drop).toBeGreaterThan(5)
})

test('a harder entry throws up more', () => {
  const entry = (speed: number) => {
    const { move } = bath()
    move(0.3, () => [0.3, 0.1, 0])
    return move(0.4, (t) => [0.3, Math.max(-0.3, 0.1 - speed * t), 0])
  }
  const [soft, hard] = [entry(0.8), entry(3)]
  expect(hard.drop).toBeGreaterThan(soft.drop * 1.5)
  expect(hard.foam).toBeGreaterThan(soft.foam)
})

test('a hand sweeping low lifts clean sand, but not reef, nor from high above it', () => {
  const sweep = (t: number): [number, number, number] => [0.3 + 1.5 * t, -0.3, 0]
  const over = (bed: { deep: number; broken?: number }) => {
    const { move } = bath(bed)
    move(0.2, () => [0.3, -0.3, 0])
    return move(0.5, sweep).sand
  }
  expect(over({ deep: 0.4 })).toBeGreaterThan(3)
  expect(over({ deep: 0.4, broken: 1 })).toBe(0)
  expect(over({ deep: 1.5 })).toBe(0)
})

test('a plunge grows with speed and size', () => {
  const plunge = (speed: number, size: number) => {
    const { limbs, count, fastest } = bath()
    limbs.plunge(0, 0, speed, size)
    return { ...count, fastest: fastest() }
  }
  const [low, high, child] = [plunge(3, 1), plunge(7, 1), plunge(7, 0.5)]
  for (const k of ['drop', 'bubble', 'fastest'] as const) expect(high[k]).toBeGreaterThan(low[k])
  for (const k of ['drop', 'bubble', 'push'] as const) expect(child[k]).toBeLessThan(high[k])
})

test('a body dropping in plunges without being told to', () => {
  const { move } = bath()
  const fall = (t: number) => 1 - 4 * t
  move(0.1, () => [0.3, 1, 0], () => 1)
  expect(move(0.35, (t) => [0.3, fall(t), 0], fall).bubble).toBeGreaterThan(100)
})

test('a boat washes the water only while it moves', () => {
  const { limbs, count } = bath()
  const boat = createBoat({ x: 1, z: 1, yaw: 0 })
  limbs.wash(boat, STEP)
  expect(count).toMatchObject({ push: 0, foam: 0 })
  limbs.wash({ ...boat, speed: 6 }, STEP)
  expect(count.push).toBeGreaterThan(0)
  expect(count.foam).toBeGreaterThan(0)
})
