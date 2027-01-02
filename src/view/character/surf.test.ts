import { readFileSync } from 'node:fs'
import { Matrix4, Vector3 } from 'three/webgpu'
import { beforeAll, describe, expect, test } from 'vitest'
import { HEIGHTS } from '../../people/builds'
import { openPack, unzip } from '../../people/pack'
import { BOARDS, boardOf, takeBoard, type Surfing } from '../../sim/surf'
import type { Swimmer } from '../../sim/types'
import { createSwimmer } from '../../sim/step'
import type { Environment } from '../../sim/types'
import { deckAt, halfWidth } from '../boards'
import { Animator } from './animator'
import { Clip, type ClipInfo, type Motions } from './motion'
import { Build } from './posture'
import { Rig } from './rig'
import { BONE, type BoneName } from './skeleton'

type Sex = 'woman' | 'man'
const motions: Motions = {}

beforeAll(async () => {
  const url = `data:application/octet-stream;base64,${readFileSync('public/people/motion.bin').toString('base64')}`
  const pack = await openPack<{ clips: Record<string, ClipInfo>; bones: number[] }>(url)
  for (const [name, info] of Object.entries(pack.head.clips))
    motions[name] = new Clip(info, new Int16Array(await unzip(pack.bytes(info.data))), pack.head.bones)
})

const buildOf = (sex: Sex) => {
  const bin = readFileSync(`public/people/${sex}.bin`)
  const { joints } = JSON.parse(bin.subarray(4, 4 + bin.readUInt32LE(0)).toString())
  return new Build(joints, sex === 'woman' ? 1.72 : 1.8)
}
const builds = { man: buildOf('man'), woman: buildOf('woman') }

const env = {
  terrain: { heightAt: () => -5 },
  sea: { level: 0, height: () => 0 },
} as unknown as Environment

/** Holds one moment of surfing until the body has settled into it. */
function hold(sex: Sex, board: string, moment: Partial<Surfing>, body: Partial<Swimmer> = {}, seconds = 1.5, size = 1) {
  const build = builds[sex]
  const a = new Animator(sex, build, new Rig(build), motions)
  const s = createSwimmer('a', { id: 'a', name: 'a', x: 3, z: 4, facing: [3, 0] }, env)
  Object.assign(s, { mode: 'surface', prone: 1, grounded: false, height: build.height * size }, body)
  s.position.y = 0.2
  const r = takeBoard(s, board)
  r.yaw = s.yaw = 0.7
  Object.assign(r, { at: { x: 3, y: 0.07, z: 4 } }, moment)
  const inBoard = new Matrix4()
  const spot = (bone: BoneName) => new Vector3().fromArray(a.posture.at, BONE[bone] * 3).applyMatrix4(a.root).applyMatrix4(inBoard.copy(a.board!.place).invert())
  const frames = Math.round(seconds * 60)
  for (let f = 0; f <= frames; f++) a.pose(s, { dt: 1 / 60, time: 20 + f / 60, groundAt: () => -5, waterAt: () => 0 })
  return { a, s, r, spot, build }
}

const TALLNESS = [HEIGHTS[0].scale, 1, HEIGHTS[4].scale]
const WHO: Sex[] = ['man', 'woman']
const STANDING = Object.keys(BOARDS).filter((id) => !BOARDS[id]!.prone)

describe.each(WHO)('%s', (sex) => {
  test.each(Object.keys(BOARDS))('lies along the middle of a %s and holds its rails', (id) => {
    const b = boardOf(id)
    for (const size of TALLNESS) {
      const { spot } = hold(sex, id, { phase: 'paddle' }, {}, 1.5, size)
      for (const bone of ['hips', 'chest', 'head'] as const) expect(Math.abs(spot(bone).x), bone).toBeLessThan(0.05)
      expect(spot('chest').y).toBeGreaterThan(0.1)
      expect(spot('chest').y).toBeLessThan(0.4)
      expect(spot('head').z).toBeGreaterThan(-b.length / 2 - 0.12)
      for (const bone of ['handR', 'handL'] as const) {
        const { x, y, z } = spot(bone)
        expect(Math.abs(y - deckAt(b, z)), bone).toBeLessThan(0.07)
        expect(Math.abs(x), bone).toBeLessThan(halfWidth(b, z) + 0.03)
      }
    }
  })

  test.each(STANDING)('stands on the deck of a %s, low and tall, whichever way the board leans', (id) => {
    const b = boardOf(id)
    for (const stance of ['regular', 'goofy'] as const)
      for (const crouch of [0, 0.5, 1])
        for (const lean of [-0.7, 0, 0.7]) {
          const { spot, build } = hold(sex, id, { phase: 'stand', stance, crouch, lean, steer: lean, roll: lean * 0.7 + 0.3, pitch: -0.3 }, { prone: 0 }, 1)
          const front = stance === 'regular' ? 'L' : 'R'
          const back = stance === 'regular' ? 'R' : 'L'
          expect(spot(`foot${front}`).z).toBeLessThan(spot(`foot${back}`).z - 0.5)
          for (const side of ['R', 'L'] as const) {
            const ankle = spot(`foot${side}`), toes = spot(`toes${side}`)
            const what = `${stance} ${crouch} ${lean} ${side}`
            expect(Math.abs(ankle.y - deckAt(b, ankle.z) - build.ankle), what).toBeLessThan(0.02)
            // Heel and toes both touch.
            expect(Math.abs(toes.y - deckAt(b, toes.z)), what).toBeLessThan(0.03)
            expect(Math.abs(ankle.x), what).toBeLessThan(halfWidth(b, ankle.z))
          }
          expect(spot('head').y).toBeGreaterThan(0.7)
        }
  })

  test('sits astride with the legs in the water', () => {
    const { spot } = hold(sex, 'longboard', { phase: 'paddle', sit: 1, pitch: 0.16 })
    expect(spot('footR').y).toBeLessThan(-0.3)
    expect(spot('footL').y).toBeLessThan(-0.3)
    expect(spot('footR').x).toBeGreaterThan(halfWidth(boardOf('longboard'), spot('footR').z))
    expect(spot('head').y).toBeGreaterThan(0.6)
    expect(Math.abs(spot('hips').x)).toBeLessThan(0.06)
  })
})

test('hands pull through the water beside the board, never through it', () => {
  const b = boardOf('longboard')
  const { a, s, spot } = hold('man', 'longboard', { phase: 'paddle' }, { effort: 1 })
  let deep = 0
  for (let f = 0; f < 120; f++) {
    s.phase = f / 120
    a.pose(s, { dt: 1 / 60, time: 30 + f / 60, groundAt: () => -5, waterAt: () => 0 })
    for (const bone of ['handR', 'handL'] as const) {
      const { x, y, z } = spot(bone)
      deep = Math.min(deep, y)
      if (y < 0) expect(Math.abs(x)).toBeGreaterThan(halfWidth(b, z) + 0.02)
    }
  }
  expect(deep).toBeLessThan(-0.17)
})

test('the cord is tied to the back foot', () => {
  const { a, spot } = hold('man', 'shortboard', { phase: 'stand', stance: 'goofy' }, { prone: 0 })
  const ankle = a.board!.ankle!.clone().applyMatrix4(a.board!.place.clone().invert())
  expect(ankle.distanceTo(spot('footL'))).toBeLessThan(0.08)
})
