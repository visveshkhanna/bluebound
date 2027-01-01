import type { Sex } from '../../people/manner'

type Rgb = readonly [number, number, number]

/** What a picture of light skin is multiplied by. `swatch` is how it looks in daylight. */
export const SKINS: readonly { id: string; name: string; tint: Rgb; swatch: string }[] = [
  { id: 'fair', name: 'Fair', tint: [1.14, 1.16, 1.18], swatch: '#e6bfa0' },
  { id: 'light', name: 'Light', tint: [1, 1, 1], swatch: '#d9a882' },
  { id: 'tan', name: 'Tan', tint: [0.8, 0.7, 0.58], swatch: '#bd8659' },
  { id: 'brown', name: 'Brown', tint: [0.52, 0.41, 0.31], swatch: '#8f5f3c' },
  { id: 'dark', name: 'Dark', tint: [0.3, 0.215, 0.16], swatch: '#5f3c27' },
  { id: 'deep', name: 'Deep', tint: [0.17, 0.12, 0.095], swatch: '#3f281c' },
]

/** Linear colours. Without one, hair stays as it was modelled. */
export const HAIRS: readonly { id: string; name: string; colour?: Rgb; swatch: string }[] = [
  { id: 'natural', name: 'Natural brown', swatch: '#5a4130' },
  { id: 'black', name: 'Black', colour: [0.014, 0.011, 0.01], swatch: '#1d1917' },
  { id: 'chestnut', name: 'Chestnut', colour: [0.13, 0.055, 0.026], swatch: '#70402a' },
  { id: 'copper', name: 'Copper', colour: [0.25, 0.078, 0.028], swatch: '#a14c22' },
  { id: 'blond', name: 'Sun-bleached', colour: [0.36, 0.23, 0.1], swatch: '#c9a468' },
  { id: 'silver', name: 'Silver', colour: [0.34, 0.33, 0.31], swatch: '#b5b2ad' },
]

interface Cut {
  id: string
  name: Record<Sex, string>
  /** Trunks to the thigh, or a one-piece. If not given, each body wears its usual one. */
  long?: Partial<Record<Sex, boolean>>
  shirt?: boolean
}

export const SWIMWEAR: readonly Cut[] = [
  { id: 'usual', name: { man: 'Jammers', woman: 'Two-piece' } },
  { id: 'other', name: { man: 'Short trunks', woman: 'One-piece' }, long: { man: false, woman: true } },
  { id: 'shirt', name: { man: 'Jammers and swim shirt', woman: 'Two-piece and swim shirt' }, shirt: true },
]

export const PATTERNS = [
  { id: 'plain', name: 'Plain', kind: 0 },
  { id: 'panels', name: 'Side panels', kind: 3 },
  { id: 'stripes', name: 'Stripes', kind: 1 },
  { id: 'flowers', name: 'Hibiscus', kind: 2 },
  { id: 'fade', name: 'Fade', kind: 4 },
] as const

export const skinOf = (id?: string) => SKINS.find((s) => s.id === id) ?? SKINS[1]!
export const hairOf = (id?: string) => HAIRS.find((h) => h.id === id) ?? HAIRS[0]!
export const patternOf = (id?: string) => PATTERNS.find((p) => p.id === id) ?? PATTERNS[0]
export const swimwearOf = (id?: string) => SWIMWEAR.find((s) => s.id === id) ?? SWIMWEAR[0]!

/** A #rrggbb colour as the light it reflects. */
export function linear(hex: string): [number, number, number] {
  const n = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0x1f4e79
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
}
