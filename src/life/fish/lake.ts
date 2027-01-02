import type { Kind } from './species'

const trout = {
  stroke: 'tail', habit: 'hover', travel: 0.42, hop: 0.16, spacing: 3.2, high: [0.5, 1.6], low: 0.4,
  stride: [0.8, 3], bites: [0, 0], tilt: 0.2, stay: [12, 40], supple: 0.5, deep: 0.12, spread: 0.18, shy: 3, manner: 'graze',
} as const

/** Fish of a cold mountain lake. */
export const lake = {
  redside: { ...trout, looks: { redside: 1 }, travel: 0.26, hop: 0.16, spacing: 1.9, high: [0.25, 0.9], low: 0.16, stride: [0.2, 1], bites: [0, 2], tilt: 0.5, stay: [14, 45], supple: 0.55, deep: 0.13, spread: 0.2, shy: 1.5, manner: 'curious' },
  rainbowTrout: { ...trout, looks: { rainbowTrout: 1 } },
  brownTrout: { ...trout, looks: { brownTrout: 1 }, habit: 'hover', travel: 0.36, high: [0.3, 0.9], low: 0.25, stay: [40, 110], shy: 3.8 },
  lakeTrout: { ...trout, looks: { lakeTrout: 1 }, travel: 0.48, high: [0.6, 2.4], low: 0.5, stay: [20, 60], supple: 0.4, shy: 3.4, manner: 'shadow' },
  kokanee: { ...trout, looks: { kokanee: 1 }, travel: 0.55, hop: 0.34, spacing: 2, high: [2.2, 5.5], low: 2, stay: [3, 9], deep: 0.12, spread: 0.1, shy: 2.6 },
} as const satisfies Record<string, Kind>
