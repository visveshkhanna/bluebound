import { expect, test, vi } from 'vitest'
import { defaults } from '../input/keys'
import { Buddy } from '../people/buddy'
import { DAYS } from '../site/fixture'
import type { Game } from './game'
import { tours } from './tours'
import { createProfile } from './profile'
import { trailAt } from './trails'

test('the charted tours stay in open swimming water between stops', () => {
  for (const { site } of DAYS) {
    const route = trailAt(site)
    if (!route) continue
    expect(route.stops.length).toBeGreaterThanOrEqual(6)
    expect(route.stops.length).toBeLessThanOrEqual(8)
    let metres = 0
    for (const [i, p] of route.stops.entries()) {
      const q = route.stops[i + 1] ?? p
      metres += Math.hypot(p.x - q.x, p.z - q.z)
      for (let k = 0; k <= 20; k++) {
        const x = p.x + k * (q.x - p.x) / 20, z = p.z + k * (q.z - p.z) / 20
        expect(site.terrain.heightAt(x, z), site.info.id).toBeLessThan(-1.4)
        expect(site.terrain.roofAt(x, z)).toBe(Infinity)
      }
    }
    expect(metres).toBeGreaterThan(250)
    expect(metres).toBeLessThan(335)
  }
})

function outing(scuba = true) {
  const { site, env } = DAYS.find(d => d.info.id === 'hanauma-bay')!
  const mind = new Buddy()
  const position = { x: 0, y: 0, z: 0 }
  const buddy = { body: { position: { ...position }, velocity: {}, abilities: {} }, intent: {} }
  const game = { site, environment: env, controls: {}, choices: {}, settings: { keys: defaults }, play() {}, profile: createProfile(), stage: {}, save() {},
    herd: { animals: [{ position: { x: -167, y: -3, z: -216 }, species: 'Green turtle' }] }, murk: 14, hud: { say: vi.fn() },
    world: { time: 1 }, swimmer: { position, mode: 'surface', vitals: { tank: 1, air: 60, airFull: 60 } }, notebook: { habitat: { stop() {} } }, sound: {},
    company: { buddy }, drop(x: number, z: number) { Object.assign(position, { x, z }) } } as unknown as Game
  const guide = tours(game, () => mind)
  game.outings![scuba ? 1 : 0]!.go()
  function tick(seconds = 1) {
    game.world.time += seconds
    guide.tick()
  }
  return { game, tick, mind, position, b: buddy.body.position, stops: trailAt(site)!.stops }
}

test('a guide waits for descent, points to a live turtle and calls off a low-air dive', () => {
  const { game, mind, position, b, tick } = outing()
  tick(12)
  expect(game.guidance?.name).toContain('Descend')
  expect(mind.anchor!.y).toBeLessThan(-2)
  game.swimmer.mode = 'underwater'
  b.y = position.y = mind.anchor!.y
  tick()
  expect(game.hud.say).toHaveBeenCalledWith(expect.stringContaining('Green turtle'), 8)
  tick(2)
  expect(game.company!.buddy!.gesture).toBe('point')
  tick(16)
  tick()
  expect(mind.order).toBe('guide')
  expect(game.guidance?.name).toContain('2 of 8')
  game.swimmer.vitals!.tank = 0.25
  tick()
  expect(mind.order).toBe('up')
  expect(mind.touring).toBe(false)
  expect(game.guidance).toBeUndefined()
})

test.each([true, false])('finish the trail with an ascent only for scuba (%s)', scuba => {
  const { game, mind, position, b, tick, stops } = outing(scuba)
  for (const stop of stops) {
    const y = scuba ? game.site.terrain.heightAt(stop.x, stop.z) + 1.45 : -0.15
    if (scuba) game.swimmer.mode = 'underwater'
    Object.assign(position, stop, { y })
    Object.assign(b, stop, { y, x: stop.x + 2 })
    tick(5)
    expect(game.guidance?.name).toContain('Rest here')
    tick(9)
    tick(8)
  }
  if (scuba) {
    expect(game.hud.say).toHaveBeenCalledWith(expect.stringContaining('Air check'), 8)
    position.y = -2
    tick(30)
    expect(game.guidance?.name).toContain('Return to 3–6 m')
    position.y = -4
    for (let i = 0; i < 1210; i++) tick(1 / 60)
    expect(game.guidance?.name).toContain('Slow ascent')
    game.swimmer.mode = 'surface'
    position.y = b.y = -0.15
    tick()
  }
  expect(game.guidance).toBeUndefined()
  expect(mind.touring).toBe(false)
  expect(game.profile.totals['tour/hanauma-bay/' + game.swimmer.activity]).toBe(1)
})

test('the surface guide invites a duck dive for a submerged turtle', () => {
  const { game, tick } = outing(false)
  tick(6)
  expect(game.hud.say).toHaveBeenCalledWith(expect.stringMatching(/Duck dive with C.*Green turtle/), 8)
})
