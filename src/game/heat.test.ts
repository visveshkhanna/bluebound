import { expect, test, vi } from 'vitest'
import { parseHTML } from 'linkedom'
import { judge, podium, surfHeat } from './heat'
import type { Game } from './game'
import { createProfile } from './profile'
import type { Surfing } from '../sim/surf'

const wave = { began: 0, seconds: 9, metres: 55, waveHeight: 4, topSpeed: 11, tube: 1, critical: 4, carved: Math.PI }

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
    game.outings![0]!.go()
    expect((game.swimmer.ride as Surfing).paddleUntil).toBe(5)
    heat.score(wave, true)
    game.world.time = 180
    heat.tick({ tally: wave } as Surfing)
    expect(game.profile.records['heat/waimea-bay']?.value).toBe(19)
    expect(game.open).toHaveBeenCalledOnce()
  } finally { vi.unstubAllGlobals() }
})
