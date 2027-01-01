import { expect, test } from 'vitest'
import type { Swimmer } from '../sim/types'
import { hintsFor } from './hud'

test('the activity and gear controls are discoverable before the first dive', () => {
  for (const mode of ['walk', 'wade', 'surface', 'underwater']) {
    const hints = Object.fromEntries(hintsFor({ mode } as Swimmer, 2))
    expect(hints).toMatchObject({ E: 'activity', B: 'gear', M: 'goals' })
  }
})

test('the scuba hint names the kick that pressing Q will select', () => {
  for (const mode of ['surface', 'underwater']) {
    const next = (stroke: string) => Object.fromEntries(hintsFor({ mode, stroke, activity: 'scuba' } as Swimmer, 4)).Q
    expect(next('freestyle')).toBe('frog kick')
    expect(next('breaststroke')).toBe('flutter kick')
  }
})

test('the helm offers a headfirst dive only without a cylinder', () => {
  const helm = (activity: string) => Object.fromEntries(hintsFor({ activity, passage: { phase: 'helm' } } as Swimmer, 4))
  expect(helm('swim')['C + G']).toBe('dive')
  expect(helm('scuba')['C + G']).toBeUndefined()
})
