import { expect, test, vi } from 'vitest'
import { DAYS } from '../site/fixture'
import { createCraft, takeCraft } from '../sim/craft'
import { createSwimmer, createWorld } from '../sim/step'
import { sit } from '../sim/tube'
import type { Game } from './game'
import { createProfile } from './profile'
import { tubing } from './tubing'

vi.mock('../view/river/tubes', () => ({ Tubes: class {} }))

test('a float still counts towards the current profile after a storage refresh', () => {
  const { site, env } = DAYS.find(d => d.info.id === 'ginnie-springs')!
  const swimmer = createSwimmer('me', site.info.entries[0]!, env)
  const profile = createProfile()
  const game = { environment: env, site, swimmer, profile, stage: { add() {} }, human: {}, hud: { say() {} } }
  const river = tubing(game as unknown as Game)
  sit(swimmer)
  profile.totals = { tubed: 40 }
  swimmer.tube!.metres = 12
  river.tick!()
  expect(profile.totals.tubed).toBe(52)
})

test('boarding a kayak releases the tube so it cannot override paddling', () => {
  const { site, env } = DAYS.find(d => d.info.id === 'ginnie-springs')!
  const swimmer = createSwimmer('me', site.info.entries[0]!, env)
  const world = createWorld()
  world.crafts = [createCraft('kayak', 180, -36, 0)]
  sit(swimmer)
  takeCraft(world, swimmer, 0, env, { seated: true })
  expect(swimmer.tube).toBeUndefined()
})
