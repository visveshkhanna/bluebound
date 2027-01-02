import type { Vitals } from '../sim/types'
import type { DiveData } from '../sim/scuba'
import { el } from './dom'
import { lengthIn, warmthIn, type Units } from './units'

const SVG = 'http://www.w3.org/2000/svg'
const WIDE = 400
/** Seconds of the dive that the trace shows. */
const SPAN = 75
const STEP = 0.5

/** Something that comes up when it matters and fades once it no longer does. */
export class Fading {
  private until = 0

  constructor(readonly node: HTMLElement | SVGElement) {
    node.classList.add('fading')
  }

  /** Keeps it in sight for a while. */
  show(now: number, seconds: number): void {
    this.until = Math.max(this.until, now + seconds)
  }

  hide(): void {
    this.until = 0
  }

  update(now: number): boolean {
    const on = now < this.until
    if (this.node.classList.contains('on') !== on) this.node.classList.toggle('on', on)
    return on
  }
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

interface Meter {
  group: SVGGElement
  clip: SVGRectElement
  shown: Fading
  value: number
}

/** Breath, strength and health as nested curves under the swimmer. They empty from both ends towards the middle. */
export class Meters {
  readonly root = el('div', { className: 'meters' })
  private readonly svg = document.createElementNS(SVG, 'svg')
  private readonly charge = el('span', { className: 'battery' })
  private readonly breath: Meter
  private readonly strength: Meter
  private readonly health: Meter
  private readonly left = document.createElementNS(SVG, 'text')

  constructor() {
    const { svg } = this
    svg.setAttribute('viewBox', `0 0 ${WIDE} 74`)
    svg.setAttribute('aria-hidden', 'true')
    this.breath = this.meter('breath', 'Breath', 8)
    this.strength = this.meter('strength', 'Strength', 25)
    this.health = this.meter('health', 'Health', 40)
    this.left.setAttribute('class', 'breath-left')
    this.left.setAttribute('x', '335')
    this.left.setAttribute('y', '15')
    this.breath.group.append(this.left)
    this.root.append(svg, this.charge)
  }

  battery(charge?: number) {
    const label = charge === undefined ? '' : 'Scooter ' + Math.ceil(charge * 100) + '%'
    if (this.charge.textContent !== label) this.charge.textContent = label
  }

  private meter(kind: string, name: string, y: number): Meter {
    const make = (tag: string, attributes: Record<string, string>) => {
      const node = document.createElementNS(SVG, tag)
      for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v)
      return node
    }
    const inset = 62 + y * 1.1
    const d = `M${inset},${y} Q${WIDE / 2},${y + 46 - y * 0.35} ${WIDE - inset},${y}`
    const group = make('g', { class: `meter ${kind}` }) as SVGGElement
    const clip = make('rect', { x: '0', y: '0', width: String(WIDE), height: '74' }) as SVGRectElement
    const clipPath = make('clipPath', { id: `meter-${kind}` })
    clipPath.append(clip)
    const label = make('text', { x: String(inset - 9), y: String(y + 4), 'text-anchor': 'end' })
    label.textContent = name
    group.append(clipPath, make('path', { d, class: 'track' }), make('path', { d, class: 'fill', 'clip-path': `url(#meter-${kind})` }), label)
    this.svg.append(group)
    return { group, clip, shown: new Fading(group), value: -1 }
  }

  private set(meter: Meter, value: number): void {
    const v = Math.round(Math.min(1, Math.max(0, value)) * 200) / 200
    if (v === meter.value) return
    meter.value = v
    const half = 142 * v
    meter.clip.setAttribute('x', String(WIDE / 2 - half))
    meter.clip.setAttribute('width', String(half * 2))
    meter.group.classList.toggle('low', v < 0.25)
  }

  update(vitals: Readonly<Vitals> | undefined, under: boolean, unlimited: boolean, now: number): void {
    const { breath, strength, health, left } = this
    if (vitals) {
      const air = vitals.air / vitals.airFull
      this.set(breath, air)
      this.set(strength, vitals.stamina)
      this.set(health, vitals.health)
      // From a cylinder there is always another breath.
      const holding = under && !vitals.tank && !vitals.sharing
      if (!unlimited && (holding || air < 0.97)) breath.shown.show(now, 1.5)
      if (vitals.stamina < 0.85) strength.shown.show(now, 2)
      if (vitals.health < 0.98) health.shown.show(now, 3)
      const text = !unlimited && holding ? clock(vitals.air) : ''
      if (left.textContent !== text) left.textContent = text
    }
    for (const m of [breath, strength, health]) m.shown.update(now)
  }
}

/** How deep, how far down it still goes, and the line of the dive so far. */
export class DepthGauge {
  readonly root = el('div', { className: 'gauge' })
  private readonly fading = new Fading(this.root)
  private readonly depth = el('output', { className: 'gauge-depth' })
  private readonly warmth = el('p', { className: 'gauge-warmth' })
  private readonly computer = el('dl', { className: 'gauge-computer', hidden: true })
  private readonly canvas = el('canvas')
  private readonly pen = this.canvas.getContext('2d')!
  /** Depth of the swimmer and of the bottom, in turn, oldest first. */
  private readonly trace: number[] = []
  private since = 0
  private computerText = ''

  constructor() {
    this.canvas.setAttribute('aria-hidden', 'true')
    this.root.append(el('div', { className: 'gauge-top' }, this.depth, this.warmth), this.canvas, this.computer)
  }

  reset(): void {
    this.trace.length = 0
    this.fading.hide()
  }

  /** `depth` of the swimmer and of the bottom, in metres. */
  update(depth: number, bottom: number, warmth: number, units: Units, under: boolean, dt: number, now: number): void {
    if (under) this.fading.show(now, 5)
    if (!this.fading.update(now)) {
      if (this.trace.length && !under) this.trace.length = 0
      return
    }
    const text = lengthIn(Math.max(0, depth), units)
    if (this.depth.value !== text) this.depth.value = text
    const water = warmthIn(warmth, units)
    if (this.warmth.textContent !== water) this.warmth.textContent = water
    this.since += dt
    if (!this.trace.length || this.since >= STEP) {
      this.since = 0
      this.trace.push(Math.max(0, depth), Math.max(0, bottom))
      if (this.trace.length > (SPAN / STEP) * 2) this.trace.splice(0, 2)
      this.draw(units)
    }
  }

  read(dive: DiveData | undefined, units: Units): void {
    this.computer.hidden = !dive
    if (!dive) return
    const rows: [string, string, boolean?][] = [
      ['Dive', clock(dive.bottomTime)],
      ['Cylinder', `${Math.round(dive.tank * 100)}%`, dive.tank < 0.25],
      ['No-stop', Number.isFinite(dive.noStop) ? clock(Math.max(0, dive.noStop)) : '—', dive.noStop < 180],
      ['Rising', dive.tooFast ? 'Too fast' : `${lengthIn(Math.max(0, dive.ascentRate), units, 0)}/min`, dive.tooFast],
    ]
    if (dive.safetyStop > 0) rows.push(['Safety stop', clock(Math.ceil(dive.safetyStop)), true])
    if (dive.narcosis) rows.push(['Narcosis', Math.round(dive.narcosis * 100) + '%', true])
    const text = rows.join()
    if (text === this.computerText) return
    this.computerText = text
    this.computer.replaceChildren(...rows.flatMap(([a, b, bad]) => [el('dt', {}, a), el('dd', { className: bad ? 'bad' : '' }, b)]))
  }

  private draw(units: Units): void {
    const { canvas, pen, trace } = this
    const sharp = Math.min(2, window.devicePixelRatio)
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    if (canvas.width !== Math.round(w * sharp)) {
      canvas.width = Math.round(w * sharp)
      canvas.height = Math.round(h * sharp)
    }
    pen.setTransform(sharp, 0, 0, sharp, 0, 0)
    pen.clearRect(0, 0, w, h)
    const style = getComputedStyle(this.root)
    const line = style.getPropertyValue('--breath'), foam = style.getPropertyValue('--foam')
    let most = 6
    for (let i = 0; i < trace.length; i += 2) most = Math.max(most, trace[i]! * 1.25, Math.min(trace[i + 1]! * 1.08, trace[i]! * 2 + 6))
    const unit = units === 'metric' ? 1 : 0.3048
    const gap = ([1, 2, 5, 10, 20, 50].find((g) => most / (g * unit) < 5) ?? 100) * unit
    const y = (d: number) => 6 + (d / most) * (h - 10)
    pen.font = `${Math.round(h * 0.09)}px ${style.fontFamily}`
    pen.textAlign = 'right'
    pen.textBaseline = 'middle'
    for (let d = 0; d < most; d += gap) {
      pen.globalAlpha = d ? 0.35 : 0.9
      pen.fillStyle = foam
      pen.fillRect(0, y(d), w - (d ? 26 : 0), 1)
      pen.globalAlpha = 0.85
      if (d) pen.fillText(String(Math.round(d / unit)), w - 2, y(d))
    }
    const wide = (w - 30) / (SPAN / STEP)
    const count = trace.length / 2
    const x = (i: number) => w - 30 - (count - 1 - i) * wide
    pen.globalAlpha = 1
    const path = (from: number) => {
      pen.beginPath()
      for (let i = 0; i < count; i++) pen.lineTo(x(i), Math.min(h + 4, y(trace[i * 2 + from]!)))
    }
    path(1)
    pen.strokeStyle = style.getPropertyValue('--land')
    pen.lineWidth = 1.5
    pen.setLineDash([2, 3])
    pen.stroke()
    pen.setLineDash([])
    path(0)
    pen.strokeStyle = line
    pen.lineWidth = 2.5
    pen.lineJoin = 'round'
    pen.stroke()
    pen.fillStyle = foam
    pen.beginPath()
    pen.arc(x(count - 1), y(trace[trace.length - 2]!), 4, 0, 7)
    pen.fill()
  }
}

/** Typical warmth of the sea at the surface and well down, and the depths between which it changes. */
const SEAS: Readonly<Record<string, { top: number; deep: number; from: number; to: number }>> = {
  'hanauma-bay': { top: 25.5, deep: 24, from: 15, to: 45 },
  'waimea-bay': { top: 25, deep: 23.5, from: 20, to: 60 },
  'la-jolla': { top: 20, deep: 12, from: 5, to: 24 },
  'trunk-bay': { top: 28, deep: 26.5, from: 20, to: 50 },
}

/** Degrees Celsius at a depth in metres. */
export function warmthAt(site: string, depth: number): number {
  const sea = SEAS[site] ?? SEAS['hanauma-bay']!
  const t = Math.min(1, Math.max(0, (depth - sea.from) / (sea.to - sea.from)))
  return sea.top + (sea.deep - sea.top) * t * t * (3 - 2 * t)
}
