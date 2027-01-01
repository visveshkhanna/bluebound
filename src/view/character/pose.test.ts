import { Quaternion, Vector3 } from 'three/webgpu'
import { expect, test } from 'vitest'
import * as clips from './clips'
import { createPose, mixPose, type Pose } from './pose'
import { reach } from './rig'

const ARM = [0.29, 0.255] as const
const solved = { upper: new Quaternion(), lower: new Quaternion() }

function wrist(x: number, y: number, z: number, pole: Vector3): Vector3 {
  reach(new Vector3(x, y, z), pole, ARM, false, solved)
  const upper = new Vector3(0, -ARM[0], 0).applyQuaternion(solved.upper)
  return upper.add(new Vector3(0, -ARM[1], 0).applyQuaternion(solved.lower))
}

test('a limb reaches its target, and stretches towards one that is too far', () => {
  const near = wrist(0.1, 0.2, -0.3, new Vector3(1, 0.3, 0))
  expect(near.distanceTo(new Vector3(0.1, 0.2, -0.3))).toBeLessThan(1e-6)
  const far = wrist(0, 2, 0, new Vector3(1, 0, 0))
  expect(far.length()).toBeCloseTo(ARM[0] + ARM[1], 2)
  expect(far.normalize().y).toBeCloseTo(1)
})

test('an arm hanging straight down matches the modelled body', () => {
  reach(new Vector3(0, -0.544, 0), new Vector3(0, 0, 1), ARM, false, solved)
  expect(solved.upper.angleTo(new Quaternion())).toBeLessThan(0.1)
})

const strokes = {
  freestyle: (p: Pose, t: number) => clips.freestyle(p, t, 1),
  breaststroke: clips.breaststroke,
  'flutter kick': (p: Pose, t: number) => clips.flutterKick(p, t, 1),
  'underwater breaststroke': clips.underwaterBreaststroke,
}
test.each(Object.entries(strokes))('%s moves the limbs, not the body, up and down', (_, clip) => {
  const pose = createPose()
  const bends = Array.from({ length: 120 }, (_, i) => {
    clip(pose, i / 120)
    return pose.trunk.lean + pose.trunk.flex + pose.trunk.pike
  })
  expect(Math.max(...bends) - Math.min(...bends)).toBeLessThan(0.25)
})

const cyclic: [string, (pose: Pose, phase: number) => void][] = [
  ['walk', (p, t) => clips.walk(p, t, 1.3)],
  ['run', (p, t) => clips.run(p, t, 2.5)],
  ['freestyle', (p, t) => clips.freestyle(p, t, 1)],
  ['breaststroke', clips.breaststroke],
  ['flutter kick', (p, t) => clips.flutterKick(p, t, 1)],
  ['underwater breaststroke', clips.underwaterBreaststroke],
]

test.each(cyclic)('%s moves smoothly, including where its cycle repeats', (_, clip) => {
  const steps = 240
  const last = createPose()
  const pose = createPose()
  clip(last, 0)
  for (let i = 1; i <= steps; i++) {
    clip(pose, i / steps)
    for (const side of ['right', 'left'] as const) {
      for (const [a, b] of [['handX', 'handY'], ['handZ', 'footX'], ['footY', 'footZ']] as const) {
        expect(Math.hypot(pose[side][a] - last[side][a], pose[side][b] - last[side][b])).toBeLessThan(0.05)
      }
    }
    mixPose(last, pose, 1)
  }
})

/** Hand speed towards the feet, averaged over the part of the cycle in which the body speeds up. */
function press(clip: (pose: Pose, phase: number) => void, from: number, to: number, side: 'right' | 'left'): number {
  const a = createPose()
  const b = createPose()
  clip(a, from)
  clip(b, to)
  return a[side].handY - b[side].handY
}

test('hands press backwards while the body speeds up', () => {
  const crawl = (p: Pose, t: number) => clips.freestyle(p, t, 1)
  const pulls = [0, 0.5].map((t) => Math.max(press(crawl, t, t + 0.25, 'right'), press(crawl, t, t + 0.25, 'left')))
  for (const pull of pulls) expect(pull).toBeGreaterThan(0.3)
  expect(press(clips.underwaterBreaststroke, 0.15, 0.42, 'right')).toBeGreaterThan(0.5)
})

test('no two cycles are quite alike, yet one runs into the next', () => {
  const feel = (cycle: number): clips.Feel => ({ hard: 0.3, cycle, seed: 0.4 })
  const pose = (cycle: number, phase: number) => {
    const p = createPose()
    clips.freestyle(p, phase, 1, feel(cycle))
    return p
  }
  const apart = (a: Pose, b: Pose) => Math.hypot(a.right.handX - b.right.handX, a.right.handY - b.right.handY, a.right.handZ - b.right.handZ)
  const differ = Array.from({ length: 20 }, (_, i) => apart(pose(3, i / 20), pose(4, i / 20)))
  expect(Math.max(...differ)).toBeGreaterThan(0.004)
  expect(Math.max(...differ)).toBeLessThan(0.15)
  expect(apart(pose(3, 0.9999), pose(4, 0))).toBeLessThan(0.01)
})
