import { expect, test } from 'vitest'
import { gearEffects } from '../game/gear'
import { createProfile } from '../game/profile'
import { DAYS } from '../site/fixture'
import type { Demand } from '../ui/settings'
import { createSwimmer, createWorld, step } from './step'
import { TICK, type Gear, type Intent } from './types'
import { abilities, breathe, fresh, injure, practice, revive, strain } from './vitals'

function diver(demand: Demand = 3, gear: Gear = {}) {
  const { env, info } = DAYS[0]!
  const s = createSwimmer('me', info.entries[0]!, env)
  s.mode = 'underwater'
  s.prone = 1
  s.activity = 'freedive'
  const v = s.vitals = fresh()
  const { skills } = createProfile()
  const kit = gearEffects(gear)
  const work = { depth: 2, fast: false, against: 0, treading: false }
  let tick = 0
  const advance = (seconds: number) => {
    for (let i = 0; i < seconds / TICK; i++) {
      abilities(s, v, skills, kit, demand, work.depth)
      breathe(s, v, skills, kit, demand, ++tick * TICK, work)
    }
  }
  advance(TICK)
  return { s, v, skills, work, advance, env }
}

test('a quiet hold starts getting urgent before blackout, and recovery takes several breaths', () => {
  const { s, v, advance } = diver()
  expect(s.abilities.maxDepth).toBe(7)
  advance(28)
  expect(strain(v)).toBeGreaterThan(0)
  expect(v.out).toBeUndefined()
  s.mode = 'surface'
  const left = v.air
  advance(2)
  expect(v.air).toBeGreaterThan(left)
  expect(v.air).toBeLessThan(v.airFull * 0.55)
  advance(14)
  expect(v.air).toBe(v.airFull)
  s.mode = 'underwater'
  advance(42)
  expect(v.out?.by).toBe('breath')
  expect(v.out!.at - 44).toBeGreaterThan(35)
  revive(v)
  expect(v.out).toBeUndefined()
  expect(v.air).toBe(v.airFull)
})

test('practice has diminishing returns up to a trained four to five minute hold', () => {
  const { s, v, skills, advance } = diver()
  expect(practice(0, 90)).toBeGreaterThan(practice(0.8, 90) - 0.8)
  skills.breath = skills.depth = skills.calm = practice(0, 9000)
  advance(300)
  expect(s.abilities.maxDepth).toBeGreaterThan(40)
  expect(v.out!.at).toBeGreaterThan(240)
  expect(v.out!.at).toBeLessThan(300)
})

test('effort, fighting a current, depth and panic spend air', () => {
  const still = diver(), deep = diver(), swift = diver(), rip = diver(), calm = diver()
  swift.s.effort = rip.s.effort = 1
  rip.work.against = 0.8
  deep.work.depth = 10
  calm.skills.calm = 1
  for (const d of [still, deep, swift, rip]) d.advance(8)
  expect(deep.v.air).toBeLessThan(still.v.air)
  expect(rip.v.air).toBeLessThan(swift.v.air)
  expect(swift.v.air).toBeLessThan(still.v.air)
  still.advance(26)
  calm.advance(34)
  expect(calm.v.air).toBeGreaterThan(still.v.air)
})

test('fin kicks go farther on less air, and neoprene adds lift', () => {
  const bare = diver(), short = diver(3, { fins: 'short-fins' }), long = diver(3, { fins: 'long-fins', suit: 'full' })
  for (const d of [bare, short, long]) {
    d.s.effort = 1
    d.advance(12)
  }
  expect(long.s.abilities.swimSpeed).toBeGreaterThan(short.s.abilities.swimSpeed)
  expect(short.s.abilities.swimSpeed).toBeGreaterThan(bare.s.abilities.swimSpeed)
  expect(long.v.air).toBeGreaterThan(short.v.air)
  expect(short.v.air).toBeGreaterThan(bare.v.air)
  expect(long.s.abilities.lift!).toBeGreaterThan(bare.s.abilities.lift!)
})

test('a regulator supplies air only until the tank runs out', () => {
  const { s, v, advance } = diver(3, { tank: 'tank' })
  s.activity = 'scuba'
  v.tank = 0.5
  advance(60)
  expect(v.air).toBe(v.airFull)
  expect(v.tank).toBe(0.5)
  v.tank = 0
  advance(10)
  expect(v.air).toBeLessThan(v.airFull)
})

test('sprinting and treading tire the swimmer, and floating restores speed', () => {
  const { s, v, advance, work } = diver()
  s.mode = 'surface'
  const speed = s.abilities.fastSwimSpeed
  work.treading = true
  advance(6)
  expect(v.stamina).toBeLessThan(1)
  work.treading = false
  work.fast = true
  s.effort = 1
  advance(40)
  expect(s.abilities.fastSwimSpeed).toBeLessThan(speed * 0.7)
  s.effort = 0
  advance(26)
  expect(s.abilities.fastSwimSpeed).toBe(speed)
})

test('demand sets progressively harder limits, with no exhaustion, injury or blackout at one', () => {
  const easy = diver(1)
  easy.work.depth = 75
  easy.s.effort = 1
  easy.work.fast = true
  injure(easy.v, 1, 'sting', 0, 1)
  easy.advance(600)
  expect(easy.v).toEqual(fresh())
  expect(easy.s.abilities.maxDepth).toBe(Infinity)
  const times = ([2, 3, 4, 5] as const).map(level => {
    const d = diver(level)
    d.advance(110)
    return d.v.out!.at
  })
  expect(times[0]!).toBeGreaterThan(70)
  expect(times).toEqual([...times].sort((a, b) => b - a))
})

test('an injury heals slowly ashore, a second hit can cause blackout', () => {
  const { s, v, advance } = diver()
  injure(v, 0.3, 'bite', 0, 3)
  advance(10)
  expect(v.health).toBeCloseTo(0.7)
  s.mode = 'walk'
  advance(10)
  expect(v.health).toBeGreaterThan(0.7)
  expect(v.health).toBeLessThan(0.9)
  injure(v, 1, 'bite', 20, 3)
  advance(1)
  expect(v.out?.by).toBe('bite')
})

test('a freediver can push past training depth, slows, then sinks without kicking', () => {
  const { s, env, work, advance, v } = diver()
  const world = createWorld()
  world.swimmers.me = s
  Object.assign(s.position, { x: 230, z: 173, y: -5 })
  const mine: Intent = { forward: 0, strafe: 0, vertical: -1, fast: false, activity: 'freedive', stroke: s.stroke, yaw: 0, pitch: 0 }
  const dive = (seconds: number) => {
    for (let i = 0; i < 60 * seconds; i++) {
      step(world, { me: mine }, env)
      work.depth = -s.position.y
      advance(TICK)
    }
  }
  dive(2)
  const fast = s.velocity.y
  dive(9)
  expect(s.position.y).toBeLessThan(-12)
  expect(s.velocity.y).toBeGreaterThan(fast)
  expect(s.grounded).toBe(false)
  expect(v.health).toBeLessThan(1)
  mine.vertical = 0
  s.velocity.y = 0
  dive(1)
  expect(s.velocity.y).toBeLessThan(0)
})

test('an unlimited dive keeps moving normally all the way to the seabed', () => {
  const { s, env, work, advance } = diver(1)
  const world = createWorld()
  world.swimmers.me = s
  Object.assign(s.position, { x: 40, z: 40, y: -0.5 })
  const mine: Intent = { forward: 0, strafe: 0, vertical: -1, fast: true, activity: 'freedive', stroke: s.stroke, yaw: 0, pitch: 0 }
  for (let i = 0; i < 60 * 70; i++) {
    step(world, { me: mine }, env)
    work.depth = -s.position.y
    advance(TICK)
  }
  expect(s.mode).toBe('underwater')
  expect(s.position.y).toBeLessThan(-10)
  expect(s.grounded).toBe(true)
  expect(s.vitals).toEqual(fresh())
})
