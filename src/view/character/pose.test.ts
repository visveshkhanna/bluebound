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
