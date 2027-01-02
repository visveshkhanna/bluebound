import { readFileSync } from 'node:fs'
import { Vector3 } from 'three/webgpu'
import { expect, test } from 'vitest'
import { createSwimmer } from '../../sim/step'
import type { Environment } from '../../sim/types'
import { Animator } from './animator'
import { loadMotions } from './motion'
import { Build } from './posture'
import { Rig } from './rig'
import { BONE } from './skeleton'

const motions = loadMotions('data:application/octet-stream;base64,' + readFileSync('public/people/motion.bin').toString('base64'))

test.each(['walk', 'wade', 'surface', 'underwater'])('fingers meet the find before lifting it in %s', async mode => {
  const bin = readFileSync('public/people/woman.bin')
  const build = new Build(JSON.parse(bin.subarray(4, 4 + bin.readUInt32LE(0)).toString()).joints, 1.72)
  const animator = new Animator('woman', build, new Rig(build), await motions)
  const prone = Number(mode === 'surface' || mode === 'underwater')
  const groundAt = () => mode === 'surface' ? -4 : 0
  const waterAt = () => mode === 'walk' ? -1 : mode === 'wade' ? 0.6 : mode === 'surface' ? 0.2 : 4
  const env = { terrain: { heightAt: groundAt }, sea: { height: waterAt } } as unknown as Environment
  const s = createSwimmer('me', { x: 0, z: 0, id: 'a', name: 'a', facing: [0, -1] }, env)
  Object.assign(s, { mode, prone, grounded: !prone, height: build.height })
  s.position.y = mode === 'underwater' ? 0.54 : 0
  const gaze = new Vector3(0, mode === 'surface' ? 0.2 : 0.03, -0.65)
  for (let i = 0; i <= 44; i++) {
    animator.pose(s, { time: i / 60, dt: 1 / 60, groundAt, waterAt }, { act: 'stand', seed: 0.5, since: 0, gesture: 'gather', gaze })
  }
  const finger = new Vector3().fromArray(animator.posture.at, BONE.fingersR * 3).applyMatrix4(animator.root)
  const height = (id: number) => new Vector3().fromArray(animator.posture.at, id * 3).applyMatrix4(animator.root).y
  if (!prone) expect(Math.min(height(BONE.shinR), height(BONE.footR))).toBeGreaterThan(-0.02)
  expect(finger.distanceTo(gaze)).toBeLessThan(0.01)
  expect(animator.eye.y).toBeGreaterThan(0.12)
  if (!prone) expect(animator.eye.y).toBeLessThan(1.1)
})
