import { expect, test, vi } from 'vitest'
import { Buddy } from '../people/buddy'
import { DAYS } from '../site/fixture'
import type { Game } from './game'
import { tours, trailAt } from './tours'

test('the charted tours stay in open swimming water between stops', () => {
  for (const { site } of DAYS) {
    const route = trailAt(site)
    if (!route) continue
    for (const [i, p] of route.stops.entries()) {
      const q = route.stops[i + 1] ?? p
      for (let k = 0; k <= 20; k++) {
        const x = p.x + k * (q.x - p.x) / 20, z = p.z + k * (q.z - p.z) / 20
        expect(site.terrain.heightAt(x, z), site.info.id).toBeLessThan(-1.4)
        expect(site.terrain.roofAt(x, z)).toBe(Infinity)
      }
    }
  }
})

test('a guide waits for the diver, points, and calls off a low-air scuba tour', () => {
  const { site, env } = DAYS.find(d => d.info.id === 'hanauma-bay')!
  const mind = new Buddy()
  const position = { x: 0, y: 0, z: 0 }
  const buddy = { body: { position: { ...position }, velocity: {}, abilities: {} }, intent: {} }
  const game = { site, environment: env, controls: {}, choices: {}, settings: {}, play() {}, hud: { say: vi.fn() },
    world: { time: 1 }, swimmer: { position, vitals: { tank: 1 } }, notebook: { habitat: { stop() {} } }, sound: {},
    company: { buddy }, drop(x: number, z: number) { Object.assign(position, { x, z }) } } as unknown as Game
  const guide = tours(game, () => mind)
  game.outings![1]!.go()
  game.world.time += 4
  guide.tick()
  expect(game.company!.buddy!.gesture).toBe('point')
  game.world.time += 30
  guide.tick()
  expect(mind.order).toBe('guide')
  expect(game.guidance?.name).toContain('2 of 3')
  game.swimmer.vitals!.tank = 0.25
  guide.tick()
  expect(mind.order).toBe('up')
  expect(game.guidance).toBeUndefined()
})
