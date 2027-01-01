import type { Sex } from '../people/manner'
import type { Quality } from '../view/stage'

export interface Settings {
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
    sensitivity: 1,
    invert: false,
    quality: 'high',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    character: 'man',
  }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Settings, unknown>>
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
