import type { Kind } from './species'

const rockcod = {
  stroke: 'oar', habit: 'graze', perches: true, travel: 0.3, hop: 0.2, spacing: 3, high: [0.08, 0.3], low: 0.012,
  stride: [0.4, 2], bites: [0, 1], tilt: 0.25, stay: [90, 240], supple: 0.6, deep: 0.1, spread: 0.2, shy: 1.4, manner: 'graze',
} as const

/** Fish of Antarctic coasts. */
export const polar = {
  emeraldRockcod: { ...rockcod, looks: { 'emerald-rockcod': 1 } },
  icefish: { ...rockcod, looks: { 'blackfin-icefish': 1 }, travel: 0.34, hop: 0.16, high: [0.15, 0.6], stride: [0.6, 3], bites: [0, 0], stay: [120, 300], supple: 0.5, deep: 0.085, spread: 0.16, shy: 2 },
  baldRockcod: { ...rockcod, looks: { 'bald-rockcod': 1 }, perches: false, hangs: 0.05, habit: 'hover', hop: 0.14, spacing: 2.2, bites: [0, 0], stay: [30, 90], deep: 0.085, shy: 1.8, manner: 'curious' },
  silverfish: { ...rockcod, looks: { silverfish: 1 }, perches: false, stroke: 'tail', habit: 'hover', travel: 0.4, hop: 0.2, spacing: 1.9, high: [2, 5], low: 1.6, bites: [0, 0], stay: [8, 30], supple: 0.6, deep: 0.075, shy: 2.6 },
} as const satisfies Record<string, Kind>
