import { readFileSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

const index = {}
for (const folder of readdirSync('public/sites', { withFileTypes: true })) {
  if (!folder.isDirectory()) continue
  const read = (file: string) => JSON.parse(readFileSync(`public/sites/${folder.name}/${file}.json`, 'utf8'))
  const s = read('site')
  Object.assign(index, { [s.id]: {
    latitude: s.latitude, longitude: s.longitude, entries: s.entries.map(e => e.id), credits: s.credits,
    fish: read('fish').species.map(f => f.id), life: s.regions.flatMap(r => r.life ?? []),
    boat: !!s.moorings?.length, turtles: s.honu?.map(t => t.species === 'hawksbill' ? 'Hawksbill turtle' : 'Green turtle'),
    grazers: s.grazers && [...new Set(s.grazers.map(g => g.species))],
    rays: !!s.eagleRay, stingrays: !!s.stingrays?.length, offshore: !!s.offshore,
    lions: !!s.seaLions?.length, sharks: !!s.leopardSharks?.length, grayWhale: !!s.grayWhale, hunter: s.hunter,
  } })
}

export default defineConfig({ define: { __SITES__: JSON.stringify(index) } })
