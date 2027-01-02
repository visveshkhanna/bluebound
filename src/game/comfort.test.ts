import { expect, test, vi } from 'vitest'
import { frightening } from '../life/calm'
import { Herd } from '../life/minds/herd'
import { createWorld } from '../sim/step'
import type { Intent } from '../sim/types'
import { DAYS } from '../site/fixture'
import type { Game } from './game'
import { gentle, goals } from './goals'
import { safeSurface } from './return'
import { shallows } from './shallows'

test('calm places have no threatening animals in the world or distant views', () => {
  for (const { site } of DAYS) {
    const herd = new Herd(site, 7)
    const world = createWorld()
    herd.calm = true
    herd.enter(world)
    expect(herd.summon(world, 'Tiger shark', { x: 0, z: 0, yaw: 0 })).toBeUndefined()
    expect([...herd.drawn, ...Object.values(world.creatures!)].some(a => frightening(a.species))).toBe(false)
  }
  for (const goal of goals) {
    const calm = gentle(goal)
    expect(calm.steps.length).toBe(goal.steps.length)
    expect([calm.name, calm.story ?? '', ...calm.steps.map(s => s.text)].some(frightening)).toBe(false)
  }
})

test('a deep drop turns a swimmer back gradually and prevents a deep or obstructed return', async () => {
  const position = { x: 0, z: 0, yaw: 0 }
  const terrain = { heightAt: () => position.z - 3, roofAt: () => Infinity }
  const say = vi.fn()
  const game = {
    settings: { shallow: true, calmAnimals: true }, world: createWorld(), herd: { animals: [] },
    swimmer: { position }, hud: { say }, environment: {
      terrain, sea: { level: 0, height: () => 0 }, bounds: { water: [[-20,-20], [20,-20], [20,20], [-20,20]] },
    },
  } as unknown as Game
  const guard = await shallows(game)
  const input = { yaw: 0, forward: 1, strafe: 0, vertical: 0 } as Intent
  expect(safeSurface(game, position)).toBe(true)
  expect(guard.intent!(input)).toBe(input)
  position.z = -2
  expect(guard.intent!(input).forward).toBe(0)
  position.z = -4
  expect(guard.intent!(input).forward).toBe(-1)
  expect(say).toHaveBeenCalledOnce()
  expect(safeSurface(game, position)).toBe(false)
  // With the sea two metres lower the same bottom is within reach again.
  Object.assign(game.environment.sea, { level: -2, height: () => -2 })
  position.z = -2.5
  expect(safeSurface(game, position)).toBe(true)
  expect(guard.intent!(input)).toBe(input)
  game.settings.shallow = false
  terrain.roofAt = () => 2
  expect(safeSurface(game, position)).toBe(false)
})

test('a craft is brought back from deep water, and the boat is not boarded', async () => {
  const position = { x: 0, z: 0 }
  const craft = { x: 0, z: 0, vx: 0, vz: 0 }
  const say = vi.fn()
  const world = Object.assign(createWorld(), { crafts: [craft], boats: [{ x: 3, z: 0 }] })
  const swimmer: { position: typeof position; mode: string; crew?: object } = { position, mode: 'surface', crew: { craft: 0, phase: 'ride' } }
  const game = {
    settings: { shallow: true }, world, swimmer, hud: { say }, site: { info: { entries: [{ id: 'a', x: 0, z: 0 }] } }, choices: { entry: 'a' },
    environment: { terrain: { heightAt: () => position.z - 3 }, sea: { level: 0 } },
  } as unknown as Game
  const guard = await shallows(game)
  const input = { yaw: 0, forward: 1, strafe: 0, vertical: 0, board: true } as Intent
  guard.intent!(input)
  position.z = -4
  for (let i = 0; i < 60; i++) {
    craft.vz -= 0.03
    guard.intent!(input)
  }
  expect(craft.vz).toBeGreaterThan(0.5)
  delete swimmer.crew
  position.z = 0
  expect(guard.intent!(input).board).toBe(false)
})
