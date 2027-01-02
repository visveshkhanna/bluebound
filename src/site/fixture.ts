import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Sea } from '../sim/waves'
import { PLACES } from './places'
import { readIce } from './polar'
import { lidoOf } from './pool'
import { readTown } from './town'
import { watersOf } from './waters'
import { buildSite, quietOf, swellOf, type SiteInfo } from './site'

function unpacked(path: string): ArrayBuffer {
  const raw = gunzipSync(readFileSync(path))
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer
}

/** A place's own files, read from disk for the tests. */
export function readSite(id: string, root = 'public/sites') {
  const info: SiteInfo = JSON.parse(readFileSync(`${root}/${id}/site.json`, 'utf8'))
  return buildSite(
    info,
    unpacked(`${root}/${id}/height.dat`),
    info.far && unpacked(`${root}/${id}/far.dat`),
    info.town && readTown(unpacked(`${root}/${id}/town.dat`)),
    info.stones && new Float32Array(unpacked(`${root}/${id}/stones.dat`)),
    info.polar && readIce(unpacked('public/ice/bergs.bin')),
  )
}

/** Everything a swimmer needs to know about a place on one of its days. */
export function envOf({ info, terrain }: ReturnType<typeof readSite>, day = info.sea, size = 1) {
  const sea = new Sea(swellOf(info, terrain, day, size))
  if (info.polar) sea.falls = info.polar.falls
  return { terrain, sea, bounds: info.bounds, quiet: quietOf(info), waters: watersOf(info), ...(info.pool && { lido: lidoOf(info.pool) }), ...(terrain.ice && { ice: terrain.ice }) }
}

/** Every place on each of its days. */
export const DAYS = PLACES.flatMap(({ id }) => {
  const site = readSite(id)
  return [site.info.sea, ...(site.info.otherSeas ?? [])].map((sea) => ({
    label: sea.name ? `${site.info.name}, ${sea.name}` : site.info.name,
    site,
    info: site.info,
    env: envOf(site, sea),
  }))
})
