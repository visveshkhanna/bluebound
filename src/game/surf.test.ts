import { DAYS } from '../site/fixture'
import { activities } from './activities'
import { expect, test } from 'vitest'
import type { Game } from './game'
import { createProfile } from './profile'
import { boardsOf, surfs } from './surf'

const play = (swimmer: object, activity = 'surf', id = 'waimea-bay') =>
  ({ settings: { shallow: false }, controls: { activity }, swimmer: { mode: 'surface', ...swimmer }, site: { info: DAYS.find(day => day.info.id === id)!.info } }) as unknown as Game

test('shallow water rules cover the rack and an existing ride', () => {
  for (const swimmer of [{}, { ride: { phase: 'carry' } }]) {
    const game = play(swimmer)
    game.settings.shallow = true
    expect(surfs(game)).toBe(false)
    const surf = activities.find(a => a.id === 'surf')!
    expect(surf.allowed(game)).toBe(false)
    expect(surf.why!(game)).toMatch(/deep water/)
  }
})

test('a board is not picked up under water, and not lost there either', () => {
  expect(surfs(play({}))).toBe(true)
  expect(surfs(play({ mode: 'underwater' }))).toBe(false)
  expect(surfs(play({ mode: 'underwater', ride: {} }))).toBe(true)
})

test('nobody surfs from a boat, in another activity or where no waves break', () => {
  expect(surfs(play({ passage: {}, ride: {} }))).toBe(false)
  expect(surfs(play({ ride: {} }, 'swim'))).toBe(false)
  expect(surfs(play({}, 'surf', 'hanauma-bay'))).toBe(false)
})

test('the gun waits for a goal, the other boards do not', () => {
  const profile = createProfile()
  expect(boardsOf({ profile })).toEqual(['softtop', 'longboard', 'shortboard', 'bodyboard'])
  profile.unlocked.push('gun')
  expect(boardsOf({ profile })).toContain('gun')
})

test('a blacked out swimmer cannot take a board and a standing rider cannot switch to diving', () => {
  expect(surfs(play({ vitals: { out: { at: 1 } } }))).toBe(false)
  const dive = activities.find(a => a.id === 'scuba')!
  expect(dive.allowed(play({ ride: { phase: 'stand' } }))).toBe(false)
  expect(dive.allowed(play({ ride: { phase: 'paddle' } }))).toBe(true)
})
