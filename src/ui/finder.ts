import { spell } from './spell'
import { device } from '../input/device'
import { menuCap } from '../input/keys'
import type { Game } from '../game/game'
import { WorldMap } from './worldMap'
import { worldNames } from '../site/coast/maker'
import type { Names } from '../site/coast/names'
import { asPlace, learn, sceneOf, type Scene } from '../site/coast/scenes'
import type { Point } from '../site/coast/world'
import { PLACES, type Place } from '../site/places'
import { CLOSEST, offers, search, typedPoint } from '../site/search'
import { el } from './dom'
import { offline, supported } from './offline'

function button(name: string, click: () => void) {
  const b = el('button', { type: 'button' }, name)
  b.dataset.item = ''
  b.onclick = click
  return b
}

export class Finder {
  readonly root = el('div', { className: 'finder' })
  private world = new WorldMap(p => this.choose(p), at => this.point(at))
  readonly map = this.world.root
  private query = el('input', { type: 'search', maxLength: 80 })
  private letters = el('div', { className: 'spell', hidden: true })
  private message = el('p', { role: 'status' })
  private list = el('div', { className: 'places' })
  private offers = el('div', { className: 'places offers', hidden: true })
  private names?: Names
  private only = false
  private favourites = button('Favourites', () => {
    this.only = !this.only
    this.filter()
  })
  private toggle = button('World map', () => this.showMap(!!this.map.hidden))
  private statuses = new Map<string, HTMLElement>()
  private selected = ''
  /** What the search asks to do. */
  private doing: readonly string[] = []

  constructor(private player: () => Game, private choose: (p: Place, doing?: string) => void, private chart: HTMLElement) {
    this.query.dataset.item = ''
    this.query.setAttribute('aria-label', 'Search places by name, region, country, animal, activity, difficulty or coordinates')
    this.query.oninput = () => this.filter()
    this.query.onkeydown = e => {
      if (e.key === 'Enter' && device.now === 'pad') {
        e.preventDefault()
        spell(this.letters, this.query, 'Results', () => this.filter(), () => {
          const first = this.list.querySelector<HTMLButtonElement>('.place')
          ;(first ?? this.query).focus()
        })
        return
      }
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const buttons = this.root.querySelectorAll<HTMLButtonElement>('.place')
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        const target = (e.key === 'ArrowUp' ? last : first) ?? this.favourites
        target.focus()
        if (e.key === 'Enter') first?.click()
      }
    }
    this.root.append(this.query, this.letters, el('div', { className: 'finder-tools' }, this.toggle, this.favourites), this.message, this.list, this.offers)
  }

  /** Looks up what was clicked on the map of the world. */
  private point(at: Point) {
    this.query.value = at.latitude.toFixed(3) + ', ' + at.longitude.toFixed(3)
    this.only = false
    this.filter(at)
  }

  clear() {
    if (!this.letters.hidden) {
      this.letters.hidden = true
      this.query.focus()
      return true
    }
    if (!this.query.value && !this.only) return false
    this.query.value = ''
    this.only = false
    this.filter()
    this.query.focus()
    return true
  }

  private showMap(show: boolean) {
    this.chart.hidden = show
    this.map.hidden = !show
    this.toggle.textContent = show ? 'Entry chart' : 'World map'
    this.toggle.setAttribute('aria-pressed', String(show))
    if (show) this.world.focus()
  }

  open() {
    this.statuses.clear()
    this.letters.hidden = true
    this.query.placeholder = device.now === 'pad' ? 'Search places · ' + menuCap('Enter') + ' to type' : 'Place, animal, activity, level or lat, lon'
    this.query.value = ''
    this.only = false
    this.showMap(false)
    this.filter()
  }

  mark(id: string) {
    this.selected = id
    this.world.mark(id)
    for (const b of this.root.querySelectorAll('.place')) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-site') === id))
    }
  }

  private filter(spot?: Point, keep = false) {
    const { profile, settings } = this.player()
    const fav = (p: Place) => !!profile.favourites?.includes(p.id)
    const query = this.query.value
    const { results: surveyed, label, doing = [] } = search(PLACES.filter(p => !this.only || fav(p)), query, settings.calmAnimals)
    const wanted = query.trim().toLowerCase()
    const made = Object.values(profile.scenes ?? {}).map(s => asPlace(sceneOf(s.id) ?? s)).reverse()
      .filter(p => (!this.only || fav(p)) && (!wanted || (p.name + ' ' + p.region).toLowerCase().includes(wanted) || doing.length && doing.every(d => offers(p, d)))).slice(0, wanted || this.only ? 20 : 5)
    const exact = !!wanted && !doing.length && made.some(p => p.name.toLowerCase() === wanted)
    const guess = label === CLOSEST
    const results = exact && !guess ? [...made, ...surveyed] : made.length && (guess || this.only && !surveyed.length) ? made : [...surveyed, ...made]
    this.favourites.setAttribute('aria-pressed', String(this.only))
    this.message.textContent = exact || guess && made.length ? '' : results.length ? label : label || 'Star a place to keep it here.'
    this.doing = doing
    this.offer(query, guess)
    this.list.replaceChildren()
    this.world.set(results, spot)
    if (!keep && (query || this.only) && results[0] && !results[0].approximate) this.choose(results[0], doing[0])
    this.chart.parentElement?.classList.toggle('empty-results', !results.length)
    for (const p of results) {
      const { id, name } = p
      const select = () => {
        this.showMap(false)
        this.choose(p, doing[0])
        place.focus()
      }
      const place = button('', select)
      place.className = 'place'
      place.dataset.site = id
      place.append(el('strong', {}, name), el('span', {}, [p.region, p.approximate ? 'Approximate' : p.difficulty].filter(Boolean).join(' · ')))
      const star = button('', () => {
        profile.favourites = fav(p) ? profile.favourites!.filter(k => k !== id) : [...profile.favourites ?? [], id]
        const scene = p.approximate && sceneOf(id)
        if (scene) (profile.scenes ??= {})[id] = scene
        this.player().save()
        refresh()
        if (this.only) {
          this.filter()
          this.favourites.focus()
        }
      })
      const refresh = () => {
        star.textContent = fav(p) ? '★' : '☆'
        star.setAttribute('aria-pressed', String(fav(p)))
        star.setAttribute('aria-label', 'Favourite ' + name)
      }
      refresh()
      const row = el('div', { className: 'destination' }, place, star)
      if (supported) {
        const state = this.statuses.get(id) ?? el('div', { className: 'download', role: 'status' })
        if (!this.statuses.has(id)) {
          this.statuses.set(id, state)
          void this.manage(id, state)
        }
        star.before(state)
      }
      this.list.append(row)
    }
    this.mark(this.selected)
  }

  /** Coasts of the world that answer to what was typed, to be made on request. */
  private offer(query: string, guess: boolean) {
    this.offers.replaceChildren()
    this.offers.hidden = true
    if (this.only || query.trim().length < 2) return
    if (!this.names) {
      void worldNames().then(names => {
        this.names = names
        if (this.query.value === query) this.offer(query, guess)
      }, () => {})
      return
    }
    const at = typedPoint(query)
    const known = this.player().profile.scenes ?? {}
    const found = (at ? [this.names.at(at)] : this.names.find(query)).filter(s => !known[s.id])
    if (!found.length) return
    this.offers.hidden = false
    // A coast of just this name comes before places that only mention it or are spelt a little like it.
    if (guess || !this.doing.length && found[0]!.name.toLowerCase() === query.trim().toLowerCase()) {
      this.list.before(this.offers)
      this.message.textContent = ''
    } else this.list.after(this.offers)
    this.offers.append(el('h3', {}, 'Make an approximate scene'), ...found.map(s => this.offerOf(s)),
      el('p', { className: 'small' }, 'Built on your device from open maps of land and sea floor in Amazon’s public data store. Only the numbers of map tiles are sent, nothing about you.'))
  }

  private offerOf(scene: Scene) {
    const row = button('', () => {
      learn(scene)
      this.showMap(false)
      this.choose(asPlace(scene))
      row.focus()
    })
    row.className = 'place'
    row.dataset.site = scene.id
    row.append(el('strong', {}, scene.name), el('span', {}, scene.region + ' · Approximate'))
    return row
  }

  /** A scene was built, so that it can be starred and saved from now on. */
  built(id: string) {
    const scene = sceneOf(id)
    const { profile } = this.player()
    const old = profile.scenes?.[id]
    if (!scene || old && String(old.does) === String(scene.does)) return
    ;(profile.scenes ??= {})[id] = scene
    this.player().save()
    this.statuses.delete(id)
    const focus = this.offers.contains(document.activeElement)
    this.filter(undefined, true)
    if (focus) this.list.querySelector<HTMLElement>(`[data-site="${id}"]`)?.focus()
  }

  private async manage(id: string, state: HTMLElement, action: 'status' | 'download' | 'remove' = 'status') {
    state.textContent = action === 'download' ? '…' : action === 'remove' ? '…' : '…'
    const result = await offline(id, action)
    const label = !result ? 'Unavailable · Retry' : result.saved ? 'On device · Remove' : 'Download'
    const size = result ? (result.size / 1e6).toFixed(1) + ' MB' : ''
    const control = button(!result ? '↻' : result.saved ? '✓' : '↓', () => {
      void this.manage(id, state, result?.saved ? 'remove' : 'download')
    })
    control.title = label + (size && ' · ' + size) + (result?.saved ? '' : ' to play here offline')
    control.setAttribute('aria-label', control.title)
    state.replaceChildren(control)
    if (action !== 'status' && document.activeElement === document.body) control.focus()
  }
}
