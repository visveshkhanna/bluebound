import { expect, test, vi } from 'vitest'
import { parseHTML } from 'linkedom'
import { judge, podium, surfHeat } from './heat'
import type { Game } from './game'
import { createProfile } from './profile'
import { tricks, type Surfing, type Tally } from '../sim/surf'

const wave = { cutback: true, tubeRide: true, began: 0, seconds: 9, metres: 55, waveHeight: 4, topSpeed: 11, tube: 1, critical: 4, carved: Math.PI }

test('each criterion counts, with only the two strongest waves on the board', () => {
  const full = judge(wave, true)
  expect(full.score).toBe(10)
  expect(judge(wave, false).score).toBe(9)
  for (const key of ['carved', 'critical', 'waveHeight', 'topSpeed']) expect(judge({ ...wave, [key]: 0 }, true).score).toBeLessThan(10)
  expect(podium([judge({ ...wave, carved: 0 }, false), full, judge(wave, false)]).total).toBe(19)
})

test('a heat ends on game time and awards no finish bonus for a ride still going', () => {
  vi.stubGlobal('document', parseHTML('<body></body>').document)
  try {
    const game = { site: { info: { id: 'waimea-bay' }, sea: { field: { peel: {} } } }, profile: createProfile(), world: { time: 0 },
      swimmer: { ride: { phase: 'paddle' } }, choices: {}, controls: {}, notebook: { habitat: { stop() {} } },
      play() {}, save() {}, hud: { say() {} }, open: vi.fn() } as unknown as Game
    const heat = surfHeat(game, () => {})
    Object.assign(game, { settings: { shallow: true } })
    game.outings![0]!.go()
    expect(heat.on).toBe(false)
    expect(game.outings![0]!.story()).toMatch(/deep water/)
    game.settings.shallow = false
    game.outings![0]!.go()
    expect((game.swimmer.ride as Surfing).paddleUntil).toBe(5)
    heat.score(wave, true)
    game.world.time = 180
    heat.tick({ tally: wave } as Surfing)
    expect(game.profile.records['heat/waimea-bay']?.value).toBe(19)
    expect(game.open).toHaveBeenCalledOnce()
  } finally { vi.unstubAllGlobals() }
})

test('a clean return and continuous tube each score once per wave', () => {
  const t: Tally = { ...wave, cutback: false, tubeRide: false }
  for (const angle of [0.6, -0.5]) tricks(t, true, angle, false)
  tricks(t, false, 0.6, false)
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 20; j++) tricks(t, true, 0.6, true)
    tricks(t, true, 0.6, false)
  }
  expect(judge(t, true).score).toBe(9)
  for (let i = 0; i < 2; i++) {
    for (const angle of [0.6, -0.5, 0.6]) tricks(t, true, angle, false)
    for (let j = 0; j < 30; j++) tricks(t, true, 0.6, true)
    expect(judge(t, true)).toMatchObject({ cutback: 0.5, tube: 0.5, score: 10 })
  }
})
