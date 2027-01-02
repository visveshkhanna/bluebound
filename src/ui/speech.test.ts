import { afterEach, expect, test, vi } from 'vitest'
import { quiet, speak } from './speech'
import type { Settings } from './settings'

afterEach(() => {
  quiet()
  vi.unstubAllGlobals()
})

test('a warning interrupts a hint and has priority until it finishes', () => {
  const say = vi.fn(), cancel = vi.fn()
  const voice = { voiceURI: 'local', lang: 'en' }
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
