import { expect, test } from 'vitest'
import { fresh } from '../sim/vitals'
import { dive, diveData, equipped } from './dive'
import type { Game } from './game'
import { createProfile } from './profile'
import { trial } from './trial'
import { gearEffects, gearList } from './gear'

test('changing activity borrows the essentials without replacing the saved outfit', () => {
  const saved = { suit: 'full', fins: 'long-fins', mask: 'snorkel', wrist: 'computer', board: 'gun' }
  expect(equipped(saved, 'scuba')).toEqual({
    suit: 'full', fins: 'long-fins', mask: 'mask', wrist: 'computer', tank: 'tank',
  })
  expect(equipped(saved, 'surf')).toEqual({ suit: 'full', wrist: 'computer', board: 'gun' })
  expect(equipped(saved, 'snorkel')).toEqual({ suit: 'full', fins: 'long-fins', mask: 'snorkel', wrist: 'computer' })
  expect(equipped({}, 'snorkel')).toEqual({ mask: 'snorkel', fins: 'short-fins' })
  expect(equipped({}, 'swim')).toEqual({})
})

test('only effects for items in matching slots apply, once each', () => {
  expect(new Set(gearList.map(item => item.id)).size).toBe(gearList.length)
  const bare = gearEffects()
  expect(gearEffects({ mask: 'short-fins' })).toEqual(bare)
  const fins = gearEffects({ fins: 'long-fins' })
  expect(fins.speed).toBeGreaterThan(bare.speed)
  expect(fins.effort).toBeLessThan(bare.effort)
  const scuba = gearEffects(equipped({ fins: 'long-fins', suit: 'full' }, 'scuba'))
  expect(scuba.speed).toBeLessThan(fins.speed)
  expect(scuba.warmth).toBeGreaterThan(fins.warmth)
})

test('the tank and dive computer agree during flight and when limits are off', async () => {
  const swimmer = { activity: 'scuba', position: { x: 0, y: -4, z: 0 }, mode: 'underwater', velocity: { y: 0 }, effort: 0, vitals: fresh() }
  const game = {
    site: { info: {} }, stage: { add() {}, renderer: { domElement: { style: {} } } },
    profile: createProfile(), choices: { activity: 'scuba' }, controls: { activity: 'scuba' },
    settings: { demand: 3 }, environment: { terrain: { heightAt: () => -10 }, sea: { height: () => 0 } },
    world: { time: 1 }, swimmer, mode: 'play', flying: false,
  }
  const feature = await dive(game as unknown as Game)
  feature.arrive!()
  feature.tick!()
  const air = diveData.tank
  expect(air).toBeLessThan(1)
  game.flying = true
  feature.tick!()
  expect(diveData.tank).toBe(air)
  game.flying = false
  trial.limits = false
  try {
    feature.tick!()
    expect(diveData.tank).toBe(air)
    expect(swimmer.vitals.tank).toBe(air)
  } finally {
    trial.limits = true
  }
})

test('changing activity with the keyboard survives a change of entry', async () => {
  const game = {
    site: { info: {} }, stage: { add() {}, renderer: { domElement: { style: {} } } }, hud: { say() {} },
    profile: createProfile(), choices: { activity: 'swim' }, controls: { activity: 'swim' },
    swimmer: { activity: 'swim' },
  }
  const feature = await dive(game as unknown as Game)
  feature.action!('activity')
  expect(game.swimmer.activity).toBe('freedive')
  feature.arrive!()
  expect(game.swimmer.activity).toBe('freedive')
})

test('resuming applies gear chosen after the swim was saved', async () => {
  const game = {
    site: { info: {} }, stage: { add() {}, renderer: { domElement: { style: {} } } },
    profile: createProfile(), choices: { activity: 'swim' }, swimmer: { activity: 'swim', gear: {} },
  }
  game.profile.gear.mask = 'mask'
  const feature = await dive(game as unknown as Game)
  feature.arrive!()
  game.swimmer.gear = {}
  feature.resume!({})
  expect(game.swimmer.gear).toEqual({ mask: 'mask' })
})
