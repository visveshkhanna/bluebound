import { frightening } from '../life/calm'
import { FISH } from '../life/catalogue'
import countries from './countries.json'
import { pointFor } from './coast/scenes'
import { surveys } from './index'
import type { Place } from './places'

/** A point typed as two numbers, north first. */
export function typedPoint(query: string) {
  const point = /^([+-]?\d+(?:\.\d+)?)\s*°?\s*([NS]?)[,\s]+([+-]?\d+(?:\.\d+)?)\s*°?\s*([EW]?)$/i.exec(query.trim())
  if (!point || Math.abs(+point[1]!) > 90 || Math.abs(+point[3]!) > 180) return
  return { latitude: +point[1]! * (/s/i.test(point[2]!) ? -1 : 1), longitude: +point[3]! * (/w/i.test(point[4]!) ? -1 : 1) }
}

const normal = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036fʻ’'.]/g, '').toLowerCase().trim()

const regions = {
  'North America': [45, -100], 'South America': [-15, -60], Europe: [51, 14], Africa: [3, 20],
  Asia: [38, 95], 'South Asia': [23, 80], 'Southeast Asia': [9, 106], Oceania: [-20, 155],
  Caribbean: [16, -73], Mediterranean: [36, 18], Scandinavia: [63, 16], Patagonia: [-48, -70],
  Pacific: [0, -160], Atlantic: [20, -38], 'Indian Ocean': [-15, 79], Antarctica: [-85, 0],
  UK: countries['United Kingdom'], Maldives: [3, 73], Singapore: [1.35, 103.8], Bali: [-8.4, 115.2],
}
const references = new Map(Object.entries({ ...countries, ...regions }).map(([name, point]) => [normal(name), { name, point }]))

function nearest(places: readonly Place[], lat: number, lon: number, name?: string) {
  const rad = Math.PI / 180
  const distance = (p: Place) => {
    const { latitude, longitude } = pointFor(p.id)
    return Math.sin((latitude - lat) * rad / 2) ** 2 +
      Math.cos(latitude * rad) * Math.cos(lat * rad) * Math.sin((longitude - lon) * rad / 2) ** 2
  }
  const results = [...places].sort((a, b) => distance(a) - distance(b)).slice(0, 1)
  const label = name ? `Nearest to ${name} (approx. ${lat}°, ${lon}°)` : 'Nearest place'
  return { results, label }
}

function terms(p: Place, calm: boolean) {
  const s = surveys[p.id]!
  const animals = [...s.life, ...s.fish.map(id => FISH[id as keyof typeof FISH]?.name ?? id), ...(s.turtles ?? []), ...(s.grazers ?? []),
    s.rays && 'Eagle ray', s.stingrays && 'Southern stingray', s.offshore && 'Spinner dolphin', s.offshore && 'Humpback whale',
    s.grayWhale && 'Gray whale', s.lions && 'California sea lion', s.sharks && 'Leopard shark', s.hunter, p.id === 'neko-harbour' && 'penguins seals ice iceberg polar cold dry suit Leopard seal minke Humpback whale skua petrel tern sheathbill Antarctica snow glacier']
    .filter(a => a && (!calm || !frightening(String(a))))
  return normal([p.name, p.region, p.country, p.difficulty, p.difficulty === 'easy' ? 'beginner' : p.difficulty === 'hard' ? 'advanced' : 'moderate',
    ...(p.activities ?? ['swimming', 'freediving', 'scuba diving', 'snorkelling']), s.boat && 'boat', ...animals].filter(Boolean).join(' '))
}


function edits(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 0; i < a.length; i++) {
    let last = i
    row[0] = i + 1
    for (let j = 1; j <= b.length; j++) {
      const old = row[j]!
      row[j] = Math.min(old + 1, row[j - 1]! + 1, last + Number(a[i] !== b[j - 1]))
      last = old
    }
  }
  return row[b.length]!
}

export const CLOSEST = 'No exact match · Closest spelling'

export function search(places: readonly Place[], query: string, calm = false) {
  const q = normal(query)
  const point = typedPoint(query)
  if (point) return nearest(places, point.latitude, point.longitude)
  const words = q.split(/[ ,]+/)
  const results = places.filter(p => {
    const index = terms(p, calm)
    return words.every(w => index.includes(w))
  })
  if (results.length || !places.length) return { results, label: '' }
  const reference = references.get(q)
  if (reference) return nearest(places, reference.point[0]!, reference.point[1]!, reference.name)
  const score = (p: Place) => {
    const tokens = terms(p, calm).split(/\s+/)
    return words.reduce((n, w) => n + Math.min(...tokens.map(t => edits(w, t))), 0)
  }
  return { results: [...places].sort((a, b) => score(a) - score(b)).slice(0, 1), label: CLOSEST }
}
