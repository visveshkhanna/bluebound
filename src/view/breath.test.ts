import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu'
import { vec3 } from 'three/tsl'
import { expect, test } from 'vitest'
import { Events } from '../game/events'
import type { Activity } from '../sim/types'
import { BONE, BONE_COUNT } from './character/skeleton'
import { identity } from './character/posture'
import { Breath } from './breath'
import { Bubbles } from './water/bubbles'
import type { Bather } from './water/limbs'

function bath(activity: Activity) {
  const swimmer: Bather & { activity: Activity } = {
    id: 'visitor', activity, position: new Vector3(2, -2, 0), velocity: new Vector3(), yaw: 0, mode: 'underwater', prone: 1,
  }
  const events = new Events()
  const camera = new PerspectiveCamera()
  const root = new Matrix4().setPosition(2, -2, 0)
  const at = new Float32Array(BONE_COUNT * 3)
  const turn = new Float32Array(BONE_COUNT * 4)
  identity(turn)
  const air: Vector3[] = []
  let drops = 0
  let time = 0
  const sounds: { phase: string; time: number }[] = []
  events.on('regulator', ({ phase }) => sounds.push({ time, phase }))
  const breath = new Breath({
    bathers: [swimmer], figure: () => ({ posture: { at, turn }, root }), waterAt: () => 0,
    bubbles: { focus: new Vector3(), exhale: (x, y, z) => air.push(new Vector3(x, y, z)), pop() {} },
    wakes: { touch() {} }, spray: { drop() { drops++ } },
  }, events)
  function advance(seconds: number) {
    air.length = 0
    for (let i = 0; i < seconds * 60; i++) {
      breath.update({ dt: 1 / 60, camera, focus: camera.position })
      time += 1 / 60
    }
    return air.length
  }
  return { advance, root, at, turn, air, swimmer, sounds, drops: () => drops }
}

test('air follows the posed face of a non-player swimmer, including a turn of the head', () => {
  const { advance, at, turn, air } = bath('swim')
  advance(3)
  at.set([0.22, 0.32, 0], BONE.lids * 3)
  new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2).toArray(turn, BONE.head * 4)
  expect(advance(2)).toBeGreaterThan(8)
  for (const p of air) {
    expect(p.x).toBeGreaterThan(2.15)
    expect(p.x).toBeLessThan(2.18)
    expect(p.y).toBeLessThan(-1.71)
    expect(Math.abs(p.z)).toBeLessThan(0.01)
  }
})

test('a breath hold leaves a trickle between the entry burst and surfacing exhale', () => {
  const { advance, root, swimmer } = bath('freedive')
  const entry = advance(0.5)
  advance(3)
  const holding = advance(0.5)
  expect(holding).toBeGreaterThan(0)
  expect(entry).toBeGreaterThan(holding * 2)
  swimmer.velocity.y = 0.5
  root.setPosition(2, -0.75, 0)
  expect(advance(0.5)).toBeGreaterThan(holding * 2)
  root.setPosition(2, 0.3, 0)
  expect(advance(1)).toBe(0)
})

test('a moving swimmer exhales in pulses at the face after shedding trapped air', () => {
  const { advance, at, air, swimmer } = bath('swim')
  swimmer.velocity.z = -1
  at.set([0, 0.32, 0], BONE.lids * 3)
  advance(1.5)
  let bursts = 0
  for (let i = 0; i < 16; i++) {
    if (advance(0.5) > 12) bursts++
    for (const p of air) expect(p.y).toBeGreaterThan(-1.75)
  }
  expect(bursts).toBeGreaterThanOrEqual(2)
  expect(bursts).toBeLessThanOrEqual(6)
})

test('a snorkeller clears the tube once, then breathes at the surface', () => {
  const { advance, root, swimmer, sounds, drops } = bath('snorkel')
  advance(2)
  root.setPosition(2, 0.22, 0)
  advance(0.3)
  root.setPosition(2, -0.12, 0)
  swimmer.mode = 'surface'
  expect(advance(2)).toBe(0)
  expect(drops()).toBeGreaterThan(0)
  expect(sounds.map(s => s.phase)).toEqual(['clear'])
})

test('regulator clouds are separated by quiet inhalations every four to six seconds', () => {
  const { advance, sounds } = bath('scuba')
  expect(advance(2)).toBeGreaterThan(180)
  advance(1)
  expect(advance(0.8)).toBe(0)
  advance(15)
  expect(sounds.slice(0, 5).map(s => s.phase)).toEqual(['out', 'in', 'out', 'in', 'out'])
  const out = sounds.filter(s => s.phase === 'out')
  for (let i = 1; i < out.length; i++) {
    const interval = out[i]!.time - out[i - 1]!.time
    expect(interval).toBeGreaterThanOrEqual(4)
    expect(interval).toBeLessThanOrEqual(6.017)
  }
})

test('a large bubble breaks the surface once, even after a crowd of small splashes', () => {
  const pool = new Bubbles(vec3(1))
  const eye = new Vector3()
  let rings = 0
  const wakes = { touch() { rings++ } }
  pool.exhale(0, -1, 0, 0, 0, 0, 0.04, 0)
  for (let i = 0; i < 2500; i++) pool.bubble(0, -1, 0, 0, 0, 0, 0.005, 0)
  pool.update(1, eye, 0)
  pool.pop(wakes)
  expect(rings).toBe(0)
  pool.update(2.5, eye, 0)
  pool.pop(wakes)
  pool.pop(wakes)
  expect(rings).toBe(1)
})
