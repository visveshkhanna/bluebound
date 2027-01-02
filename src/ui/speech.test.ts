import { afterEach, expect, test, vi } from 'vitest'
import { cueOf, instruction, narration, quiet, speak } from './speech'
import type { Settings } from './settings'

afterEach(() => {
  quiet()
  vi.unstubAllGlobals()
})

test('a warning interrupts a hint and has priority until it finishes', () => {
  const say = vi.fn(), cancel = vi.fn()
  const voice = { voiceURI: 'local', lang: 'en', localService: true }
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(readonly text: string) {} })
  vi.stubGlobal('speechSynthesis', { getVoices: () => [voice], speak: say, cancel })
  const settings = { spoken: true, speechVolume: 0.5, volume: 0.8, speechRate: 1.5, voice: 'local' } as Settings
  speak(settings, 'Walk')
  speak(settings, 'Walk')
  speak(settings, 'Surface', true)
  speak(settings, 'Another hint')
  expect(say).toHaveBeenCalledTimes(2)
  expect(cancel).toHaveBeenCalledOnce()
  expect(say.mock.calls[1]![0]).toMatchObject({ text: 'Surface', rate: 1.5, volume: 0.4, voice })
  say.mock.calls[1]![0].onend()
  vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: say })
  speak(settings, 'Silent')
  expect(say).toHaveBeenCalledTimes(2)
})

test('guide describes the controls in spoken sentences', () => {
  const read = (action: string) => narration(instruction('E', action))
  expect(read('Pick up bottle')).toBe('Use the E key to pick up bottle')
  expect(read('Surf    Recording 2 s')).toBe('Surf. Recording 2 seconds')
  expect(narration('Buddy · How are you? · U OK · hold for signals')).toBe('Buddy. How are you? Press the U key to say OK, or hold it for signals')
  expect(read('Hold to record · Surf')).toBe('Hold the E key to record. Surf')
  expect(read('Tangled green turtle · Hold to report location · 2 s')).toBe('Tangled green turtle. Hold the E key to report location. 2 seconds')
  expect(read('Tangled green turtle · 1 m ahead')).toBe('Tangled green turtle. 1 metre ahead')
  expect(narration('Buddy · OK · U signal')).toBe('Buddy. OK. Press the U key to signal')
  expect(narration('P for a photo.')).toBe('Press the P key to take a photo.')
  expect(narration('ArrowUp · Clear flooded mask')).toBe('Press up arrow to clear flooded mask')
  expect(narration('Ear pressure 65% · Y equalise or rise')).toBe('Ear pressure 65%. Press the Y key to equalise or rise')
  expect(narration('Hold Space to come up.')).toBe('Hold space bar to come up.')
  expect(cueOf('Surf · Recording 1 s')).toBe(cueOf('Surf · Recording 3 s'))
  expect(cueOf('Loose net · 3 ft left')).not.toBe(cueOf('Loose net · 3 ft right'))
})

test('pad buttons and sticks have spoken names', async () => {
  const { device } = await import('../input/device')
  device.use('pad')
  try {
    expect(narration('Hold RT to rise.')).toBe('Hold right trigger to rise.')
    expect(narration('Press ✕ to dive.')).toBe('Press cross to dive.')
    expect(narration(instruction('X', 'Pick up mask'))).toBe('Use the X button to pick up mask')
  } finally {
    device.use('keys')
  }
})

test('a saved online voice falls back to a local voice or silence', () => {
  const say = vi.fn()
  const local = { voiceURI: 'local', lang: 'fr', localService: true }
  const list = [{ voiceURI: 'online', lang: 'en', localService: false }, local]
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(readonly text: string) {} })
  vi.stubGlobal('speechSynthesis', { getVoices: () => list, speak: say, cancel() {} })
  const settings = { spoken: true, speechVolume: 1, volume: 1, speechRate: 1, voice: 'online' } as Settings
  speak(settings, 'Local')
  expect(say.mock.calls[0]![0].voice).toBe(local)
  list.pop()
  speak(settings, 'Silent')
  expect(say).toHaveBeenCalledOnce()
})
