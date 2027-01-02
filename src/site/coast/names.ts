import { coordinates, sceneId, type Scene } from './scenes'
import type { Point } from './world'

interface Listed extends Point {
  name: string
  country: string
  kind: 'region' | 'lake' | 'town'
  key: string
  /** Ten times the logarithm of how many people live there. */
  size: number
}

export interface NameFile {
  countries: Record<string, string>
  regions: string[]
  lakes: string[]
  towns: string[]
}

export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036fʻ’'.]/g, '').replace(/[-–]/g, ' ').toLowerCase().trim()

/** Other names that people use, by what the list has. */
const ALSO: Readonly<Record<string, string>> = {
  usa: 'united states', us: 'united states', america: 'united states', uk: 'united kingdom', britain: 'united kingdom', england: 'united kingdom',
  scotland: 'united kingdom', uae: 'united arab emirates', holland: 'netherlands', 'the netherlands': 'netherlands', burma: 'myanmar',
  bombay: 'mumbai', madras: 'chennai', calcutta: 'kolkata', constantinople: 'istanbul', 'lac leman': 'lake geneva', saigon: 'ho chi minh city',
  'czech republic': 'czechia', turkiye: 'turkey', 'the gambia': 'gambia', 'the bahamas': 'bahamas', 'cote divoire': 'ivory coast', 'cabo verde': 'cape verde', espana: 'spain', italia: 'italy', brasil: 'brazil', norge: 'norway', 'east timor': 'timor leste',
}

/** Names of coasts all over the world. No search service is asked. */
export class Names {
  private readonly all: Listed[] = []
  private readonly countries = new Map<string, { code: string; name: string }>()

  constructor({ countries, regions, lakes, towns }: NameFile) {
    for (const [code, name] of Object.entries(countries)) this.countries.set(plain(name), { code, name })
    const nation = (code: string) => countries[code] ?? ''
    for (const line of regions) {
      const [name, code, lat, lon] = line.split('|') as [string, string, string, string]
      this.all.push({ name, country: nation(code), latitude: +lat, longitude: +lon, kind: 'region', key: plain(name), size: 62 })
    }
    for (const line of lakes) {
      const [name, lat, lon] = line.split('|') as [string, string, string]
      this.all.push({ name, country: '', latitude: +lat, longitude: +lon, kind: 'lake', key: plain(name), size: 45 })
    }
    for (const line of towns) {
      const [name, code, lat, lon, size] = line.split('|') as [string, string, string, string, string]
      this.all.push({ name, country: nation(code), latitude: +lat, longitude: +lon, kind: 'town', key: plain(name), size: +size })
    }
  }

  /** Coasts that answer to a name, the likeliest first. A country gives its best known ones. */
  find(query: string, most = 4): Scene[] {
    const typed = plain(query)
    const q = ALSO[typed] ?? typed
    if (q.length < 2) return []
    const nation = this.countries.get(q)?.name
    const [place, inside] = q.includes(',') ? q.split(',', 2).map((s) => s.trim()) as [string, string] : [q, '']
    const scored: { at: Listed; score: number }[] = []
    for (const at of this.all) {
      let score = 0
      if (nation) score = at.country === nation && at.kind !== 'lake' ? 100 + at.size * 0.4 + (at.kind === 'region' ? 12 : 0) : 0
      if (at.key === place) score = Math.max(score, 200 + at.size)
      else if (!nation && place.length > 2) {
        if (at.key.startsWith(place)) score = 110 + at.size - Math.min(30, at.key.length - place.length)
        else if (at.key.includes(' ' + place)) score = 80 + at.size
      }
      if (score && inside && !plain(at.country).startsWith(ALSO[inside] ?? inside)) score = 0
      if (score) scored.push({ at, score })
    }
    scored.sort((a, b) => b.score - a.score)
    const out: Scene[] = []
    for (const { at } of scored) {
      const scene = this.scene(at, at.name, at.country || 'Lake')
      // A region and the town in the middle of it are one coast.
      if (out.some((o) => o.id === scene.id || Math.hypot(o.latitude - at.latitude, o.longitude - at.longitude) < 0.06 || o.name === at.name && o.region === scene.region)) continue
      out.push(scene)
      if (out.length === most) break
    }
    return out
  }

  /** A point on the map, called after the town beside it if there is one. */
  at(point: Point, name?: string): Scene {
    const near = this.near(point)
    return this.scene(point, name ?? (near && near.away < 12 ? 'Near ' + near.name : coordinates(point)), (near && near.away < 300 && near.country) || 'Far from any town')
  }

  near({ latitude, longitude }: Point): { name: string; country: string; size: number; away: number } | undefined {
    let best: Listed | undefined
    let least = Infinity
    const narrow = Math.cos((latitude * Math.PI) / 180)
    for (const t of this.all) {
      if (t.kind !== 'town') continue
      const across = ((((t.longitude - longitude + 540) % 360) + 360) % 360 - 180) * narrow
      const d = across ** 2 + (t.latitude - latitude) ** 2
      if (d < least) [least, best] = [d, t]
    }
    return best && { name: best.name, country: best.country, size: best.size, away: Math.sqrt(least) * 111.2 }
  }

  /** Towns and cities within so many kilometres, and where they lie from there in metres, east and south. */
  cities({ latitude, longitude }: Point, km: number): { name: string; size: number; x: number; z: number }[] {
    const narrow = Math.cos((latitude * Math.PI) / 180) * 111320
    return this.all.filter((t) => t.kind === 'town' && Math.abs(t.latitude - latitude) < km / 100).map((t) => ({
      name: t.name, size: t.size, x: ((((t.longitude - longitude + 540) % 360) + 360) % 360 - 180) * narrow, z: (latitude - t.latitude) * 111320,
    })).filter((t) => Math.hypot(t.x, t.z) < km * 1000).sort((a, b) => b.size - a.size)
  }

  private scene({ latitude, longitude }: Point, name: string, region: string): Scene {
    const at = { latitude: Number(latitude.toFixed(3)), longitude: Number(longitude.toFixed(3)) }
    return { ...at, id: sceneId(at), name, region }
  }
}
