import { expect, test } from 'vitest'
import { createCraft, CRAFTS } from '../sim/craft'
import type { Swimmer } from '../sim/types'
import { activities } from './activities'
import type { Game } from './game'

const square = (size: number): [number, number][] => [[0, 0], [size, 0], [size, size], [0, size]]
const game = (size: number, swimmer: Partial<Swimmer> = {}, crafts = CRAFTS.map((kind) => createCraft(kind, 0, 0, 0))) =>
  ({ swimmer: { mode: 'walk', ...swimmer }, world: { crafts }, environment: { bounds: { water: square(size) } }, site: { info: { id: 'lake', sea: {} } } }) as unknown as Game
const why = (id: string, g: Game) => activities.find((a) => a.id === id)!.why!(g)

test('a small pool is too narrow to sail or paddle, and says so', () => {
  for (const id of CRAFTS) expect(why(id, game(20))).toMatch(/too little room/i)
  expect(why('paddleboard', game(60))).toBe('')
  expect(why('sail', game(60))).toMatch(/sail/)
  for (const id of CRAFTS) expect(why(id, game(500))).toBe('')
})

test('craft are refused under water, aboard the boat and where no beach suits them', () => {
  expect(why('kayak', game(500, { mode: 'underwater' }))).toMatch(/surface/)
  expect(why('kayak', game(500, { passage: { phase: 'helm' } as Swimmer['passage'] & object }))).toMatch(/boat/)
  expect(why('kayak', game(500, {}, []))).toMatch(/beach/)
  for (const a of activities) if (a.why) expect(a.allowed(game(500, {}, []))).toBe(false)
})
