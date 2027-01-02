import { frightening } from '../life/calm'
import { speak } from './speech'
import type { Creature } from '../sim/types'
import { el } from './dom'
import type { Settings } from './settings'
import { ALL, advice, DEADLY, defence, factsOf, known, labelOf, LABELS, LEARNED, moodOf, recognitionRange, seemsTo, type Fact } from './study'
import { entryOf, type Page } from './traits'
import { nameOf } from '../input/keys'
import { lengthIn, speedIn } from './units'

export interface Subject {
  species: string
  length: number
  /** Metres a second, and metres from the swimmer. */
  speed: number
  away: number
  direction?: string
  lens?: number
  /** An animal with a mind of its own. */
  creature?: Readonly<Creature> | undefined
  page: Page
}

/** Where it lies on the screen, in pixels: its middle and half of its box. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

const SVG = 'http://www.w3.org/2000/svg'
const LINES = Object.keys(LABELS) as Fact[]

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
  private readonly location = el('p', { className: 'study-advice' })
  private readonly advice = el('p', { className: 'study-advice' })
  private readonly names = new Map<Fact, HTMLElement>()
  private readonly values = new Map<Fact, HTMLElement>()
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
    for (const line of LINES) {
      const name = el('dt', {}, LABELS[line]), value = el('dd')
      this.names.set(line, name)
      this.values.set(line, value)
      list.append(name, value)
    }
    this.learned.style.setProperty('--parts', '12')
    this.progress.append(el('span', {}, 'Keep watching to learn more'), this.learned)
    this.page.setAttribute('aria-live', 'off')
    this.page.append(this.picture, el('div', { className: 'study-head' }, this.name, this.latin, this.mood, this.advice, this.location), el('div', { className: 'study-bars' }, this.bars.health.root, this.bars.stamina.root), list, this.facts, this.progress)
    this.root.append(this.frame, this.page)
  }

  hide(): void {
    this.root.hidden = true
    this.species = ''
    this.told = -1
  }

  /** `seconds` is how long this kind has been watched, on all visits together. */
  show(subject: Subject, seconds: number): void {
    const { species, page, creature, away, speed, length } = subject
    const { units } = this.settings
    if (species !== this.species) {
      this.species = species
      this.told = -1
      const entry = entryOf(species)
      this.name.textContent = entry?.name ?? species
      this.latin.textContent = entry?.latin ?? ''
      this.picture.getContext('2d')!.clearRect(0, 0, 480, 300)
      this.picture.classList.remove('taken')
      this.facts.textContent = page.facts[0] ?? entry?.note ?? ''
      speak(this.settings, this.name.textContent + '. ' + this.facts.textContent)
    }
    this.root.hidden = false
    const say = (node: HTMLElement, text: string) => node.textContent !== text && (node.textContent = text)
    say(this.mood, creature ? moodOf(creature, this.me) : seemsTo(speed, length, away, page.space))
    const defend = creature?.target === this.me ? defence(creature.mood, nameOf(this.settings.keys.defend)) : ''
    this.mood.classList.toggle('bad', !!defend)
    say(this.advice, defend || (known('tolerance', seconds) ? advice(away, page.space) : ''))
    this.advice.classList.toggle('bad', !!defend || away < page.space * 0.7)
    const range = recognitionRange(length)
    say(this.location, subject.direction ? subject.direction + ' · ' + nameOf(this.settings.keys.inspect) + ' to stop'
      : creature && subject.lens !== undefined ? lengthIn(subject.lens, units) + ' away · Recognise within ' + lengthIn(range, units) : '')
    const texts: Record<Fact, string | undefined> = { ...factsOf(page, length, units), speed: speedIn(speed, units) }
    for (const line of LINES) {
      const value = this.values.get(line)!
      say(this.names.get(line)!, labelOf(page, line))
      const open = known(line, seconds), text = this.settings.calmAnimals && frightening(texts[line] ?? '') ? undefined : texts[line]
      this.names.get(line)!.hidden = value.hidden = text === undefined
      if (text === undefined) continue
      value.classList.toggle('unknown', !open)
      say(value, open ? text : 'Not seen yet')
    }
    this.values.get('danger')!.classList.toggle('bad', page.danger >= DEADLY && known('danger', seconds))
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
