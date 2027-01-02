export const months = ['Current', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const currentMonth = (choice = 0) => choice || new Date().getMonth() + 1

export interface Cycle {
  warmth: number
  winterSwell: number
  visitors: { species: string; first: number; last: number; residents: number; note: string }[]
}

const honu = { species: 'Green turtle', first: 9, last: 4, residents: 3, note: 'Some green turtles leave to nest in summer.' }
const cycles: Record<string, Cycle> = {
  'hanauma-bay': { warmth: 1.5, winterSwell: -0.12, visitors: [honu] },
  'waimea-bay': { warmth: 1.5, winterSwell: 0.24, visitors: [honu,
    { species: 'Humpback whale', first: 11, last: 4, residents: 0, note: 'Humpbacks visit November to April.' }] },
  'la-jolla': { warmth: 3, winterSwell: 0.16, visitors: [
    { species: 'Gray whale', first: 12, last: 3, residents: 0, note: 'Gray whales pass December to March.' },
    { species: 'Leopard shark', first: 6, last: 10, residents: 2, note: 'Leopard sharks gather June to October.' }] },
  'trunk-bay': { warmth: 1.4, winterSwell: 0.13, visitors: [
    { species: 'Hawksbill turtle', first: 8, last: 11, residents: 0, note: 'Hawksbill nesting peaks August to November.' }] },
}

export function season(site: string, month: number, cycle = cycles[site]) {
  const winter = Math.cos((month - 1) * Math.PI / 6)
  const warm = Math.cos((month - 8.5) * Math.PI / 6)
  const wave = winter * (cycle?.winterSwell ?? 0)
  return {
    tilt: 23.44 * Math.cos((month - 6.2) * Math.PI / 6) * Math.PI / 180,
    temperature: warm * (cycle?.warmth ?? 0), swell: 1 + wave, clarity: 1 - wave * 0.55,
    note: cycle?.visitors.flatMap(v => v.note || []).join(' ') ?? '',
    present(species: string, rank: number) {
      const v = cycle?.visitors.find(a => a.species === species)
      return !v || rank < v.residents || (v.first <= v.last ? month >= v.first && month <= v.last : month >= v.first || month <= v.last)
    },
  }
}
