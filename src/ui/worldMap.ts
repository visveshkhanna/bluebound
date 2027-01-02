import { coordinates, pointFor } from '../site/coast/scenes'
import type { Point } from '../site/coast/world'
import type { Place } from '../site/places'
import { el } from './dom'

function button(label: string, click: () => void) {
  const b = el('button', { type: 'button' }, label)
  b.dataset.item = ''
  b.onclick = click
  return b
}

export class WorldMap {
  private readonly pins = el('div', { className: 'pins' })
  private readonly caption = el('p', { role: 'status' })
  private readonly closer = button('Zoom in', () => this.zoom(2))
  private readonly wider = button('Zoom out', () => this.zoom(0.5))
  readonly root = el('div', { className: 'world', hidden: true }, this.pins, this.caption,
    el('div', { className: 'finder-tools' }, this.wider, this.closer))
  private scale = 1
  private places: readonly Place[] = []
  private selected = ''

  /** A point that was clicked, and the middle of what the map shows. */
  private spot: Point | undefined
  private middle: Point = { latitude: 0, longitude: 0 }

  constructor(private choose: (p: Place) => void, private ask?: (at: Point) => void) {
    if (ask) this.pins.onclick = (e) => {
      if ((e.target as HTMLElement).closest('button')) return
      const box = this.pins.getBoundingClientRect()
      const { scale, middle } = this
      const x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height
      const longitude = ((((middle.longitude + (x - 0.5) * 360 / scale + 180) % 360) + 360) % 360) - 180
      this.spot = { latitude: Math.max(-85, Math.min(85, middle.latitude - (y - 0.5) * 180 / scale)), longitude }
      this.ask!(this.spot)
    }
  }

  /** With `spot`, the map stays where it is and marks that point. */
  set(places: readonly Place[], spot?: Point) {
    this.places = places
    this.spot = spot
    if (!spot) this.scale = 1
    this.draw()
  }

  mark(id: string) {
    const changed = this.selected !== id
    this.selected = id
    if (changed && this.scale > 1) this.draw()
    for (const b of this.pins.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.site === id))
  }

  focus() {
    const pin = this.pins.querySelector<HTMLButtonElement>('button[aria-pressed=true]') ?? this.pins.querySelector('button')
    pin?.focus()
  }

  private zoom(factor: number) {
    this.scale = Math.max(1, Math.min(32, this.scale * factor))
    this.draw()
    this.focus()
  }

  private draw() {
    const { scale, places } = this
    const selected = places.find(p => p.id === this.selected) ?? places[0]
    this.pins.replaceChildren()
    this.closer.disabled = !selected || scale >= 32
    this.wider.disabled = !selected || scale === 1
    this.caption.textContent = ''
    if (!selected) return
    const center = this.spot ?? pointFor(selected.id)
    const lat = Math.sign(center.latitude) * Math.min(Math.abs(center.latitude), 90 - 90 / scale)
    const lon = scale === 1 ? 0 : center.longitude
    this.middle = { latitude: lat, longitude: lon }
    const left = 50 - (180 + lon) / 3.6 * scale
    const top = 50 - (90 - lat) / 1.8 * scale
    this.pins.style.backgroundSize = `${scale * 100}% ${scale * 100}%`
    this.pins.style.backgroundPosition = scale === 1 ? '0 0' : `${left / (1 - scale)}% ${top / (1 - scale)}%`
    const labels: { x: number; y: number }[] = []
    for (const place of [...places].sort((a, b) => pointFor(b.id).latitude - pointFor(a.id).latitude)) {
      const { id, name } = place
      const { latitude, longitude } = pointFor(id)
      const x = 50 + ((longitude - lon + 540) % 360 - 180) * scale / 3.6
      const y = 50 - (latitude - lat) * scale / 1.8
      if (x < 0 || x > 100 || y < 0 || y > 100) continue
      const pin = button(name, () => {
        this.choose(place)
        this.zoom(this.scale === 1 ? 4 : 2)
      })
      pin.dataset.site = id
      pin.setAttribute('aria-pressed', String(id === selected.id))
      const show = () => { if (!this.spot) this.caption.textContent = name + ' · ' + latitude + ', ' + longitude }
      pin.onfocus = pin.onmouseenter = show
      if (id === selected.id) show()
      const rows = [11, 30, 49, 68, 87].sort((a, b) => Math.abs(a - y) - Math.abs(b - y))
      const label = rows.find(row => !labels.some(p => Math.abs(p.x - x) < 40 && p.y === row)) ?? y
      labels.push({ x, y: label })
      const line = el('i')
      line.style.cssText = `left:${x}%;top:${Math.min(label, y)}%;height:${Math.abs(label - y)}%`
      const dot = el('b')
      dot.style.cssText = `left:${x}%;top:${y}%`
      pin.style.cssText = `top:${label}%;${x > 58 ? 'right:' + (100 - x) : 'left:' + x}%`
      this.pins.append(line, dot, pin)
    }
    if (this.spot) {
      const { latitude, longitude } = this.spot
      const mark = el('b', { className: 'asked' })
      mark.style.cssText = `left:${50 + ((longitude - lon + 540) % 360 - 180) * scale / 3.6}%;top:${50 - (latitude - lat) * scale / 1.8}%`
      this.pins.append(mark)
      this.caption.textContent = coordinates(this.spot) + '. Zoom in and choose again to be more exact.'
    } else if (this.ask) this.caption.textContent += ' · Choose any coast for an approximate scene'
  }
}
