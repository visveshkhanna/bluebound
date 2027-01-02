export const months = ['Current', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const currentMonth = (choice = 0) => choice || new Date().getMonth() + 1

export interface Cycle {
  warmth: number
  winterSwell: number
  visitors: { species: string; first: number; last: number; residents: number; note: string }[]
}

export function season(month: number, cycle?: Cycle) {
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
