import { parseHTML } from 'linkedom'
import { createSettings } from './settings'
import { expect, test, vi } from 'vitest'
import type { Swimmer } from '../sim/types'
import { hintsFor, Hud } from './hud'

test('the activity and gear controls are discoverable before the first dive', () => {
  for (const mode of ['walk', 'wade', 'surface', 'underwater']) {
    const hints = Object.fromEntries(hintsFor({ mode } as Swimmer, 2))
    expect(hints).toMatchObject({ Z: 'activity', B: 'gear', M: 'goals' })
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

test('the scooter hint gives way to fin swimming when the battery runs out', () => {
  const s = { mode: 'surface', prone: 1, gear: { scooter: 'scooter' } } as Swimmer
  expect(hintsFor(s, 5)).toContainEqual(['Shift + W', 'scooter'])
  s.charge = 0
  expect(hintsFor(s, 5)).toContainEqual(['Shift', 'faster'])
})

test('directions after a rescue call replace the action without offering another key', () => {
  vi.stubGlobal('document', parseHTML('<html></html>').document)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  try {
    const hud = new Hud(createSettings(), true)
    hud.root.hidden = false
    const swimmer = { mode: 'surface', abilities: {} } as Swimmer
    hud.use = ['E', 'Hold to report location']
    hud.update(swimmer, 5, 1)
    expect(hud.root.querySelector('.prompt kbd')?.textContent).toBe('E')
    hud.use = 'Responder on the way · Keep clear'
    hud.update(swimmer, 5, 2)
    expect(hud.root.querySelector('.prompt')?.textContent).toBe(hud.use)
    expect(hud.offered).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('drag look leaves the boarding key visible beside a boat', () => {
  vi.stubGlobal('document', parseHTML('<html></html>').document)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  try {
    const hud = new Hud(createSettings(), true)
    hud.root.hidden = false
    const swimmer = { mode: 'surface', abilities: {}, nearBoat: true, position: { x: 0, y: 0, z: 0 }, ladderAt: { x: 4, z: 0 } } as Swimmer
    hud.update(swimmer, 5, 1, false)
    expect(hud.root.querySelector('.prompt')?.textContent).toContain('90°')
    expect(hud.offered).toBeUndefined()
    expect(hintsFor(swimmer, 5)).toContainEqual(['C', 'dive'])
    swimmer.ladder = true
    hud.update(swimmer, 5, 1.5, false)
    expect(hud.root.querySelector('.prompt kbd')?.textContent).toBe('G')
    swimmer.ladder = false
    swimmer.ladderAt = undefined
    swimmer.nearBoat = false
    hud.update(swimmer, 5, 2, false)
    expect(hud.root.querySelector('.prompt kbd')?.textContent).toBe('Click')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('a craft race keeps steering and the way out, without offering anchor or dismount', () => {
  for (const kind of ['kayak', 'paddleboard', 'sail']) {
    const swimmer = { crew: { kind, phase: 'ride' } } as Swimmer
    const hints = Object.fromEntries(hintsFor(swimmer, 5, 3, true))
    expect(hints.M).toContain('give up')
    expect(hints['A D']).toBeTruthy()
    expect(hints.G).toBeUndefined()
    expect(hints.R).toBeUndefined()
    expect(Object.fromEntries(hintsFor(swimmer, 5))).toMatchObject({ G: 'get off', R: 'anchor' })
  }
})

test('urgent warnings interrupt discoveries and study holds the queue until closed', () => {
  const { document } = parseHTML('<html></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', { innerHeight: 360, setTimeout })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  try {
    const hud = new Hud(createSettings(), true)
    hud.root.hidden = false
    const update = () => hud.update({ mode: 'surface', abilities: {} } as Swimmer, 5, 1)
    for (const title of ['Turtle', 'Shark', 'Ray']) hud.toast({ title, text: 'Seen' })
    update()
    expect(hud.root.querySelectorAll('.toast')).toHaveLength(1)
    hud.say('Equalise now', 4, true)
    update()
    expect(hud.root.querySelector('.toast')).toBeNull()
    expect(hud.root.querySelector('.notice')?.textContent).toBe('Equalise now')
    const panel = document.createElement('div')
    panel.className = 'study'
    hud.root.append(panel)
    hud.root.classList.remove('urgent')
    update()
    expect(hud.root.querySelector('.toast')).toBeNull()
    panel.hidden = true
    const warning = document.createElement('output')
    warning.className = 'dive-warning'
    hud.root.append(warning)
    update()
    expect(hud.root.querySelector('.toast')).toBeNull()
    warning.hidden = true
    update()
    expect(hud.root.querySelector('.toast strong')?.textContent).toBe('Turtle')
    hud.clear()
  } finally { vi.unstubAllGlobals() }
})
