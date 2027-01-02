import { surveys } from '../site/index'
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

  constructor(private choose: (p: Place) => void) {}

  set(places: readonly Place[]) {
    this.places = places
    this.scale = 1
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
    const center = surveys[selected.id]!
    const lat = Math.sign(center.latitude) * Math.min(Math.abs(center.latitude), 90 - 90 / scale)
    const lon = scale === 1 ? 0 : center.longitude
    const left = 50 - (180 + lon) / 3.6 * scale
    const top = 50 - (90 - lat) / 1.8 * scale
    this.pins.style.backgroundSize = `${scale * 100}% ${scale * 100}%`
    this.pins.style.backgroundPosition = scale === 1 ? '0 0' : `${left / (1 - scale)}% ${top / (1 - scale)}%`
    const labels: { x: number; y: number }[] = []
    for (const place of places) {
      const { id, name } = place
      const { latitude, longitude } = surveys[id]!
      const x = 50 + ((longitude - lon + 540) % 360 - 180) * scale / 3.6
      const y = 50 - (latitude - lat) * scale / 1.8
      if (x < 0 || x > 100 || y < 0 || y > 100) continue
      const pin = button(name, () => {
        this.choose(place)
        this.zoom(this.scale === 1 ? 4 : 2)
      })
      pin.dataset.site = id
      pin.setAttribute('aria-pressed', String(id === selected.id))
      const show = () => { this.caption.textContent = name + ' · ' + latitude + ', ' + longitude }
      pin.onfocus = pin.onmouseenter = show
      if (id === selected.id) show()
      const target = Math.max(6, Math.min(94, y))
      let label = target
      for (let i = 1; i < 18 && labels.some(p => Math.abs(p.x - x) < 33 && Math.abs(p.y - label) < 11); i++) {
        const next = target + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 12
        if (next > 4 && next < 96) label = next
      }
      labels.push({ x, y: label })
      const line = el('i')
      line.style.cssText = `left:${x}%;top:${Math.min(label, y)}%;height:${Math.abs(label - y)}%`
      const dot = el('b')
      dot.style.cssText = `left:${x}%;top:${y}%`
      pin.style.cssText = `top:${label}%;${x > 58 ? 'right:' + (100 - x) : 'left:' + x}%`
      this.pins.append(line, dot, pin)
    }
  }
}
