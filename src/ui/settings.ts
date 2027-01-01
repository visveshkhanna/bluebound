import { allowed, bindings, defaults, type Keys } from '../input/keys'
import type { Sex } from '../people/manner'
import type { Quality } from '../view/stage'

export interface Settings {
  keys: Keys
  volume: number
  nature: number
  music: number
  textSize: number
  hints: boolean
  guided: boolean
  sensitivity: number
  invert: boolean
  quality: Quality
  reducedMotion: boolean
  /** The body last played as. */
  character: Sex
}

const KEY = 'bluebound.settings'
const QUALITIES: readonly Quality[] = ['low', 'medium', 'high']

export function loadSettings(): Settings {
  const settings: Settings = {
    keys: { ...defaults },
    volume: 0.8, nature: 1, music: 0.45, textSize: 1, hints: true, guided: false,
    sensitivity: 1,
    invert: false,
    quality: 'high',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    character: 'man',
  }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Settings, unknown>>
    for (const key of ['volume', 'nature', 'music', 'textSize'] as const) {
      const n = saved[key]
      if (typeof n === 'number') settings[key] = key === 'textSize' ? Math.min(1.5, Math.max(0.8, n)) : Math.min(1, Math.max(0, n))
    }
    const keys = saved.keys as Keys | undefined
    if (keys && bindings.every(k => typeof keys[k] === 'string' && allowed(keys[k])) &&
        new Set(bindings.map(k => keys[k])).size === bindings.length) {
      for (const k of bindings) settings.keys[k] = keys[k]
    }
    if (typeof saved.hints === 'boolean') settings.hints = saved.hints
    if (typeof saved.guided === 'boolean') settings.guided = saved.guided
    if (typeof saved.sensitivity === 'number') settings.sensitivity = Math.min(3, Math.max(0.2, saved.sensitivity))
    if (typeof saved.invert === 'boolean') settings.invert = saved.invert
    if (typeof saved.reducedMotion === 'boolean') settings.reducedMotion = saved.reducedMotion
    if (saved.character === 'woman') settings.character = saved.character
    const quality = QUALITIES.find((q) => q === saved.quality)
    if (quality) settings.quality = quality
  } catch {
    // Storage can be blocked or damaged. Defaults are fine.
  }
  return settings
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Settings then last for this visit only.
  }
}
