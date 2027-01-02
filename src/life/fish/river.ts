import type { Kind } from './species'

const sunfish = {
  stroke: 'oar', habit: 'hover', travel: 0.24, hop: 0.13, spacing: 2.4, high: [0.3, 1.1], low: 0.2,
  stride: [0.3, 1.2], bites: [0, 2], tilt: 0.4, stay: [20, 70], supple: 0.4, deep: 0.22, spread: 0.2, shy: 1.2, manner: 'curious',
} as const

/** Fish of a spring-fed river in Florida. */
export const river = {
  redbreast: { ...sunfish, looks: { redbreast: 1 }, deep: 0.19 },
  bluegill: { ...sunfish, looks: { bluegill: 1 }, habit: 'roam', shy: 1.4 },
  largemouthBass: { ...sunfish, looks: { largemouthBass: 1 }, stroke: 'tail', travel: 0.34, hop: 0.14, spacing: 3, high: [0.5, 1.5], low: 0.35, bites: [0, 0], tilt: 0.15, stay: [40, 120], supple: 0.45, deep: 0.14, shy: 2.6, manner: 'shadow' },
  mullet: { ...sunfish, looks: { mullet: 1 }, stroke: 'tail', habit: 'graze', travel: 0.62, hop: 0.24, spacing: 1.8, high: [0.5, 1.8], low: 0.08, stride: [0.4, 1.6], bites: [2, 6], tilt: 0.5, stay: [10, 30], supple: 0.5, deep: 0.13, spread: 0.12, shy: 3, manner: 'graze' },
  gar: { ...sunfish, looks: { gar: 1 }, stroke: 'tail', travel: 0.28, hop: 0.07, spacing: 1.6, high: [1.1, 2.8], low: 0.9, stride: [0.4, 1.6], bites: [0, 0], tilt: 0.05, stay: [60, 160], supple: 0.3, deep: 0.07, spread: 0.18, shy: 2, manner: 'graze' },
} as const satisfies Record<string, Kind>
