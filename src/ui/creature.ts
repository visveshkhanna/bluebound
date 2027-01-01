import type { Creature } from '../sim/types'
import { el } from './dom'
import type { Settings } from './settings'
import { ALL, advice, known, LEARNED, moodOf, seemsTo, type Line } from './study'
import { entryOf, type Traits } from './traits'
import { lengthIn, speedIn, weightIn } from './units'

export interface Subject {
  species: string
  length: number
  /** Metres a second, and metres from the swimmer. */
  speed: number
  away: number
  /** An animal with a mind of its own. */
  creature?: Readonly<Creature> | undefined
  traits: Traits
}

/** Where it lies on the screen, in pixels: its middle and half of its box. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

const DANGERS = ['Harmless', 'Can hurt if handled', 'Give it room', 'Dangerous'] as const
const SVG = 'http://www.w3.org/2000/svg'
const LINES: readonly (readonly [Line, string])[] = [
  ['size', 'Length'], ['weight', 'Weight'], ['speed', 'Speed now'], ['topSpeed', 'Top speed'],
  ['temperament', 'Temperament'], ['diet', 'Eats'], ['danger', 'Danger'], ['tolerance', 'Lets you come'], ['status', 'In the wild'],
]

/** A bracket round an animal, and beside it a page that fills in the longer it is watched. */
export class CreaturePanel {
  readonly root = el('div', { className: 'study', hidden: true })
  /** The picture on the page. Whoever draws the game paints it. */
  readonly picture = el('canvas', { width: 480, height: 300 })
  private readonly frame = document.createElementNS(SVG, 'svg')
  private readonly corners = document.createElementNS(SVG, 'path')
  private readonly lead = document.createElementNS(SVG, 'path')
  private readonly page = el('section', { className: 'plate study-page' })
  private readonly name = el('h2')
  private readonly latin = el('p', { className: 'latin' })
  private readonly mood = el('p', { className: 'study-mood' })
  private readonly advice = el('p', { className: 'study-advice' })
  private readonly values = new Map<Line, HTMLElement>()
  private readonly bars: Record<'health' | 'stamina', { root: HTMLElement; bar: HTMLElement }>
  private readonly facts = el('div', { className: 'study-facts' })
  private readonly progress = el('div', { className: 'study-progress' })
  private readonly learned = el('span', { className: 'scale' })
  private species = ''
  private told = -1
  private pageLeft = 0
  private pageTop = 0

  constructor(private readonly settings: Settings, private readonly me: string) {
    this.frame.append(this.lead, this.corners)
    this.frame.setAttribute('aria-hidden', 'true')
    const bar = (name: string) => {
      const scale = el('span', { className: 'scale' })
      scale.style.setProperty('--parts', '10')
      return { root: el('div', { className: 'study-bar' }, el('span', {}, name), scale), bar: scale }
    }
    this.bars = { health: bar('Health'), stamina: bar('Strength') }
    const list = el('dl')
    for (const [line, label] of LINES) {
      const value = el('dd')
      this.values.set(line, value)
      list.append(el('dt', {}, label), value)
    }
    this.learned.style.setProperty('--parts', '12')
    this.progress.append(el('span', {}, 'Keep watching to learn more'), this.learned)
    this.page.setAttribute('aria-live', 'off')
    this.page.append(this.picture, el('div', { className: 'study-head' }, this.name, this.latin, this.mood, this.advice), el('div', { className: 'study-bars' }, this.bars.health.root, this.bars.stamina.root), list, this.facts, this.progress)
    this.root.append(this.frame, this.page)
  }

  hide(): void {
    this.root.hidden = true
    this.species = ''
    this.told = -1
  }

  /** `seconds` is how long this kind has been watched, on all visits together. */
  show(subject: Subject, seconds: number): void {
    const { species, traits, creature, away, speed, length } = subject
    const { units } = this.settings
    if (species !== this.species) {
      this.species = species
      this.told = -1
      const entry = entryOf(species)
      this.name.textContent = entry?.name ?? species
      this.latin.textContent = entry?.latin ?? ''
      this.picture.getContext('2d')!.clearRect(0, 0, 480, 300)
      this.picture.classList.remove('taken')
      this.facts.replaceChildren(...[entry?.note, ...traits.facts].filter((f) => f !== undefined).map((f) => el('p', {}, f)))
    }
    this.root.hidden = false
    const say = (node: HTMLElement, text: string) => node.textContent !== text && (node.textContent = text)
    say(this.mood, creature ? moodOf(creature, this.me) : seemsTo(speed, length, away, traits.tolerance))
    this.mood.classList.toggle('bad', !!creature && creature.target === this.me && ['warn', 'stalk', 'charge', 'bite'].includes(creature.mood))
    say(this.advice, known('tolerance', seconds) ? advice(away, traits.tolerance) : '')
    const texts: Record<Exclude<Line, 'health' | 'stamina' | 'facts'>, string> = {
      size: lengthIn(length, units, length < 1 && units === 'metric' ? 2 : 1),
      weight: `about ${weightIn(traits.weight(length), units)}`,
      speed: speedIn(speed, units),
      topSpeed: speedIn(traits.topSpeed, units),
      temperament: traits.temperament,
      diet: traits.diet,
      danger: DANGERS[traits.danger],
      tolerance: `to ${lengthIn(traits.tolerance, units, 1)}`,
      status: traits.status,
    }
    for (const [line] of LINES) {
      const value = this.values.get(line)!
      const open = known(line, seconds)
      value.classList.toggle('unknown', !open)
      say(value, open ? texts[line as keyof typeof texts] : 'Not seen yet')
    }
    this.values.get('danger')!.classList.toggle('bad', traits.danger === 3 && known('danger', seconds))
    for (const key of ['health', 'stamina'] as const) {
      const { root, bar } = this.bars[key]
      root.hidden = !creature || !known(key, seconds)
      if (creature) bar.style.setProperty('--at', `${Math.round(creature[key] * 100)}%`)
    }
    this.facts.hidden = seconds < LEARNED.facts
    this.progress.hidden = seconds >= ALL
    const share = Math.round(Math.min(1, seconds / ALL) * 60)
    if (share !== this.told) {
      this.told = share
      this.learned.style.setProperty('--at', `${(share / 60) * 100}%`)
      const box = this.page.getBoundingClientRect()
      this.pageLeft = box.left
      this.pageTop = box.top
    }
  }

  /** Draws the bracket, or only the page while the animal is out of sight. */
  hold(box: Box | undefined): void {
    this.frame.style.opacity = box ? '1' : '0'
    if (!box) return
    const { x, y, w, h } = box
    const arm = Math.min(18, w * 0.5, h * 0.5)
    const corner = (sx: number, sy: number) => `M${x + sx * w},${y + sy * (h - arm)}V${y + sy * h}H${x + sx * (w - arm)}`
    this.corners.setAttribute('d', corner(-1, -1) + corner(1, -1) + corner(-1, 1) + corner(1, 1))
    const end = this.pageLeft, level = this.pageTop + 40
    this.lead.setAttribute('d', x + w + 24 < end ? `M${x + w},${y}L${Math.max(x + w, end - 60)},${level}H${end}` : '')
  }
}
