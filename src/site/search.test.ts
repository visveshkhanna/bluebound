import { expect, test } from 'vitest'
import { PLACES } from './places'
import { search } from './search'

test('place, wildlife and activity searches accept accents, coordinates and a misspelling', () => {
  const ids = (q: string) => search(PLACES, q).results.map(p => p.id)
  expect(ids('oahu easy')).toContain('hanauma-bay')
  expect(ids('Hawaiʻi surf')).toEqual(['waimea-bay'])
  expect(ids('USA leopard shark')).toEqual(['la-jolla'])
  expect(ids('18.35, -64.77')).toEqual(['trunk-bay'])
  expect(ids('lake kokanee')).toEqual(['sand-harbor'])
  expect(ids('beginner racing')).toEqual(['fifty-metre-pool'])
  expect(ids('Waimee')).toEqual(['waimea-bay'])
  expect(search(PLACES, 'leopard shark', true).label).toContain('No exact match')
  expect(search([], 'easy').results).toEqual([])
})

test('missing countries and regions use a geographic reference and explain it', () => {
  for (const [name, coordinates] of [['India', '22.69, 79.36'], ['Europe', '51, 14'], ['Japan', '36.14, 138.44']] as const) {
    const match = search(PLACES, name)
    expect(match.label).toContain('Nearest to ' + name)
    expect(match.results).toEqual(search(PLACES, coordinates).results)
  }
})

test('an activity lists every place that offers it, by all of its names', () => {
  const ids = (q: string) => search(PLACES, q).results.map(p => p.id)
  const paddled = ['hanauma-bay', 'waimea-bay', 'la-jolla', 'trunk-bay', 'sand-harbor', 'ginnie-springs', 'neko-harbour']
  for (const q of ['kayak', 'Kayaking', 'kayakin', 'SUP', 'paddleboard', 'paddle boarding', 'stand up paddleboarding']) expect(ids(q), q).toEqual(paddled)
  for (const q of ['sail', 'sailing', 'dinghy', 'sailng']) expect(ids(q), q).toEqual(paddled.slice(0, 5))
  for (const q of ['surf', 'surfing']) expect(ids(q), q).toEqual(['waimea-bay', 'la-jolla'])
  for (const q of ['tubing', 'tube']) expect(ids(q), q).toEqual(['ginnie-springs'])
  expect(ids('boat')).toEqual(['hanauma-bay', 'waimea-bay', 'la-jolla', 'trunk-bay', 'sand-harbor', 'neko-harbour'])
  for (const q of ['freediving', 'free diving', 'scuba', 'scuba diving', 'snorkel', 'snorkeling']) expect(ids(q), q).toHaveLength(PLACES.length)
  expect(ids('kayak lake')).toEqual(['sand-harbor'])
  expect(search(PLACES, 'kayak')).toMatchObject({ label: 'Places for kayaking', doing: ['kayak'] })
  expect(search(PLACES.filter((p) => p.id === 'fifty-metre-pool'), 'kayak')).toMatchObject({ results: [], label: 'None of these has kayaking.' })
})
