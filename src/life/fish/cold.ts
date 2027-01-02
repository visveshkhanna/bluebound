import type { Kind } from './species'

const cod = { stroke: 'tail', habit: 'hover', travel: 0.4, hop: 0.2, spacing: 2.6, high: [0.4, 1.5], low: 0.3, stride: [0.8, 3], bites: [0, 2], tilt: 0.45, stay: [12, 40], supple: 0.6, deep: 0.11, spread: 0.2, shy: 2.6, manner: 'curious' } as const
const wrasse = { stroke: 'oar', habit: 'roam', shelter: true, travel: 0.36, hop: 0.24, spacing: 3.4, high: [0.15, 0.6], low: 0.12, stride: [0.4, 1.9], bites: [0, 3], tilt: 0.55, stay: [14, 45], supple: 0.6, deep: 0.13, spread: 0.18, shy: 1.5, manner: 'curious' } as const
/** Sits on its side fins on the bottom and moves in short hops. */
const sitter = { stroke: 'tail', habit: 'roam', shelter: true, travel: 0.3, hop: 0.34, spacing: 3, high: [0.05, 0.14], low: 0.02, stride: [0.3, 1.4], bites: [0, 0], tilt: 0.1, stay: [40, 120], supple: 0.65, deep: 0.11, spread: 0.2, shy: 1, manner: 'graze' } as const
const rockfish = { stroke: 'scull', habit: 'hover', shelter: true, travel: 0.28, hop: 0.14, spacing: 2.4, high: [0.3, 1.2], low: 0.16, stride: [0.3, 1.2], bites: [0, 0], tilt: 0.1, stay: [30, 90], supple: 0.3, deep: 0.16, spread: 0.18, shy: 1.6, manner: 'graze' } as const
const school = { stroke: 'tail', habit: 'hover', travel: 0.5, hop: 0.26, spacing: 1.9, high: [0.8, 2.6], low: 0.5, stride: [0.5, 2], bites: [0, 1], tilt: 0.4, stay: [6, 22], supple: 0.4, deep: 0.15, spread: 0.14, shy: 2.2, manner: 'graze' } as const

/** Fish of cold and temperate coasts, north and south. */
export const cold = {
  cod: { ...cod, looks: { cod: 1 } },
  pollack: { ...cod, looks: { pollack: 1 }, travel: 0.48, high: [0.8, 2.6], low: 0.6, bites: [0, 0], stay: [10, 30] },
  saithe: { ...school, looks: { saithe: 1 }, travel: 0.62, high: [1, 3.4], deep: 0.1 },
  ballan: { ...wrasse, looks: { ballan: 1 }, deep: 0.16, bites: [1, 4] },
  cuckoo: { ...wrasse, looks: { cuckoo: 1 }, territorial: true, manner: 'guard', shy: 1 },
  goldsinny: { ...wrasse, looks: { goldsinny: 1 }, travel: 0.26, spacing: 2.4, high: [0.08, 0.35], low: 0.08 },
  polarCod: { ...school, looks: { polarCod: 1 }, travel: 0.32, high: [0.5, 2], deep: 0.09 },
  sculpin: { ...sitter, looks: { sculpin: 1 } },
  greenling: { ...wrasse, looks: { greenling: 1 }, deep: 0.13, territorial: true, manner: 'guard' },
  blackRockfish: { ...rockfish, looks: { blackRockfish: 1 }, high: [0.8, 2.8], low: 0.5, spacing: 2.2 },
  copperRockfish: { ...rockfish, looks: { copperRockfish: 1 }, deep: 0.18, high: [0.08, 0.4], low: 0.06 },
  stripedPerch: { ...school, looks: { stripedPerch: 1 }, stroke: 'oar', travel: 0.34, high: [0.4, 1.6], bites: [0, 2], deep: 0.21 },
  chromis: { ...school, looks: { chromis: 1 }, stroke: 'oar', travel: 0.24, hop: 0.16, high: [0.8, 2.8], deep: 0.18, shy: 1.3 },
  salema: { ...school, looks: { salema: 1 }, habit: 'graze', low: 0.07, high: [0.3, 1], bites: [3, 9], tilt: 0.7, shy: 2.6 },
  ornateWrasse: { ...wrasse, looks: { ornateWrasse: 1 }, travel: 0.42, deep: 0.12, shy: 1 },
  bream: { ...school, looks: { bream: 1 }, high: [0.3, 1.2], low: 0.14, bites: [0, 3], tilt: 0.6, deep: 0.21, shy: 2.6 },
  groper: { ...wrasse, looks: { groper: 1 }, deep: 0.18, travel: 0.4, bites: [1, 4], stay: [10, 30], shy: 0.8 },
  mado: { ...school, looks: { mado: 1 }, stroke: 'oar', travel: 0.3, high: [0.4, 1.5], deep: 0.18, shy: 1 },
  spotty: { ...wrasse, looks: { spotty: 1 }, deep: 0.15, high: [0.2, 0.9] },
  blueCod: { ...sitter, looks: { blueCod: 1 }, high: [0.06, 0.3], low: 0.03, stay: [10, 40], manner: 'curious' },
  hottentot: { ...school, looks: { hottentot: 1 }, high: [0.5, 2], deep: 0.17 },
  rockcod: { ...sitter, looks: { rockcod: 1 } },
} as const satisfies Record<string, Kind>
