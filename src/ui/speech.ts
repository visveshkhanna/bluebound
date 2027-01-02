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
  text = narration(text)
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

export function narration(text: string) {
  return text.replace(/\b([A-Z0-9]|Arrow\w+|Shift|Space) · (Blow out snorkel|Clear flooded mask)/g,
    (_, key, action) => 'Press ' + spokenKey(key) + ' to ' + action.toLowerCase())
    .replace(/ · | › /g, '. ')
    .replace(/\b(\d+(?:\.\d+)?) (m|ft|s)\b/g, (_, n, unit) => n + ' ' +
      (unit === 'ft' ? (n === '1' ? 'foot' : 'feet') : (unit === 'm' ? 'metre' : 'second') + (n === '1' ? '' : 's')))
    .replace(/\b(Press|press|Hold|with|then) ([A-Z0-9]|Arrow\w+|Space|Shift)\b/g, (_, verb, key) => verb + ' ' + spokenKey(key))
    .replace(/\b([A-Z0-9]|Arrow\w+|Space|Shift) (signal|equalise|cut free|for a photo)\b/g,
      (_, key, action) => 'Press ' + spokenKey(key) + ' to ' + (action === 'for a photo' ? 'take a photo' : action))
}

function spokenKey(key: string) {
  if (/^[A-Z0-9]( [A-Z0-9])+$/.test(key)) return 'the ' + key.split(' ').join(', ') + ' keys'
  return key.split(' ').map(k => {
    if (k === '+') return 'plus'
    if (k === '/') return 'or'
    if (k === 'Space') return 'space bar'
    if (k === 'Esc') return 'escape'
    if (k.startsWith('Arrow')) return k.slice(5).toLowerCase() + ' arrow'
    return k.length === 1 ? 'the ' + k + ' key' : k
  }).join(' ')
}

export function instruction(key: string, action: string) {
  if (key === 'Mouse') return 'Move the mouse to look around'
  const name = spokenKey(key)
  if (action.includes('Hold to ')) return action.replace('Hold to ', 'Hold ' + name + ' to ')
  if (/^(Aim |Release |Recording |Listening |Stand |Slow |Turn |Back |Rescue team|Tangled |Hooked |Loose net|.* · (Recording|Listening|[0-9]))/.test(action)) return action
  if (action === 'buddy') return 'Press ' + name + ' to signal your buddy'
  if (/^(walk|swim|wade|run|rise|stand|dive|lean|steer|jump|equalise|pick|empty|look|climb|board|race)\b/i.test(action)) {
    return 'Use ' + name + ' to ' + action[0]!.toLowerCase() + action.slice(1)
  }
  return 'Press ' + name + ' for ' + action
}

export function cueOf(text: string) {
  return text.replace(/\d+(?:\.\d+)?\s*(?:m|ft|s|%)(?=\s|$)/g, '#')
}
