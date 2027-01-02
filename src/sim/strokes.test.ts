import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { gearEffects } from '../game/gear'
import { createProfile } from '../game/profile'
import { createSwimmer, createWorld, step } from './step'
import type { Activity, Intent, Stroke } from './types'
import { abilities, breathe, fresh } from './vitals'

const { site, env } = DAYS.find((d) => d.info.id === 'hanauma-bay')!

interface Plan { stroke?: Stroke; activity?: Activity; depth?: number; pitch?: number; manual?: boolean; vertical?: number }
/** Swims for some seconds. `presses` says at which second of each round a pull and a kick come. */
function swim({ stroke = 'freestyle', activity = 'swim', depth = 0, pitch = 0, manual = true, vertical = 0 }: Plan, round: number, pulls: number[], kicks: number[], seconds = 24) {
  const world = createWorld()
  const s = (world.swimmers.me = createSwimmer('me', site.info.entries[0]!, env))
  const v = (s.vitals = fresh())
  Object.assign(s, { mode: depth ? 'underwater' : 'surface', prone: 1, activity, yaw: 2 })
  Object.assign(s.position, { x: -20, y: env.sea.level - (depth || 0.17), z: 84 })
  const intent: Intent = { forward: manual ? 0 : 1, strafe: 0, vertical, yaw: 2, pitch, fast: false, stroke, activity, byHand: manual, pulls: 0, kicks: 0 }
  const skills = createProfile().skills
  const from = { ...s.position }
  let way = 0
  let effort = 0
  for (let tick = 0; tick < seconds * 60; tick++) {
    const now = (tick % Math.round(round * 60)) / 60
    for (const t of pulls) if (Math.abs(now - t) < 0.001 || Math.round(now * 60) === Math.round(t * 60)) intent.pulls!++
    for (const t of kicks) if (Math.round(now * 60) === Math.round(t * 60)) intent.kicks!++
    const { x, z, y } = s.position
    step(world, { me: intent }, env)
    way += Math.hypot(s.position.x - x, s.position.z - z, s.position.y - y)
    effort += s.effort
    const deep = Math.max(0, env.sea.level - s.position.y)
    abilities(s, v, skills, gearEffects(s.gear), 3, deep)
    breathe(s, v, skills, gearEffects(s.gear), 3, world.time, { depth: deep, fast: false, against: 0, treading: false })
  }
  return { way: way / seconds, effort: effort / (seconds * 60), air: v.air, stamina: v.stamina, s, from, v }
}
const fast = (every: number) => Array.from({ length: Math.round(1 / every) }, (_, i) => i * every)

const mash = fast(0.15)
const WAYS: [string, Plan, number, number[], number[]][] = [
  ['freestyle', {}, 1, [0], [0.1]],
  ['breaststroke', { stroke: 'breaststroke' }, 1.8, [0], [0.65]],
  ['a frog kick under water', { stroke: 'breaststroke', activity: 'freedive', depth: 5 }, 2.4, [0], [0.8]],
  ['long kicks with a pull', { activity: 'freedive', depth: 5 }, 2, [0], [0, 1]],
]

test.each(WAYS)('%s: good rhythm is as fast as swimming for you and easier, and a flurry is neither', (_, plan, round, pulls, kicks) => {
  const assisted = swim({ ...plan, manual: false }, round, [], [], 14)
  const good = swim(plan, round, pulls, kicks, 14)
  const flurry = swim(plan, 1, mash, mash, 14)
  expect(good.way).toBeGreaterThan(assisted.way * 0.94)
  expect(good.effort).toBeLessThan(assisted.effort * 0.6)
  expect(flurry.way).toBeLessThan(good.way * 0.9)
  expect(flurry.effort).toBeGreaterThan(good.effort * 1.8)
  if (!plan.depth) return
  expect(good.air).toBeGreaterThan(assisted.air + 2)
  expect(flurry.air).toBeLessThan(assisted.air)
})

test('in breaststroke the legs wait for the arms', () => {
  const plan: Plan = { stroke: 'breaststroke' }
  expect(swim(plan, 1.8, [0], [0], 14).way).toBeLessThan(0.85 * swim(plan, 1.8, [0], [0.65], 14).way)
})

test('the body does what was asked and no more', () => {
  const still = swim({}, 1, [], [], 4)
  expect(still.way).toBeLessThan(0.35)
  const kicked = swim({ depth: 4 }, 99, [], [0.1], 4).s
  expect(kicked.own!.done).toBe(1)
  const pulled = swim({}, 99, [0.1, 2], [], 1.2).s
  // One arm, and then the other.
  expect(Math.abs(pulled.phase - swim({}, 99, [0.1, 2], [], 4).s.phase)).toBeCloseTo(0.5)
  expect(pulled.legs).toBeCloseTo(0)
})

test('a press just before the last pull is over still counts, and one in the middle of it does not', () => {
  expect(swim({}, 99, [0.1, 0.72], [], 3).s.own!.done).toBe(2)
  expect(swim({}, 99, [0.1, 0.3], [], 3).s.own!.done).toBe(1)
})

test('holding rise or dive still goes up or down, slowly', () => {
  expect(swim({ depth: 4, vertical: 1 }, 1, [], [], 10).s.position.y).toBeGreaterThan(env.sea.level - 1)
  // Strokes go the way that is held, even with the eyes still on the bottom.
  const up = swim({ depth: 6, vertical: 1, pitch: -0.25, activity: 'freedive' }, 1.4, [0], [0.7], 5)
  expect(up.s.position.y - up.from.y).toBeGreaterThan(3)
  expect(swim({ vertical: -1 }, 1, [], [], 6).s.mode).toBe('underwater')
  expect(swim({ pitch: -1.2 }, 1, [0], [0.1], 6).s.position.y).toBeLessThan(env.sea.level - 3)
})

test('with a regulator, or on foot, nothing changes', () => {
  expect(swim({ activity: 'scuba', depth: 5 }, 1, [0], [0], 2).s.own).toBeUndefined()
  expect(swim({ manual: false }, 1, [], [], 2).s.legs).toBeUndefined()
})
