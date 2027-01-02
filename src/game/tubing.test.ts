import { expect, test, vi } from 'vitest'
import { DAYS } from '../site/fixture'
import { createCraft, takeCraft } from '../sim/craft'
import { createSwimmer, createWorld, step } from '../sim/step'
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

test('the current alone carries a tube to where the bus waits', { timeout: 120_000 }, () => {
  const { site, env } = DAYS.find(d => d.info.id === 'ginnie-springs')!
  const world = createWorld()
  const swimmer = createSwimmer('me', site.info.entries[0]!, env)
  world.swimmers.me = swimmer
  const say = vi.fn()
  const game = { environment: env, site, swimmer, world, profile: createProfile(), stage: { add() {} }, human: {}, hud: { say }, events: { send() {} }, save() {}, settings: { units: 'metric' } }
  const river = tubing(game as unknown as Game)
  const [, top, , next] = env.sea.river!.channel(12)
  Object.assign(swimmer.position, { x: top!.x, y: 0, z: top!.z })
  sit(swimmer)
  const yaw = Math.atan2(top!.x - next!.x, top!.z - next!.z)
  for (let n = 0; n < 60 * 60 * 35 && !say.mock.calls.length; n++) {
    step(world, { me: { board: false, forward: 0, strafe: 0, vertical: 0, yaw, pitch: 0, fast: false, stroke: 'freestyle', activity: 'swim' } }, env)
    river.tick!()
  }
  expect(say).toHaveBeenCalledWith(expect.stringContaining('end of the float'), 6)
  expect(swimmer.tube!.metres).toBeGreaterThan(700)
})
