import { PAD_BUTTONS, PAD_LAYOUT, type PadLayout } from '../input/actions'
import { handheld, phone, type Hands } from '../input/device'
import { assign, bindings, defaults, type Keys, type PadNames } from '../input/keys'
import type { Sex } from '../people/manner'
import { brief, guest } from '../game/keeping'
import type { Stance } from '../sim/surf'
import type { Quality } from '../view/stage'

export type Demand = 1 | 2 | 3 | 4 | 5

/** What the picture is made of, each part on its own. */
export interface Graphics {
  /** Share of the sharpness this display can show. */
  resolution: number
  shadows: 'off' | Quality
  /** How much life the reef holds. */
  density: Quality
  /** How far things are drawn. */
  distance: Quality
  water: Quality
}

export interface Settings extends Graphics {
  keys: Keys
  volume: number
  nature: number
  ghost?: 'Best' | 'Friend' | 'Off'
  month?: number
  music: number
  voices: number
  interface: number
  textSize: number
  hints: boolean
  guided: boolean
  units: 'metric' | 'imperial'
  sensitivity: number
  invert: boolean
  sprint: 'hold' | 'toggle'
  /** Whether rising and diving go on after one press. */
  holds: 'hold' | 'toggle'
  hands: Hands
  pad: PadLayout
  padLook: number
  /** Share of the way a stick goes before it counts. */
  deadZone: number
  padSticks: 'usual' | 'swapped'
  padNames: 'auto' | PadNames
  rumble: boolean
  touchLook: number
  touchSize: number
  /** Looking round by turning the device itself. */
  tilt: boolean
  tiltLook: number
  /** Where the stick on a touch screen is. */
  stickSide: 'left' | 'right'
  /** Whether play on a touch screen fills it. */
  fullScreen: boolean
  /** The preset last chosen. */
  quality: Quality
  /** Parts of the picture were changed since. */
  custom: boolean
  /** Degrees from the bottom of the picture to its top. */
  fov: number
  /** Most frames a second. 0 follows the display. */
  frameLimit: number
  showFps: boolean
  reducedMotion: boolean
  /** In first person, the view turns a little towards large animals that come near out of sight. */
  lookRound: boolean
  highContrast: boolean
  safeColours: boolean
  calmAnimals: boolean
  shallow: boolean
  spoken: boolean
  voice: string
  speechRate: number
  speechVolume: number
  captions: boolean
  hudOpacity: number
  /** The body last played as. */
  character: Sex
  /** Which foot is at the back of a surfboard: the right one is regular. */
  stance: Stance
  /** In a kayak, on a board or in a dinghy every stroke and the sheet are the player's own. */
  byHand: boolean
  /** Whether the player times every pull and kick when swimming. */
  strokes: 'assisted' | 'manual'
  /** 1 asks nothing of the body and no animal attacks. 5 is as hard as the real sea. */
  demand: Demand
  /** Whether progress is kept as well. */
  keep: 'all' | 'settings'
  /** Set while a grown-up holds the gentle settings in place. */
  family?: Family | undefined
}

export interface Family {
  /** What was set before. */
  before: Pick<Settings, 'demand' | 'calmAnimals' | 'shallow'>
  /** Scrambled, as people use the same digits elsewhere. Empty without one. */
  code: string
}
export const HELD = ['demand', 'calmAnimals', 'shallow'] as const

/** Puts back what the family settings hold, whatever changed it. */
export function hold(settings: Settings): void {
  if (settings.family) Object.assign(settings, { demand: 1, calmAnimals: true, shallow: true })
}

const KEY = 'bluebound.settings'
const QUALITIES = ['low', 'medium', 'high'] as const
export const FRAME_LIMITS = [0, 30, 60, 90, 120] as const

/** Pixels drawn for each pixel of the page, at most. Dense displays have two or more. */
const SHARPNESS: Record<Quality, number> = { low: 0.75, medium: 1, high: Infinity }

/** `full` is how many pixels for each pixel of the page the display could show. */
export function presetOf(quality: Quality, full = Math.max(1, globalThis.devicePixelRatio ?? 1)): Graphics {
  const resolution = Math.min(1, Math.max(0.35, Math.round((SHARPNESS[quality] / full) * 20) / 20))
  return { resolution, shadows: quality, density: quality, distance: quality, water: quality }
}

/** Small processors run hot, and have little memory. */
const USUAL: Quality = phone ? 'low' : handheld ? 'medium' : 'high'

export function createSettings(): Settings {
  return {
    keys: { ...defaults },
    volume: 0.8, nature: 1, music: 0.45, voices: 1, interface: 1,
    textSize: 1, hints: true, guided: false, units: 'metric',
    sensitivity: 1, invert: false, sprint: 'hold',
    holds: 'hold', hands: 'both',
    pad: { ...PAD_LAYOUT }, padLook: 1, deadZone: 0.15, padSticks: 'usual', padNames: 'auto', rumble: true,
    touchLook: 1, touchSize: 1, stickSide: 'left', fullScreen: true, tilt: false, tiltLook: 1,
    quality: USUAL, custom: false, ...presetOf(USUAL),
    fov: 58, frameLimit: 0, showFps: false,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    lookRound: true,
    highContrast: false, safeColours: false, captions: false, hudOpacity: 1,
    calmAnimals: false, shallow: false, spoken: false, voice: '', speechRate: 1, speechVolume: 1,
    character: 'man',
    stance: 'regular',
    byHand: false,
    strokes: 'assisted',
    demand: 3,
    keep: 'all',
  }
}

const RANGES = {
  speechRate: [0.5, 2], speechVolume: [0, 1],
  volume: [0, 1], nature: [0, 1], music: [0, 1], voices: [0, 1], interface: [0, 1],
  textSize: [0.8, 1.5], sensitivity: [0.2, 3], padLook: [0.2, 3], touchLook: [0.2, 3], tiltLook: [0.5, 3], deadZone: [0.05, 0.5], touchSize: [0.8, 1.4], resolution: [0.35, 1], fov: [45, 85], hudOpacity: [0.4, 1],
} as const satisfies Partial<Record<keyof Settings, readonly [number, number]>>

const FLAGS = ['calmAnimals', 'shallow', 'spoken', 'hints', 'guided', 'invert', 'custom', 'showFps', 'reducedMotion', 'lookRound', 'highContrast', 'safeColours', 'captions', 'byHand', 'rumble', 'fullScreen', 'tilt'] as const

const CHOICES = {
  ghost: ['Best', 'Friend', 'Off'],
  month: Array.from({ length: 13 }, (_, i) => i),
  units: ['metric', 'imperial'], sprint: ['hold', 'toggle'], holds: ['hold', 'toggle'], hands: ['both', 'left', 'right', 'mouse'], padSticks: ['usual', 'swapped'], padNames: ['auto', 'xbox', 'playstation', 'nintendo'], stickSide: ['left', 'right'], character: ['man', 'woman'], stance: ['regular', 'goofy'], keep: ['all', 'settings'], strokes: ['assisted', 'manual'],
  shadows: ['off', ...QUALITIES], density: QUALITIES, distance: QUALITIES, water: QUALITIES,
  frameLimit: FRAME_LIMITS,
} as const satisfies Partial<Record<keyof Settings, readonly (string | number)[]>>

export function loadSettings(): Settings {
  const settings = createSettings()
  try {
    const saved = JSON.parse((guest ? brief.read('settings') : null) ?? localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Settings, unknown>>
    const quality = QUALITIES.find((q) => q === saved.quality)
    // The parts follow the preset in settings saved before there were any.
    if (quality) Object.assign(settings, { quality }, presetOf(quality))
    for (const [key, [from, to]] of Object.entries(RANGES) as [keyof typeof RANGES, readonly [number, number]][]) {
      const n = saved[key]
      if (typeof n === 'number' && Number.isFinite(n)) settings[key] = Math.min(to, Math.max(from, n))
    }
    for (const key of FLAGS) {
      const on = saved[key]
      if (typeof on === 'boolean') settings[key] = on
    }
    for (const [key, options] of Object.entries(CHOICES) as [keyof typeof CHOICES, readonly (string | number)[]][]) {
      const choice = options.find((o) => o === saved[key])
      if (choice !== undefined) Object.assign(settings, { [key]: choice })
    }
    if (typeof saved.voice === 'string' && saved.voice.length <= 512) settings.voice = saved.voice
    const keys = saved.keys as Keys | undefined
    if (keys) {
      // E changed the activity before there was anything to pick up.
      if (keys.use === undefined && keys.activity === 'KeyE') keys.activity = 'KeyZ'
      for (const k of bindings) if (typeof keys[k] === 'string') assign(settings.keys, k, keys[k])
    }
    const pad = saved.pad as Partial<PadLayout> | undefined
    for (const b of PAD_BUTTONS) {
      const use = pad?.[b]
      // Without a way to pause there would be no way back to these settings.
      if (b !== 'menu' && use && (Object.hasOwn(defaults, use) || ['act', 'pause', 'none'].includes(use))) settings.pad[b] = use
    }
    if (Number.isInteger(saved.demand)) settings.demand = Math.min(5, Math.max(1, saved.demand as number)) as Demand
    const { code, before } = (saved.family ?? {}) as Partial<Family>
    if (typeof code === 'string' && code.length < 40) {
      const { demand, calmAnimals, shallow } = before ?? {}
      settings.family = { code, before: { demand: demand && [1, 2, 3, 4, 5].includes(demand) ? demand : 3, calmAnimals: calmAnimals === true, shallow: shallow === true } }
    }
    hold(settings)
  } catch {
    // Storage can be blocked or damaged. Defaults are fine.
  }
  return settings
}

export function saveSettings(settings: Settings): void {
  if (guest) return brief.write('settings', JSON.stringify(settings))
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Settings then last for this visit only.
  }
}
