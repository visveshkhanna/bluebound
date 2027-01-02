import { expect, test } from 'vitest'
import { DAYS } from '../site/fixture'
import { createSwimmer } from './step'
import { fresh } from './vitals'
import { DiveCare } from './diveCare'
import { allowance, logDive, newDive } from './scuba'
import type { Intent } from './types'

function dive() {
  const { info, env } = DAYS[0]!
  const s = createSwimmer('me', info.entries[0]!, env)
  s.mode = 'underwater'
  s.vitals = fresh()
  s.activity = 'scuba'
  s.position.y = -2
  return s
}

test('pressure eases on rising, builds more slowly with practice and clears automatically on easy', () => {
  const s = dive(), care = new DiveCare()
  const feel = (skill = 0, demand = 3) => {
    care.step(s, 0, demand, skill, 1, '', false)
    return care.ears
  }
  const novice = feel()
  expect(feel(1)).toBeLessThan(novice)
  s.position.y = -1
  expect(feel()).toBeLessThan(novice)
  s.position.y = -3
  expect(feel()).toBeLessThan(1)
  s.position.y = -4.3
  expect(feel()).toBe(1)
  expect(care.blocked).toBe(true)
  care.clear(s, 2)
  expect(feel()).toBe(0)
  s.position.y = -10
  expect(feel(0, 2)).toBe(0)
})

test('a snorkel needs clearing after a duck dive, a flooded mask clears underwater', () => {
  const s = dive(), care = new DiveCare()
  care.step(s, 0, 3, 0, 1, '', true)
  expect(s.vitals?.flooded).toBe('mask')
  care.clear(s, 1)
  expect(s.vitals?.flooded).toBeUndefined()
  s.activity = 'snorkel'
  s.gear = { mask: 'snorkel' }
  for (let i = 0; i < 60; i++) care.step(s, 0, 3, 0, 2, '', false)
  s.mode = 'surface'
  care.step(s, 0, 3, 0, 3, '', false)
  expect(s.vitals?.flooded).toBe('tube')
  care.clear(s, 3)
  expect(s.vitals?.flooded).toBeUndefined()
})

test('struggling tightens a snag, stillness or a knife frees it and low breath takes priority', () => {
  const s = dive(), care = new DiveCare()
  const advance = (forward: number, ticks: number, time = 1) => {
    for (let i = 0; i < ticks; i++) {
      care.move({ forward } as Intent, 0)
      care.step(s, 0, 5, 0, time, 'Kelp', false)
    }
  }
  advance(1, 90)
  expect(care.tight).toBeGreaterThan(0.5)
  care.clear(s, 2)
  expect(care.snag).toBe('Kelp')
  advance(0, 90)
  expect(care.clear(s, 4)).toBe('Slipped free')
  advance(1, 30, 46)
  s.gear = { knife: 'knife' }
  expect(care.clear(s, 47)).toBe('Cut free')
  s.vitals!.air = 6
  advance(1, 10, 90)
  expect(care.snag).toBe('')
})

test('rounded depth bands, narcosis, missed stops and overstay survive changes of depth', () => {
  expect(allowance(18)).toBe(56 * 60)
  expect(allowance(18.1)).toBe(45 * 60)
  expect(allowance(40)).toBe(9 * 60)
  for (const [depth, stopped, ill] of [[30, false, true], [30, true, false], [70, true, true]] as const) {
    const s = dive(), d = newDive()
    s.position.y = -depth
    logDive(d, s, 0, false)
    expect(d.narcosis).toBeGreaterThan(0)
    s.position.y = -5
    for (let i = 0; i < (stopped ? 10900 : 1); i++) logDive(d, s, 0, false)
    expect(d.narcosis).toBe(0)
    s.mode = 'surface'
    logDive(d, s, 0, false)
    expect(d.ill).toBe(ill)
  }
})

test('drift mode never blocks descent or charges extreme exposure', () => {
  const s = dive(), care = new DiveCare(), log = newDive()
  s.position.y = -230
  care.step(s, 0, 1, 0, 1, 'Kelp', true)
  logDive(log, s, 0, true, 1)
  expect(care.blocked).toBe(false)
  expect(care.snag).toBe('')
  expect(s.vitals?.flooded).toBeUndefined()
  expect(log.narcosis).toBe(0)
  expect(log.noStop).toBe(Infinity)
  expect(log.safetyStop).toBe(0)
  expect(log.tank).toBe(1)
})

test('an early tap extends the next interval, holding keeps equalising without bypassing maximum depth', () => {
  const s = dive(), care = new DiveCare()
  const descend = (depth: number, held: boolean) => {
    care.move({ care: held, vertical: -1 } as Intent, 0)
    s.position.y = -depth
    care.step(s, 0, 3, 0, 1, '', false)
  }
  descend(0.5, false)
  care.clear(s, 1)
  descend(5.5, false)
  expect(care.blocked).toBe(false)
  for (let d = 6; d <= 40; d++) {
    descend(d, true)
    expect(care.ears).toBe(0)
    expect(care.blocked).toBe(d === 40)
  }
})

test('sharing saves the remaining cylinder air while the dive clock keeps running', () => {
  const s = dive(), d = newDive()
  s.vitals!.sharing = true
  d.tank = 0.12
  logDive(d, s, 0, false)
  expect(d.tank).toBe(0.12)
  expect(d.bottomTime).toBeGreaterThan(0)
  s.vitals!.sharing = false
  logDive(d, s, 0, false)
  expect(d.tank).toBeLessThan(0.12)
})

test('a wipeout never asks the rider to equalise', () => {
  const s = dive(), care = new DiveCare()
  Object.assign(s, { ride: { phase: 'wipeout' } })
  s.position.y = -5
  care.step(s, 0, 5, 0, 1, '', false)
  expect(care.ears).toBe(0)
  expect(care.blocked).toBe(false)
})
