/** Where the last swim was, so that it can be taken up again before anything else has loaded. */
export interface Visit {
  site: string
  entry: string
  sea: number
  hour: number
  sky: number
}

const KEY = 'bluebound.visit'

export function loadVisit(): Visit | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Record<keyof Visit, unknown>> | null
    if (!saved || typeof saved.site !== 'string' || typeof saved.entry !== 'string') return
    const number = (v: unknown, most: number, otherwise: number) => (typeof v === 'number' && v >= 0 && v <= most ? v : otherwise)
    return { site: saved.site, entry: saved.entry, sea: Math.floor(number(saved.sea, 9, 0)), hour: number(saved.hour, 24, 12), sky: Math.floor(number(saved.sky, 2, 0)) }
  } catch {
    return
  }
}

export function saveVisit(visit: Visit): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(visit))
  } catch {
    // The next visit then starts at the beginning.
  }
}
