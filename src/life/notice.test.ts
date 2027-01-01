import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { FISH } from './catalogue'
import type { FishInfo } from './fish/species'
import { Attention, type Candidate } from './notice'

const fish = (away: number, more: Partial<Candidate> = {}): Candidate => ({ id: 'tang', x: 0, y: -2, z: -away, size: 0.2, ...more })
const ahead = (c: Candidate) => ({ u: c.x, v: 0, away: -c.z })
const clear = () => true

test('an animal counts once it has been in view for a moment', () => {
  const eyes = new Attention(14)
  expect(eyes.look([fish(2)], 0.25, -2, ahead, clear)).toEqual([])
  expect(eyes.look([fish(2)], 0.25, -2, ahead, clear).map((g) => g.id)).toEqual(['tang'])
})

test('looking away starts the moment again', () => {
  const eyes = new Attention(14)
  eyes.look([fish(2)], 0.4, -2, ahead, clear)
  eyes.look([], 0.4, -2, ahead, clear)
  expect(eyes.look([fish(2)], 0.4, -2, ahead, clear)).toEqual([])
})

test.each([
  ['too far to make out', fish(8), clear],
  ['lost in the murk', fish(45, { size: 12 }), clear],
  ['at the edge of the picture', fish(2, { x: 0.95 }), clear],
  ['behind a rock', fish(2), () => false],
])('nothing is noted when %s', (_, c, open) => {
  expect(new Attention(14).look([c], 5, -2, ahead, open)).toEqual([])
})

test('the nearest of a kind is the one noted', () => {
  const [best] = new Attention(14).look([fish(3), fish(1), fish(2)], 1, -2, ahead, clear)
  expect(best!.away).toBe(1)
})

test('small fish are not noted through the surface, but a turtle is', () => {
  const from = (c: Candidate) => new Attention(14).look([c], 1, 0.4, ahead, clear)
  expect(from(fish(1))).toHaveLength(0)
  expect(from(fish(3, { size: 1 }))).toHaveLength(1)
})

test('a leaping whale is seen from far across the water', () => {
  expect(new Attention(14).look([fish(120, { y: 2, size: 12 })], 1, 1.5, ahead, clear)).toHaveLength(1)
})

test.each(['hanauma-bay', 'waimea-bay', 'trunk-bay', 'la-jolla'])('every fish at %s is in the notebook', (id) => {
  const info = JSON.parse(readFileSync(`public/sites/${id}/fish.json`, 'utf8')) as FishInfo
  for (const s of info.species) expect(FISH[s.id].note).toBeTruthy()
})
