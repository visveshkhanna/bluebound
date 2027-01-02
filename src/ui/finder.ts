import { device } from '../input/device'
import { menuCap } from '../input/keys'
import type { Game } from '../game/game'
import { WorldMap } from './worldMap'
import { PLACES, type Place } from '../site/places'
import { search } from '../site/search'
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
  private world = new WorldMap(p => this.choose(p))
  readonly map = this.world.root
  private query = el('input', { type: 'search', maxLength: 80 })
  private letters = el('div', { className: 'spell', hidden: true })
  private message = el('p', { role: 'status' })
  private list = el('div', { className: 'places' })
  private only = false
  private favourites = button('Favourites', () => {
    this.only = !this.only
    this.filter()
  })
  private toggle = button('World map', () => this.showMap(!!this.map.hidden))
  private statuses = new Map<string, HTMLElement>()
  private selected = ''

  constructor(private player: () => Game, private choose: (p: Place) => void, private chart: HTMLElement) {
    this.query.dataset.item = ''
    this.query.setAttribute('aria-label', 'Search places by name, region, country, animal, activity, difficulty or coordinates')
    this.query.oninput = () => this.filter()
    this.query.onkeydown = e => {
      if (e.key === 'Enter' && device.now === 'pad') {
        e.preventDefault()
        this.spell()
        return
      }
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const buttons = this.list.querySelectorAll<HTMLButtonElement>('.place')
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        const target = (e.key === 'ArrowUp' ? last : first) ?? this.favourites
        target.focus()
        if (e.key === 'Enter') first?.click()
      }
    }
    this.root.append(this.query, this.letters, el('div', { className: 'finder-tools' }, this.toggle, this.favourites), this.message, this.list)
  }

  private spell() {
    const grid = this.letters
    if (!grid.childElementCount) {
      for (const cap of [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,- ', 'Delete', 'Results']) {
        grid.append(button(cap === ' ' ? 'Space' : cap, () => {
          if (cap === 'Results') {
            grid.hidden = true
            const first = this.list.querySelector<HTMLButtonElement>('.place')
            return (first ?? this.query).focus()
          }
          const q = this.query
          q.value = cap === 'Delete' ? q.value.slice(0, -1) : (q.value + cap).slice(0, q.maxLength)
          this.filter()
        }))
      }
      grid.addEventListener('focusout', e => {
        if (!grid.contains(e.relatedTarget as Node | null)) grid.hidden = true
      })
    }
    grid.hidden = false
    grid.querySelector('button')!.focus()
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
    for (const b of this.list.querySelectorAll('.place')) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-site') === id))
    }
  }

  private filter() {
    const { profile, settings } = this.player()
    const fav = (p: Place) => !!profile.favourites?.includes(p.id)
    const { results, label } = search(PLACES.filter(p => !this.only || fav(p)), this.query.value, settings.calmAnimals)
    this.favourites.setAttribute('aria-pressed', String(this.only))
    this.message.textContent = results.length ? label : 'Star a place to keep it here.'
    this.list.replaceChildren()
    this.world.set(results)
    if ((this.query.value || this.only) && results[0]) this.choose(results[0])
    this.chart.parentElement?.classList.toggle('empty-results', !results.length)
    for (const p of results) {
      const { id, name } = p
      const select = () => {
        this.showMap(false)
        this.choose(p)
        place.focus()
      }
      const place = button('', select)
      place.className = 'place'
      place.dataset.site = id
      place.append(el('strong', {}, name), el('span', {}, [p.region, p.difficulty].filter(Boolean).join(' · ')))
      const star = button('', () => {
        profile.favourites = fav(p) ? profile.favourites!.filter(k => k !== id) : [...profile.favourites ?? [], id]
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
        row.append(state)
      }
      this.list.append(row)
    }
    this.mark(this.selected)
  }

  private async manage(id: string, state: HTMLElement, action: 'status' | 'download' | 'remove' = 'status') {
    state.textContent = action === 'download' ? 'Downloading…' : action === 'remove' ? 'Removing…' : 'Checking…'
    const result = await offline(id, action)
    const label = !result ? 'Unavailable · Retry' : result.saved ? 'On device · Remove' : 'Download'
    const control = button(label + (result ? ' · ' + (result.size / 1e6).toFixed(1) + ' MB' : ''), () => {
      void this.manage(id, state, result?.saved ? 'remove' : 'download')
    })
    state.replaceChildren(control)
    if (action !== 'status' && document.activeElement === document.body) control.focus()
  }
}
