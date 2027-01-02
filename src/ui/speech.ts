import type { Settings } from './settings'

export const voices = () => globalThis.speechSynthesis?.getVoices() ?? []
let current: SpeechSynthesisUtterance | undefined
let urgent = false

export function quiet() {
  if (current) globalThis.speechSynthesis?.cancel()
  current = undefined
  urgent = false
}

export function speak(settings: Settings, text: string, warning = false) {
  if (!settings.spoken || !settings.volume || !settings.speechVolume || !text || (urgent && !warning)) return
  const available = voices()
  const voice = available.find(v => v.voiceURI === settings.voice) ?? available.find(v => /^en/i.test(v.lang)) ?? available[0]
  if (!voice || !globalThis.SpeechSynthesisUtterance || current?.text === text) return
  quiet()
  const line = new SpeechSynthesisUtterance(text)
  current = line
  urgent = warning
  line.voice = voice
  line.rate = settings.speechRate
  line.volume = settings.volume * settings.speechVolume
  line.onend = line.onerror = () => {
    if (current === line) {
      current = undefined
      urgent = false
    }
  }
  speechSynthesis.speak(line)
}
