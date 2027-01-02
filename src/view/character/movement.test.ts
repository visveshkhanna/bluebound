import { readFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three/webgpu'
import { beforeAll, expect, test } from 'vitest'
import { openPack, unzip } from '../../people/pack'
import { createBoat } from '../../sim/boat'
import { createSwimmer, createWorld, step } from '../../sim/step'
import type { Environment, Intent, Swimmer, World } from '../../sim/types'
import { Animator } from './animator'
import { Clip, type ClipInfo, type Motions } from './motion'
import { Build } from './posture'
import { Rig } from './rig'
import { BONE, BONES, type BoneName } from './skeleton'

type Sex = 'woman' | 'man'
type Ground = (x: number, z: number) => number
interface Scene {
  ground: Ground
  intent: (t: number) => Partial<Intent>
  seconds: number
  setup?: (s: Swimmer, w: World) => void
}

const HZ = 60
const STILL: Intent = { forward: 0, strafe: 0, vertical: 0, yaw: 0, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' }
const SEXES: readonly Sex[] = ['woman', 'man']
const motions: Motions = {}

beforeAll(async () => {
  const url = `data:application/octet-stream;base64,${readFileSync('public/people/motion.bin').toString('base64')}`
  const pack = await openPack<{ clips: Record<string, ClipInfo>; bones: number[] }>(url)
  for (const [name, info] of Object.entries(pack.head.clips))
    motions[name] = new Clip(info, new Int16Array(await unzip(pack.bytes(info.data))), pack.head.bones)
})

const builds = Object.fromEntries(
  SEXES.map((sex) => {
    const bin = readFileSync(`public/people/${sex}.bin`)
    const { joints } = JSON.parse(bin.subarray(4, 4 + bin.readUInt32LE(0)).toString())
    return [sex, new Build(joints, sex === 'woman' ? 1.72 : 1.8)]
  }),
) as Record<Sex, Build>

/** Plays a scene through the real simulation and calls `look` after each frame. */
function play(sex: Sex, scene: Scene, look: (a: Animator, t: number, s: Swimmer) => void): void {
  const build = builds[sex]
  const animator = new Animator(sex, build, new Rig(build), motions)
  const env = {
    terrain: { heightAt: scene.ground, normalAt: (_x: number, _z: number, o: object) => Object.assign(o, { x: 0, y: 1, z: 0 }) },
    sea: { level: 0, height: () => 0, flow: (...a: unknown[]) => Object.assign(a[5] as object, { x: 0, z: 0 }) },
    bounds: { water: [[-500, -500], [500, -500], [500, 500], [-500, 500]], soften: 5, maxLandHeight: 50 },
  } as unknown as Environment
  const world = createWorld()
  const s = (world.swimmers.a = createSwimmer('a', { id: 'a', name: 'a', x: 0, z: 0, facing: [0, -5] }, env))
  s.height = build.height
  scene.setup?.(s, world)
  for (let f = 0; f < scene.seconds * HZ; f++) {
    const time = f / HZ
    step(world, { a: { ...STILL, ...scene.intent(time) } }, env)
    animator.pose(s, { dt: 1 / HZ, time, groundAt: scene.ground, waterAt: () => 0 })
    look(animator, time, s)
  }
}

const afloat = (s: Swimmer) => {
  Object.assign(s, { prone: 1, mode: 'surface', grounded: false })
  s.position.y = -0.17
}
const byBoat = (s: Swimmer, w: World) => {
  afloat(s)
  w.boats = [createBoat({ x: -2.6, z: -1.35, yaw: 0 })]
}
const go = { forward: 1 }
const SCENES: Record<string, Scene> = {
  'walking, running and stopping': { ground: () => 0.5, intent: (t) => (t > 1 && t < 3 ? go : t > 4 && t < 6 ? { ...go, fast: true } : {}), seconds: 8 },
  'wading in until afloat': { ground: (_, z) => Math.max(-4, 0.5 + 0.12 * z), intent: () => go, seconds: 16 },
  'swimming in and standing up': { ground: (_, z) => -1.1 - 0.09 * z, intent: () => go, seconds: 14, setup: afloat },
  'changing stroke and resting': {
    ground: () => -6,
    intent: (t) => (t < 4 ? go : t < 8 ? { ...go, stroke: 'breaststroke' } : t < 10 ? {} : { ...go, fast: true }),
    seconds: 13, setup: afloat,
  },
  'diving down and coming up': { ground: () => -8, intent: (t) => (t < 2 ? go : t < 6 ? { ...go, pitch: -1 } : t < 7 ? {} : { ...go, pitch: 1 }), seconds: 14, setup: afloat },
  'boarding and jumping off': { ground: () => -4, intent: (t) => (t > 0.3 && t < 0.5 ? { board: true } : t > 4.5 && t < 4.7 ? { vertical: 1 } : {}), seconds: 8, setup: byBoat },
}

const point = (a: Animator, bone: BoneName) => new Vector3().fromArray(a.posture.at, BONE[bone] * 3)

test.each(Object.entries(SCENES))('%s never snaps a limb or bends a joint the wrong way', (_, scene) => {
  for (const sex of SEXES) {
    const last = new Float32Array(BONES.length * 4)
    const now = new Quaternion()
    const then = new Quaternion()
    let fastest = 0
    let kneeBack = 0
    let elbowFold = 0
    play(sex, scene, (a, t) => {
      const { local, turn } = a.posture
      for (const [name] of BONES) {
        if (/lids|eye|jaw/.test(name)) continue
        const i = BONE[name] * 4
        if (t > 0) fastest = Math.max(fastest, now.fromArray(local, i).angleTo(then.fromArray(last, i)) * HZ)
      }
      last.set(local)
      for (const side of ['R', 'L'] as const) {
        const hip = point(a, `thigh${side}`)
        const knee = point(a, `shin${side}`)
        const foot = point(a, `foot${side}`)
        // Ahead of the line from hip to ankle, as the thigh itself faces.
        const ahead = new Vector3(0, 0, -1).applyQuaternion(now.fromArray(turn, BONE[`thigh${side}`] * 4))
        const line = foot.clone().sub(hip)
        const off = knee.clone().sub(hip)
        off.addScaledVector(line, -off.dot(line) / line.lengthSq())
        kneeBack = Math.max(kneeBack, -off.dot(ahead))
        const upper = point(a, `fore${side}`).sub(point(a, `arm${side}`))
        const lower = point(a, `hand${side}`).sub(point(a, `fore${side}`))
        elbowFold = Math.max(elbowFold, upper.angleTo(lower))
      }
    })
    expect(fastest, `${sex} joint speed`).toBeLessThan(30)
    expect(kneeBack, `${sex} knee`).toBeLessThan(0.03)
    expect(elbowFold, `${sex} elbow`).toBeLessThan(2.65)
  }
})

test('hands in the water stay flat, in line with the forearm and turned no further than a wrist can', () => {
  const swim: Record<string, [Partial<Intent>, number]> = {
    treading: [{}, -0.17], freestyle: [go, -0.17], sprint: [{ ...go, fast: true }, -0.17], breaststroke: [{ ...go, stroke: 'breaststroke' }, -0.17],
    diving: [{ ...go, pitch: -1 }, -0.17], 'resting below': [{}, -3], kicking: [go, -3], freediving: [{ ...go, activity: 'freedive' }, -3],
    'breaststroke below': [{ ...go, stroke: 'breaststroke' }, -3],
  }
  const degrees = 180 / Math.PI
  const q = new Quaternion()
  for (const sex of SEXES) for (const [name, [intent, y]] of Object.entries(swim)) {
    let bend = 0
    let curl = 0
    let roll = 0
    const setup = (s: Swimmer) => (afloat(s), (s.position.y = y), (s.mode = y < -1 ? 'underwater' : 'surface'))
    play(sex, { ground: () => -12, intent: () => intent, seconds: 8, setup }, (a, t) => {
      if (t < 2) return
      const { local, build } = a.posture
      for (const side of ['R', 'L'] as const) {
        const line = point(a, `hand${side}`).sub(point(a, `fore${side}`))
        bend = Math.max(bend, line.angleTo(point(a, `fingers${side}`).sub(point(a, `hand${side}`))))
        for (const part of ['fingers', 'tips'] as const) curl = Math.max(curl, 2 * Math.acos(Math.min(1, Math.abs(local[BONE[`${part}${side}`] * 4 + 3]!))))
        const axis = new Vector3().fromArray(build.at, BONE[`hand${side}`] * 3).sub(new Vector3().fromArray(build.at, BONE[`fore${side}`] * 3)).normalize()
        q.fromArray(local, BONE[`hand${side}`] * 4)
        const turned = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w)
        roll = Math.max(roll, Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))))
      }
    })
    expect(bend * degrees, `${sex} ${name} wrist`).toBeLessThan(25)
    expect(curl * degrees, `${sex} ${name} fingers`).toBeLessThan(25)
    expect(roll * degrees, `${sex} ${name} forearm`).toBeLessThan(100)
  }
})

test('someone standing about keeps their arms by their sides and their feet still', () => {
  for (const sex of SEXES) {
    const feet: Vector3[] = []
    play(sex, { ground: () => 0.5, intent: () => ({}), seconds: 12 }, (a) => {
      for (const [side, sign] of [['R', 1], ['L', -1]] as const) {
        const out = (point(a, `hand${side}`).x - point(a, `thigh${side}`).x) * sign
        expect(out).toBeGreaterThan(0.05)
        expect(out).toBeLessThan(0.21)
      }
      feet.push(point(a, 'footR').applyMatrix4(a.root))
    })
    const slip = Math.max(...feet.map((f, i) => (i ? f.distanceTo(feet[i - 1]!) * HZ : 0)))
    expect(slip, sex).toBeLessThan(0.25)
  }
})

test.each(SEXES)('running hands swing clear of the hips (%s)', (sex) => {
  let nearest = Infinity
  play(sex, { ground: () => 0.5, intent: () => ({ ...go, fast: true }), seconds: 5 }, ({ posture: { at } }, t) => {
    if (t < 2) return
    for (const side of ['R', 'L'] as const) {
      const [hand, hip] = [BONE[`hand${side}`] * 3, BONE[`thigh${side}`] * 3]
      const level = at[hand + 1]! - at[BONE.hips * 3 + 1]! < 0.16 && at[hand + 2]! - at[BONE.hips * 3 + 2]! > -0.1
      if (level) nearest = Math.min(nearest, Math.abs(at[hand]!) - Math.abs(at[hip]!))
    }
  })
  expect(nearest).toBeGreaterThan(0.11)
  expect(nearest).toBeLessThan(0.3)
})
