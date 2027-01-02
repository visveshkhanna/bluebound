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
