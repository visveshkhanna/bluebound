import type { Game } from '../game/game'
import { surveys } from '../site/index'
import { PLACES, type Place } from '../site/places'
import { search } from '../site/search'
import { el } from './dom'
import { offline, supported, updateReady } from './offline'

function button(name: string, click: () => void) {
  const b = el('button', { type: 'button' }, name)
  b.dataset.item = ''
  b.onclick = click
  return b
}

export class Finder {
  readonly root = el('div', { className: 'finder' })
  readonly map = el('div', { className: 'world', hidden: true })
  private query = el('input', { type: 'search', placeholder: 'Place, animal, activity, level or lat, lon', maxLength: 80 })
  private update = el('p', { role: 'status' })
  private message = el('p', { role: 'status' })
  private list = el('div', { className: 'places' })
  private pins = el('div', { className: 'pins' })
  private caption = el('p')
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
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault()
        const first = this.list.querySelector<HTMLButtonElement>('.place')
        first?.focus()
        if (e.key === 'Enter') first?.click()
      }
    }
    this.root.append(this.query, el('div', { className: 'finder-tools' }, this.toggle, this.favourites), this.message, this.update, this.list)
    this.map.append(this.pins, this.caption)
  }

  private showMap(show: boolean) {
    this.chart.hidden = show
    this.map.hidden = !show
    this.toggle.textContent = show ? 'Entry chart' : 'World map'
    this.toggle.setAttribute('aria-pressed', String(show))
    if (show) this.pins.querySelector('button')?.focus()
  }

  open() {
    if (supported) void updateReady().then(ready => {
      this.update.textContent = ready ? 'Update ready. Close all Bluebound tabs to switch versions.' : ''
    })
    this.statuses.clear()
    this.query.value = ''
    this.only = false
    this.showMap(false)
    this.filter()
  }

  mark(id: string) {
    this.selected = id
    for (const b of [...this.list.querySelectorAll('.place'), ...this.pins.querySelectorAll('button')]) {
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
    this.pins.replaceChildren()
    this.caption.textContent = 'Choose a pin to see the entry chart.'
    const used: number[][] = []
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
      const { latitude, longitude } = surveys[id]!
      const pin = button('', select)
      pin.dataset.site = id
      pin.title = name
      pin.setAttribute('aria-label', name)
      const x = (longitude + 180) / 3.6
      const origin = (90 - latitude) / 1.8
      let y = origin
      const direction = origin > 50 ? -1 : 1
      while (used.some(([a, b]) => Math.abs(x - a!) < 5 && Math.abs(y - b!) < 9)) y += direction * 10
      if (origin !== y) {
        const leader = el('i')
        leader.style.cssText = `left:${x}%;top:${Math.min(y, origin)}%;height:${Math.abs(y - origin)}%`
        this.pins.append(leader)
      }
      used.push([x, y])
      pin.style.left = x + '%'
      pin.style.top = y + '%'
      pin.onfocus = pin.onmouseenter = () => { this.caption.textContent = name + ' · ' + latitude + ', ' + longitude }
      this.pins.append(pin)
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
