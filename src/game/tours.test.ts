import { expect, test, vi } from 'vitest'
import { defaults } from '../input/keys'
import { Buddy } from '../people/buddy'
import { DAYS } from '../site/fixture'
import type { Game } from './game'
import { needsSuit, tours } from './tours'
import { equipped } from './dive'
import { gearEffects } from './gear'
import { season } from '../site/seasons'
import { warmthAt, watersOf } from '../site/waters'
import { exposure, hazards } from '../sim/hazards'
import { chill } from '../sim/cold'
import { createSwimmer } from '../sim/step'
import { fresh } from '../sim/vitals'
import { createProfile } from './profile'
import { trailAt } from './trails'

test('the charted tours stay in open swimming water between stops', () => {
  for (const { site } of DAYS) {
    const route = trailAt(site)
    if (!route) continue
    const icy = !!site.info.polar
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
    expect(metres).toBeGreaterThan(icy ? 80 : 250)
    expect(metres).toBeLessThan(icy ? 120 : 335)
  }
})

function outing(scuba = true, place = 'hanauma-bay') {
  const { site, env } = DAYS.find(d => d.info.id === place)!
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

test('the lake guide lends an unlocked outfit without changing the saved suit', () => {
  const { game } = outing(true, 'sand-harbor')
  expect(game.tourSuit).toBe(true)
  expect(game.profile.gear.suit).toBeUndefined()
  expect(equipped({ suit: 'shorty' }, 'scuba', game.tourSuit).suit).toBe('full')
  expect(equipped({ suit: 'dry' }, 'snorkel', game.tourSuit).suit).toBe('dry')
})

test('cold ends either polar outing before the buddy asks a chilled swimmer to wait', () => {
  for (const scuba of [true, false]) {
    const { game, mind, tick } = outing(scuba, 'neko-harbour')
    expect(mind.touring).toBe(true)
    game.swimmer.vitals!.heat = 0.69
    tick()
    expect(mind.touring).toBe(false)
    expect(mind.order).toBe('up')
    expect(game.guidance).toBeUndefined()
    expect(game.hud.say).toHaveBeenCalledWith(expect.stringContaining('Warm up'), 8)
  }
})

test('every tour equips a first-time swimmer for the coldest water at every stop in all twelve months', () => {
  for (const { site, env, info } of DAYS) {
    const trail = trailAt(site)
    if (!trail) continue
    const water = watersOf(info)
    for (const activity of ['snorkel', 'scuba'] as const) {
      const s = createSwimmer('test', info.entries[0]!, env)
      s.mode = activity === 'scuba' ? 'underwater' : 'surface'
      for (let month = 1; month <= 12; month++) {
        const shift = season(month, info.seasons).temperature
        const gear = equipped({ suit: 'shorty' }, activity, needsSuit(water, shift))
        if (info.polar) gear.suit = 'dry'
        const kit = gearEffects(gear)
        const v = fresh(), state = exposure()
        for (const stop of trail.stops) {
          const floor = site.terrain.heightAt(stop.x, stop.z)
          const depth = activity === 'scuba' ? Math.min(8.5, -floor - 1.45) : 0
          const warmth = warmthAt(water, depth, shift)
          Object.assign(s.position, { ...stop, y: -depth })
          state.cold = 105
          hazards(state, s, v, kit, 5, 500, { warmth, body: water.body, floor, surface: 0, flow: { x: 0, z: 0 }, broken: 0, jellies: [], sea: env.sea })
          expect(state.cold, info.id + ' ' + month + ' ' + activity).toBeLessThan(105)
          expect(v.hurt).toBeUndefined()
        }
      }
    }
  }
})

test('both polar guides float with the swimmer through the initial cold shock', () => {
  for (const scuba of [true, false]) {
    const { game, mind, tick } = outing(scuba, 'neko-harbour')
    tick(5)
    expect(game.guidance?.name).toContain('Float')
    expect(mind.anchor!.y).toBeGreaterThan(-1)
    tick(2)
    expect(game.guidance?.name).not.toContain('Float')
    if (scuba) expect(game.guidance?.name).toContain('Descend')
  }
})

test('a recovering swimmer sees the wait instead of a Join button', () => {
  const { game } = outing()
  game.outings![1]!.go()
  game.swimmer.vitals!.hurt = { by: 'reef', at: game.world.time }
  const tour = game.outings![0]!
  expect(tour.state()).toBe('Blocked')
  expect(tour.story()).toContain('Resume for 12 s')
  game.world.time += 12
  expect(tour.state()).toBe('Join')
})

test('a slow beginner stays warm through both polar tours', () => {
  const { site } = DAYS.find(d => d.info.id === 'neko-harbour')!
  const { stops } = trailAt(site)!
  const metres = stops.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - stops[i]!.x, p.z - stops[i]!.z), 0)
  for (const scuba of [true, false]) {
    const s = createSwimmer('test', site.info.entries[0]!, DAYS.find(d => d.site === site)!.env)
    Object.assign(s, { mode: scuba ? 'underwater' : 'surface', immersion: 1, effort: 0.6 })
    const v = fresh()
    // Half a metre a second, half a minute down, three minutes at the safety stop and one to come up.
    const seconds = metres / 0.5 + stops.length * 16 + (scuba ? 270 : 10)
    for (let i = 0; i < seconds * 60; i++) chill(v, s, { water: -1.1, kit: gearEffects({ suit: 'dry' }).warmth, shelter: false, heated: true })
    expect(v.heat).toBeGreaterThan(0.7)
  }
})
