import type { Area, Region, Site } from '../site/site'
import type { Vec3 } from '../sim/types'
import { drawChart, put, sheet } from './chart'
import { el } from './dom'
import { foot, type Screen } from './screens'
import { distanceIn, lengthIn, type Units } from './units'

/** Somewhere an animal was met. */
export interface Found {
  name: string
  x: number
  z: number
}

interface MapSource {
  /** The player, and which way they face in radians, as for a swimmer. */
  me(): { position: Vec3; yaw: number }
  boats(): readonly { x: number; z: number }[]
  visited(region: Region): boolean
  found(): readonly Found[]
  units(): Units
  back(): void
}

const ROOM = 60

/** The chart of the whole place, with the player and everything met so far. */
export class MapScreen implements Screen {
  readonly root = el('section', { className: 'map' })
  readonly reach = 1.2
  private readonly holder = el('div', { className: 'map-holder' })
  private readonly title = el('div', { className: 'map-title' })
  private near = true
  private drawn = ''
  private face?: HTMLElement
  private readonly area: { near: Area; whole: Area }

  constructor(private readonly site: Site, private readonly source: MapSource) {
    const { info } = site
    const around = (regions: readonly Region[], more: readonly { x: number; z: number }[]): Area => {
      const all = [...regions.map((r) => ({ x: r.x, z: r.z, r: r.radius })), ...more.map((e) => ({ ...e, r: 20 }))]
      return {
        west: Math.min(...all.map((a) => a.x - a.r)) - ROOM, east: Math.max(...all.map((a) => a.x + a.r)) + ROOM,
        north: Math.min(...all.map((a) => a.z - a.r)) - ROOM, south: Math.max(...all.map((a) => a.z + a.r)) + ROOM,
      }
    }
    this.area = {
      near: around(info.regions.filter((r) => !r.offshore), info.entries),
      whole: around(info.regions, [...info.entries, ...info.bounds.water.map(([x, z]) => ({ x, z }))]),
    }
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Map')
    this.root.append(this.holder, this.title, foot([['Z', 'Closer or wider']], { label: 'Back', go: source.back }))
  }

  open(): void {
    const { x, z } = this.source.me().position
    const { west, east, north, south } = this.area.near
    this.near = x > west && x < east && z > north && z < south
    this.fill()
  }

  key(e: KeyboardEvent): boolean | void {
    if (e.code !== 'KeyZ' || e.repeat || e.ctrlKey || e.metaKey) return
    this.near = !this.near
    this.fill()
    return true
  }

  private fill(): void {
    const { site, source, near } = this
    const { info } = site
    const area = near ? this.area.near : this.area.whole
    const units = source.units()
    const key = `${near}${units}`
    if (this.drawn !== key) {
      const shape = (area.east - area.west) / (area.south - area.north)
      const sheet_ = sheet(drawChart(site, area, Math.round(Math.min(1700, 1150 * shape)), { soundings: units, waters: info.regions.filter((r) => near ? !r.offshore : r.offshore || r.radius > 60) }))
      this.holder.replaceChildren(sheet_)
      this.face = sheet_.firstElementChild as HTMLElement
      this.drawn = key
    }
    const face = this.face!
    face.querySelectorAll('.pin').forEach((p) => p.remove())
    const pin = (kind: string, x: number, z: number, text = '') => {
      if (x < area.west || x > area.east || z < area.north || z > area.south) return
      const node = el('span', { className: `pin ${kind}` }, el('i'), ...(text ? [el('b', {}, text)] : []))
      put(node, area, x, z)
      face.append(node)
      return node
    }
    for (const region of info.regions) if (source.visited(region)) pin('visited', region.x, region.z)
    // Names go over the land, where they hide nothing.
    const aside = (area.east - area.west) * 0.08
    for (const e of info.entries) {
      const left = e.x - aside * 1.9 > area.west && site.terrain.heightAt(e.x - aside, e.z) > site.terrain.heightAt(e.x + aside, e.z)
      pin(left ? 'way left' : 'way above', e.x, e.z, e.name)
    }
    const boats = source.boats()
    for (const b of boats) pin('boat', b.x, b.z)
    const found = source.found()
    for (const f of found) pin('animal', f.x, f.z, f.name)
    const { position, yaw } = source.me()
    const me = pin('me', position.x, position.z)
    me?.style.setProperty('--turn', `${-yaw}rad`)
    const seen = info.regions.filter((r) => source.visited(r)).length
    const scale = niceScale(area.east - area.west)
    const closest = info.entries.reduce((best, e) => Math.min(best, Math.hypot(e.x - position.x, e.z - position.z)), Infinity)
    const rows: [string, string][] = [
      ['Waters visited', `${seen} of ${info.regions.length}`],
      ['Animals marked', String(found.length)],
      ['Nearest way out', distanceIn(closest, units)],
      ['Water below you', lengthIn(Math.max(0, -site.terrain.heightAt(position.x, position.z)), units)],
    ]
    const bar = el('div', { className: 'map-scale' }, el('span', { className: 'scale' }), el('span', {}, distanceIn(scale, units)))
    bar.style.setProperty('--share', String(scale / (area.east - area.west)))
    this.title.replaceChildren(
      el('h2', {}, info.name),
      el('p', { className: 'region' }, info.region),
      el('p', { className: 'small' }, `Soundings in ${units === 'metric' ? 'metres' : 'feet'}. Not for navigation.`),
      el('dl', {}, ...rows.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])),
      el('ul', { className: 'map-key' }, ...([['me', 'You'], ['way', 'Way in'], ['visited', 'Visited'], ['animal', 'Animal met'], ...(boats.length ? [['boat', 'Boat']] : [])] as [string, string][]).map(([kind, text]) => el('li', { className: `pin ${kind}` }, el('i'), text))),
    )
    face.append(bar)
    face.querySelectorAll('.map-scale').forEach((b) => b !== bar && b.remove())
  }
}

function niceScale(width: number): number {
  const aim = width / 6
  const power = 10 ** Math.floor(Math.log10(aim))
  return ([5, 2, 1].find((n) => n * power <= aim) ?? 1) * power
}
