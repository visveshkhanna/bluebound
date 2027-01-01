import { expect, test } from 'vitest'
import type { Game } from './game'
import { createProfile } from './profile'
import { boardsOf, practice, surfs } from './surf'

const play = (swimmer: object, activity = 'surf', id = 'waimea-bay') =>
  ({ controls: { activity }, swimmer: { mode: 'surface', ...swimmer }, site: { info: { id } } }) as unknown as Game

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

test('practice always helps, less and less, and never past the best', () => {
  const ride = { seconds: 10, waveHeight: 2 }
  const first = practice(0, ride)
  expect(first).toBeGreaterThan(0.01)
  expect(practice(0.8, ride) - 0.8).toBeLessThan(first / 3)
  let skill = 0
  for (let i = 0; i < 2000; i++) skill = practice(skill, ride)
  expect(skill).toBeLessThanOrEqual(1)
  expect(skill).toBeGreaterThan(0.95)
})
