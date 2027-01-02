import { afterEach, expect, test } from 'vitest'
import type { Game } from '../game/game'
import type { Swimmer } from '../sim/types'
import { hintsFor, KEEP, promptFor } from '../ui/hud'
import { buttonFor, declare, look, scene, standIn, standsFor, useOf } from './actions'
import { named, type Binding } from './keys'
import { offersFor } from './offers'

const swimmer = (s: object) => ({ height: 1.8, gear: {}, prone: 1, mode: 'surface', stroke: 'freestyle', activity: 'swim', ...s }) as unknown as Swimmer
function at(s: object, depth = 5, extra?: readonly [string, string]) {
  const me = swimmer(s)
  const game = { swimmer: me, me: 'me', settings: {}, world: { creatures: {} }, hud: { guide: { root: { hidden: true } } } } as unknown as Game
  const here = promptFor(me) ?? extra
  look(game)
  scene.offer = here && named(here[0])[0]
  return offersFor(hintsFor(me, depth), here, KEEP, game)
}
const labels = (...of: Parameters<typeof at>) => at(...of).map((o) => o.label)
const ride = (phase: string) => ({ ride: { phase } })

afterEach(() => {
  scene.offer = undefined
  scene.open.length = 0
  scene.hands = 'both'
})

test('the buttons on a touch screen change with what a swimmer can do', () => {
  expect(labels({ mode: 'walk' })).toEqual(expect.arrayContaining(['Jump', 'Run']))
  expect(labels({ mode: 'walk' })).not.toContain('Dive')
  expect(labels({})).toEqual(expect.arrayContaining(['Dive', 'Faster', 'Breaststroke']))
  expect(labels({ mode: 'underwater' })).toEqual(expect.arrayContaining(['Rise', 'Deeper', 'Faster', 'Torch']))
  expect(labels({ mode: 'underwater', activity: 'scuba' })).toContain('Frog kick')
})

test('a boat, its ladder and its helm each bring their own button', () => {
  expect(at({ nearBoat: 'b' })).toContainEqual({ does: ['boat'], label: 'Board at the ladder', kind: 'here' })
  expect(labels({ ladder: {} })).toContain('Climb aboard')
  const helm = at({ passage: { phase: 'helm' } })
  expect(helm.find((o) => o.label === 'Dive')?.does).toEqual(['dive', 'boat'])
  expect(helm.some((o) => o.does.includes('rise'))).toBe(true)
})

test('every phase of a surf ride has buttons for what its hints name', () => {
  const words = new Set(['forward', 'left', 'back', 'right', 'camera'])
  for (const phase of ['paddle', 'stand']) {
    const hints = hintsFor(swimmer(ride(phase)), 5)
    const offered = new Set(at(ride(phase)).flatMap((o) => o.does))
    for (const [key] of hints.filter((h) => !KEEP.includes(h))) {
      const ways = key.split(' / ').map(named)
      expect(ways.some((ids) => ids.every((id) => words.has(id) || offered.has(id))), `${phase}: ${key}`).toBe(true)
    }
    expect(at(ride(phase)).length).toBeGreaterThan(0)
  }
})

test('something new that is only prompted has a touch button and a controller button', () => {
  expect(at({}, 5, ['R', 'pick up the shell'])).toContainEqual({ does: ['call'], label: 'Pick up the shell', kind: 'here' })
  expect(useOf('west')).toBe('call')
  expect(buttonFor('call')).toBe('west')
})

test('something declared takes its controller button only while it can be used', () => {
  let near = false
  const id: Binding = 'later'
  declare(id, { label: 'Signal', pad: 'right', when: () => near })
  expect(labels({})).not.toContain('Signal')
  expect(useOf('right')).toBe('activity')
  near = true
  expect(labels({})).toContain('Signal')
  expect(useOf('right')).toBe(id)
  near = false
  at({})
  expect(useOf('right')).toBe('activity')
})

test('one hand on a controller can reach rising, diving, going on and the menus on its own side', () => {
  const near = { left: ['up', 'down', 'left', 'right', 'lb', 'lt', 'l3', 'view'], right: ['north', 'south', 'east', 'west', 'rb', 'rt', 'r3', 'menu'] } as const
  for (const hands of ['left', 'right'] as const) {
    scene.hands = hands
    for (const use of ['rise', 'dive', 'fast', 'auto', 'more', 'pause', 'boat'] as const) expect(near[hands].some((b) => useOf(b) === use), `${hands} ${use}`).toBe(true)
    for (const use of ['rise', 'dive', 'photo', 'inspect'] as const) expect([...near[hands], undefined], `${hands} ${use}`).toContain(buttonFor(use))
  }
})

test('one hand can choose, go back and take a photo with buttons it reaches', () => {
  for (const [hands, near] of [['left', ['lb', 'lt', 'l3', 'view']], ['right', ['south', 'east', 'rb', 'rt', 'r3']]] as const) {
    scene.hands = hands
    for (const where of ['menu', 'aloft'] as const) for (const button of ['south', 'east'] as const) {
      expect(near).toContain(standIn(button, where))
      expect(standsFor(standIn(button, where), where)).toBe(button)
    }
  }
  scene.hands = 'both'
  expect(standsFor('lt', 'menu')).toBe('lt')
})

test('floating in a tube offers a way out instead of running and jumping', () => {
  const buttons = labels({ mode: 'walk', tube: {} })
  expect(buttons).toContain('Slip out')
  expect(buttons).not.toContain('Run')
  expect(buttons).not.toContain('Jump')
})
