import { expect, test, vi } from 'vitest'
import { createWorld } from '../sim/step'
import { crossings } from './crossings'
import type { Game } from './game'

test('crossings count time under way in open water, with a changing interval and no visits while idle', () => {
  const world = createWorld()
  const stream = vi.fn((_id: string) => true)
  const s = { position: { x: 0, y: -1, z: 0 }, velocity: { x: 0, z: 0 }, prone: 1, effort: 1 }
  const game = { seed: 7, mode: 'play', world, swimmer: s, fish: { shoals: { stream } },
    site: { info: { id: 'la-jolla', school: 'blacksmith', entries: [] }, sea: { level: 0 }, terrain: { heightAt: () => -15 } } } as unknown as Game
  const feature = crossings(game)
  feature.arrive!()
  const times: number[] = []
  const travel = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) {
      world.tick++
      feature.tick!()
      if (stream.mock.calls.length > times.length) times.push(world.tick / 60)
    }
  }
  travel(180)
  expect(stream).not.toHaveBeenCalled()
  s.velocity.x = 2
  travel(360)
  expect(times.length).toBeGreaterThanOrEqual(4)
  const intervals = times.slice(1).map((at, i) => at - times[i]!)
  expect(new Set(intervals).size).toBeGreaterThan(1)
  expect(intervals.every(n => n >= 60 && n <= 90)).toBe(true)
  expect(stream.mock.calls[0]![0]).toBe('blacksmith')
  const expected = times.map(t => t - 180)
  feature.arrive!()
  stream.mockClear()
  times.length = world.tick = 0
  travel(360)
  expect(times).toEqual(expected)
})
