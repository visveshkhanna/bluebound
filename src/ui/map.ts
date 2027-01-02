import { CALLED } from '../game/crafts'
import { frightening } from '../life/calm'
import type { Game } from '../game/game'
import { held, landing, requestBoat } from '../game/travel'
import { device } from '../input/device'
import { nameOf } from '../input/keys'
import { CRAFTS } from '../sim/craft'
import type { Area, Region, Site } from '../site/site'
import type { Vec3 } from '../sim/types'
import { drawChart, put, sheet } from './chart'
import { el } from './dom'
import { foot, type Screen } from './screens'
import { tideNow } from './tidetable'
import { distanceIn, lengthIn, type Units } from './units'

/** Somewhere an animal was met. */
export interface Found {
  name: string
  x: number
  z: number
}

interface MapSource {
  game(): Game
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
    const game = this.source.game()
    if (e.code === game.settings.keys.call && !e.repeat && !e.ctrlKey && !e.metaKey && !game.swimmer.passage) {
      requestBoat(game)
      game.play()
      return true
    }
    if (e.code !== 'KeyZ' || e.repeat || e.ctrlKey || e.metaKey) return
    this.near = !this.near
    this.fill()
    return true
  }

  private fill(): void {
    const { site, source, near } = this
    const { info } = site
    const game = source.game()
    const area = near ? this.area.near : this.area.whole
    const units = source.units()
    const shape = (area.east - area.west) / (area.south - area.north)
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    const wide = Math.min(this.holder.clientWidth || innerWidth * 0.7, (innerHeight - 7.6 * rem) * shape)
    const key = [near, units, Math.round(wide), rem].join()
    if (this.drawn !== key) {
      const across = Math.round(Math.min(1700, 1150 * shape))
      const sheet_ = sheet(drawChart(site, area, across, { letter: (rem * across * (wide < 460 ? 0.8 : 1)) / wide,  soundings: units, waters: info.regions.filter((r) => near ? !r.offshore : r.offshore || r.radius > 60) }))
      this.holder.replaceChildren(sheet_)
      this.face = sheet_.firstElementChild as HTMLElement
      this.drawn = key
    }
    const face = this.face!
    face.querySelectorAll('.pin').forEach((p) => p.remove())
    const aside = (area.east - area.west) * 0.08
    const close = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z) < aside * 0.5
    const pin = (kind: string, x: number, z: number, text = '') => {
      if (x < area.west || x > area.east || z < area.north || z > area.south) return
      const node = el('span', { className: `pin ${kind}${close({ x, z }, source.me().position) ? ' by-me' : ''}` }, el('i'), ...(text ? [el('b', {}, text)] : []))
      put(node, area, x, z)
      face.append(node)
      return node
    }
    const search = game.notebook.habitat.area()
    if (search) {
      const patch = pin('patch', search.x, search.z)
      if (patch) {
        patch.replaceChildren()
        patch.style.width = 200 * search.radius / (area.east - area.west) + '%'
      }
    }
    for (const region of info.regions) if (source.visited(region)) pin('visited', region.x, region.z)
    // Names go over the land, where they hide nothing.
    for (const e of info.entries) {
      const room = ((e.x - area.west) / (area.east - area.west)) * wide
      const left = e.x - aside * 1.9 > area.west && room > (e.name.length * 0.52 + 2) * rem && site.terrain.heightAt(e.x - aside, e.z) > site.terrain.heightAt(e.x + aside, e.z)
      pin(left ? 'way left' : 'way above', e.x, e.z, e.name)
    }
    const boats = source.boats()
    for (const b of boats) pin('boat', b.x, b.z)
    const own = (game.world.crafts ?? []).slice(0, CRAFTS.length).filter((c) => c.rider !== game.me)
    for (const c of own) pin('craft above', c.x, c.z, own.some((o) => o !== c && close(o, c)) ? '' : CALLED[c.kind].on)
    const found = source.found().filter(f => !source.game().settings.calmAnimals || !frightening(f.name))
    const { position, yaw } = source.me()
    const groups: { x: number; z: number; names: string[] }[] = []
    for (const f of found) {
      const group = groups.find((g) => close(g, f))
      if (group) group.names.push(f.name)
      else groups.push({ x: f.x, z: f.z, names: [f.name] })
    }
    for (const { x, z, names } of groups) pin('animal', x, z, names.length > 1 ? `${names[0]} and ${names.length - 1} more` : names[0])
    const me = pin('me', position.x, position.z)
    me?.style.setProperty('--turn', `${-yaw}rad`)
    const seen = info.regions.filter((r) => source.visited(r)).length
    const scale = niceScale(area.east - area.west)
    const closest = info.entries.reduce((best, e) => Math.min(best, Math.hypot(e.x - position.x, e.z - position.z)), Infinity)
    const rows: [string, string][] = [
      ['Waters visited', `${seen} of ${info.regions.length}`],
      ['Animals marked', String(found.length)],
      ['Nearest way out', distanceIn(closest, units)],
      ['Water below you', lengthIn(Math.max(0, site.sea.level - site.terrain.heightAt(position.x, position.z)), units)],
    ]
    const { tide } = game.environment
    if (tide) {
      const { now, next } = tideNow(tide, game.world.day, units)
      rows.push(['Tide', now], ['Next', next])
    }
    const bar = el('div', { className: 'map-scale' }, el('span', { className: 'scale' }), el('span', {}, distanceIn(scale, units)))
    bar.style.setProperty('--share', String(scale / (area.east - area.west)))
    this.title.replaceChildren(
      el('h2', {}, info.name),
      el('p', { className: 'region' }, info.region),
      el('p', { className: 'small' }, `Soundings in ${units === 'metric' ? 'metres' : 'feet'}. Not for navigation.`),
      el('dl', {}, ...rows.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])),
      el('ul', { className: 'map-key' }, ...([['me', 'You'], ['way', 'Way in'], ['visited', 'Visited'], ['animal', 'Animal met'], ...(boats.length ? [['boat', 'Boat']] : []), ...(own.length ? [['craft', 'Kayak, board, dinghy']] : [])] as [string, string][]).map(([kind, text]) => el('li', { className: `pin ${kind}` }, el('i'), text))),
    )
    const boat = game.world.boats?.[0]
    const button = (text: string, onclick: () => void) => {
      const item = el('button', { type: 'button', onclick }, text)
      item.dataset.item = ''
      this.title.append(item)
    }
    if (search) this.title.append(el('p', { className: 'small' }, 'Search area · ' + search.name))
    if (boat && !boat.pilot && !game.swimmer.passage) {
      button((boat.pickup ? 'Stop boat' : 'Call boat') + (device.now === 'keys' ? ' · ' + nameOf(game.settings.keys.call) : ''), () => {
        requestBoat(game)
        game.play()
      })
    }
    if (seen) {
      const reason = held(game)
      this.title.append(el('p', { className: 'small' }, reason || 'Travel to visited waters'))
      if (!reason) for (const region of info.regions) {
        if (!source.visited(region)) continue
        const stop = landing(game, region)
        if (stop) button(region.name, () => {
          if (held(game)) return
          if (boat) boat.pickup = undefined
          game.drop(stop.x, stop.z)
          game.play()
        })
      }
    }
    face.append(bar)
    face.querySelectorAll('.map-scale').forEach((b) => b !== bar && b.remove())
  }
}

function niceScale(width: number): number {
  const aim = width / 6
  const power = 10 ** Math.floor(Math.log10(aim))
  return ([5, 2, 1].find((n) => n * power <= aim) ?? 1) * power
}
