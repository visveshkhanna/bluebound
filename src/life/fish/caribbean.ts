import type { Kind } from './species'

const school = {
  stroke: 'tail', habit: 'hover', travel: 0.34, hop: 0.14, spacing: 1.8, high: [0.42, 1.2], low: 0.32,
  stride: [0.25, 1], bites: [0, 0], tilt: 0.1, stay: [25, 70], supple: 0.33, deep: 0.17, spread: 0.13, shy: 1.7, manner: 'graze',
} as const

export const caribbean = {
  blueTang: { ...school, looks: { blueTang: 1 }, habit: 'graze', low: 0.07, high: [0.23, 0.84], bites: [3, 8], tilt: 0.82, deep: 0.27, shy: 2.4 },
  atlanticSergeant: { ...school, looks: { atlanticSergeant: 1 }, stroke: 'oar', travel: 0.22, deep: 0.25, shy: 1.1, manner: 'nip' },
  stoplight: { ...school, looks: { stoplight: 1 }, stroke: 'oar', habit: 'graze', travel: 0.43, spacing: 2.5, low: 0.08, stride: [0.45, 1.6], bites: [1, 4], tilt: 0.75, supple: 0.51, shy: 3.6 },
  bluehead: { ...school, looks: { bluehead: 1 }, stroke: 'oar', habit: 'roam', hop: 0.31, low: 0.15, high: [0.2, 0.66], stride: [0.4, 2.1], spacing: 3.4, supple: 0.72, deep: 0.13, shy: 1.2, manner: 'curious' },
  frenchGrunt: { ...school, looks: { frenchGrunt: 1 }, stay: [45, 110], high: [0.36, 0.86] },
  yellowtailSnapper: { ...school, looks: { yellowtailSnapper: 1 }, high: [0.9, 2.1], travel: 0.6, hop: 0.32, spacing: 2.6, stay: [4, 9], shy: 1.7, manner: 'curious' },
  barracuda: { ...school, looks: { barracuda: 1 }, low: 1.6, high: [1.6, 2.1], travel: 0.39, hop: 0.018, stay: [80, 155], supple: 0.08, deep: 0.12, spread: 0.05, shy: 2.4, manner: 'shadow' },
} as const satisfies Record<string, Kind>
