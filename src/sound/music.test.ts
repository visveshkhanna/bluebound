import { expect, test, vi } from 'vitest'
import { Music } from './music'
import type { Mixer } from './mixer'

test('a discovery interrupts the quiet passage, danger takes priority, then night returns', () => {
  const music = new Music()
  const m = { calm: { gain: {} }, music: {}, target: vi.fn(), tone: vi.fn(), caption: vi.fn() }
  const play = (now: number, danger = 0, night = 0) => music.play(m as unknown as Mixer, now, danger, night, true)
  play(0)
  const n = m.tone.mock.calls.length
  expect(n).toBeGreaterThan(2)
  play(1)
  expect(m.tone).toHaveBeenCalledTimes(n)
  music.discover(2)
  play(2)
  expect(m.caption).toHaveBeenLastCalledWith('Bright notes rise')
  play(3, 1)
  expect(m.target).toHaveBeenLastCalledWith(m.calm.gain, 0, 0.24)
  expect(m.tone.mock.calls.at(-1)![0]).toBe(m.music)
  play(12, 0, 1)
  expect(m.caption).toHaveBeenLastCalledWith('Low chords under the stars')
  expect(m.tone.mock.calls.at(-1)![0]).toBe(m.calm)
})

test('the low voices overlap between phrases and depth takes priority over swell', () => {
  const music = new Music()
  const m = { calm: { gain: {} }, music: {}, target: vi.fn(), tone: vi.fn(), caption: vi.fn() }
  let tail = 0
  for (let i = 0; i < 600; i++) {
    const time = i * 0.15
    music.play(m as unknown as Mixer, time, 0, 0, time > 45, time > 45 ? 10 : 0, 3)
    for (const [, , , gain, duration, delay, attack] of m.tone.mock.calls) {
      expect(gain).toBeLessThan(0.05)
      expect(attack * duration).toBeGreaterThan(0.02)
      tail = Math.max(tail, time + duration + delay)
    }
    expect(tail).toBeGreaterThan(time)
    m.tone.mockClear()
  }
  expect(m.caption.mock.calls.flat()).toEqual(['A rolling pulse under the swell', 'A deep chord hangs in the water'])
})
