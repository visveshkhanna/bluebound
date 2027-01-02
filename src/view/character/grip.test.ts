import { test, expect } from 'vitest'
import { BONE } from './skeleton'
import { readFileSync } from 'node:fs'
import { Build, Posture } from './posture'
import { Rig } from './rig'
import { createPose } from './pose'
import { boatPose } from './boat'
import { Matrix4, Vector3 } from 'three/webgpu'
import { HEIGHTS } from '../../people/builds'

test('the palm stays on the steering wheel through either turn for both bodies at every height', () => {
  for (const sex of ['woman', 'man']) {
    const bin = readFileSync('public/people/' + sex + '.bin')
    const build = new Build(
      JSON.parse(bin.subarray(4, 4 + bin.readUInt32LE(0)).toString()).joints,
      sex === 'woman' ? 1.72 : 1.8,
    )
    const rig = new Rig(build),
      posture = new Posture(build)
    for (const { scale: size } of HEIGHTS) for (const steer of [-1, 0, 1]) {
      const p = createPose()
      boatPose(p, createPose(), { phase: 'helm', elapsed: 0, steer, roll: 0, pitch: 0, dive: false }, 0, build, size)
      const mat = new Matrix4().makeRotationX(-p.trunk.lean).setPosition(0, 0.34 + (build.pivot + p.trunk.rise) * size, 0.59).scale(new Vector3(size, size, size))
      rig.apply(p, posture, mat, () => -1, 0)
      posture.solve()
      const joint = (bone: number) => new Vector3().fromArray(posture.at, bone * 3).applyMatrix4(mat)
      const palm = joint(BONE.handR).lerp(joint(BONE.fingersR), 0.7)
      const turn = steer * 0.85
      const rim = new Vector3(0.19 * Math.cos(turn), 1.43 - 0.166 * Math.sin(turn), 0.19 + 0.093 * Math.sin(turn))
      expect(palm.distanceTo(rim)).toBeLessThan(size === 1 ? 0.035 : 0.045)
    }
  }
})
