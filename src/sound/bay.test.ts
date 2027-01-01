import { expect, it } from 'vitest'
import { Events } from '../game/events'
import type { Game } from '../game/game'
import { sounds } from '../game/sounds'
import { crossed, handEntry } from './bay'
import { urgency } from './body'
import { threat } from './life'
import { bearing } from './mixer'

it('counts a wrapped contact exactly once', () => {
  expect(crossed(0.98, 0, 0)).toBe(true)
  expect(crossed(0, 0.02, 0)).toBe(false)
  expect(crossed(0.9, 0.04, 0.95)).toBe(true)
  expect(crossed(0.9, 0.04, 0.5)).toBe(false)
})

it('places alternating crawl entries and one breaststroke reach per cycle', () => {
  const phases = Array.from({ length: 100 }, (_, i) => (i + 1) / 100)
  const hits = (stroke: 'freestyle' | 'breaststroke') =>
    phases.filter((p, i) => handEntry(i / 100, p, stroke))
  expect(hits('freestyle')).toEqual([0.16, 0.66])
  expect(hits('breaststroke')).toEqual([0.32])
})

it('keeps a fixed source on the correct side as the listener turns', () => {
  expect(bearing(10, 0, 0)).toBeGreaterThan(0.7)
  expect(bearing(10, 0, Math.PI)).toBeLessThan(-0.7)
  expect(bearing(0, -10, Math.PI / 2)).toBeGreaterThan(0.7)
  expect(bearing(0, 0, 0)).toBe(0)
})

it('builds a heartbeat only when usable breath runs short', () => {
  const v = { air: 40, airFull: 40, stamina: 1, health: 1 }
  expect(urgency()).toBe(0)
  expect(urgency(v)).toBe(0)
  expect(urgency({ ...v, airFull: Infinity, air: Infinity })).toBe(0)
  const low = urgency({ ...v, air: 11 })
  expect(low).toBeGreaterThan(0)
  expect(urgency({ ...v, air: 4 })).toBeGreaterThan(low)
  expect(urgency({ ...v, air: 0, out: { at: 5, by: 'air' } })).toBe(0)
})

it('keeps a passing shark silent and intensifies the warning as it closes on the player', () => {
  const shark = { species: 'Tiger shark', target: 'me', mood: 'stalk' } as const
  expect(threat({ ...shark, mood: 'cruise' }, 2, 'me')).toBe(0)
  expect(threat(shark, 2, 'other')).toBe(0)
  const close = threat(shark, 8, 'me')
  expect(close).toBeGreaterThan(threat(shark, 50, 'me'))
  expect(threat({ ...shark, mood: 'charge' }, 8, 'me')).toBeGreaterThan(close)
})

it('chimes for a new species and achievements, and stays quiet when revisiting a species', () => {
  const events = new Events()
  const cues: string[] = []
  const sound = { ui: (cue: string) => cues.push(cue) }
  sounds({ events, sound, mode: 'play', site: {} } as unknown as Game)
  events.send('seen', { species: 'Green turtle', first: false })
  expect(cues).toEqual([])
  events.send('seen', { species: 'Eagle ray', first: true })
  events.send('skill', { id: 'swim', level: 2 })
  events.send('goal', { id: 'reef', name: 'Reef' })
  expect(cues).toEqual(['chime', 'chime', 'chime'])
})

it('keeps the diver’s regulator audible even before the listener moves to the dive site', () => {
  const events = new Events()
  const cues: string[] = []
  const active = {
    distance: () => 50,
    caption: (text: string) => cues.push(text),
    rush() {},
    bubbles() {},
  }
  sounds({ events, sound: { active }, me: 'diver', site: {} } as unknown as Game)
  const at = { x: 50, y: -3, z: 0 }
  events.send('regulator', { swimmer: 'other', phase: 'in', at })
  events.send('regulator', { swimmer: 'diver', phase: 'in', at })
  events.send('regulator', { swimmer: 'diver', phase: 'out', at })
  events.send('regulator', { swimmer: 'diver', phase: 'clear', at })
  expect(cues).toEqual(['Regulator hissing', 'Bubbles rising', 'Water clearing'])
})
