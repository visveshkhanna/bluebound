import { Group } from 'three/webgpu'
import { expect, test } from 'vitest'
import { createCast } from '../people/cast'
import { Crowd } from '../people/crowd'
import { createWorld, step } from '../sim/step'
import { day } from '../life/minds/fixture'
import { PLACES } from '../site/places'
import { scatter } from './cleanup'
import type { Game } from './game'

test.each(PLACES)('the tide and people at $name leave a repeatable scattered shore', ({ id }) => {
  const { site, env } = day(id)
  const entry = site.info.entries[0]!
  const crowd = new Crowd(7, env, entry, createCast(7))
  const game = {
    site, environment: env, choices: { entry: entry.id }, company: { crowd },
    stage: { groundAt: (x: number, z: number) => env.terrain.heightAt(x, z), waterAt: () => 0, ground: { brokenAt: () => 0.5 } },
  } as unknown as Game
  const make = (seed: number) => scatter(game, new Group(), seed)
  const { pieces, bin } = make(3)
  const positions = (seed: number) => make(seed).pieces.map(p => p.at.toArray())
  expect(positions(3)).toEqual(pieces.map(p => p.at.toArray()))
  if (!site.info.polar) expect(positions(4)).not.toEqual(positions(3))
  expect(pieces.filter(p => p.drift)).toHaveLength(site.info.pool || site.info.polar ? 0 : 5)
  expect(pieces.filter(p => p.name === 'Gold ring')).toHaveLength(site.info.polar ? 0 : 1)
  expect(pieces.filter(p => p.name === 'Bottle' || p.name === 'Can').length).toBeGreaterThan(site.info.polar ? -1 : site.info.pool ? 1 : 3)
  expect(Math.hypot(bin.at.x - entry.x, bin.at.z - entry.z)).toBeGreaterThan(2)
  expect(bin.at.y).toBeGreaterThan(0)
})

test('the guard climbs down and reaches a wildlife call without treating it as a swimmer casualty', () => {
  const { env, info } = day('hanauma-bay')
  const entry = info.entries[0]!
  const crowd = new Crowd(7, env, entry, createCast(7))
  const guard = crowd.people.find(p => p.member.guard)!
  const target = crowd.beach.find(entry, h => h < -1)[0]!
  const world = createWorld()
  guard.duty!.wildlife = { ...target, y: -0.3 }
  guard.duty!.stage = 'down'
  for (let i = 0; i < 60 * 60; i++) {
    crowd.think(world)
    step(world, crowd.intents, env)
    crowd.settle()
    if (guard.gesture === 'point' && !guard.lifted) break
  }
  const p = guard.body.position
  expect(Math.hypot(p.x - target.x, p.z - target.z)).toBeLessThan(2.5)
  expect(guard.lifted).toBe(0)
  expect(crowd.cues.some(c => c.kind === 'rescued')).toBe(false)
}, 20000)
