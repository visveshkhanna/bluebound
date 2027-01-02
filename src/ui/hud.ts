import { cueOf, instruction, speak } from './speech'
import { lengthIn } from './units'
import { describe, tucked } from '../input/keys'
import { Guide } from './guide'
import type { Settings } from './settings'
import type { Swimmer } from '../sim/types'
import { REACH } from '../sim/step'
import { el } from './dom'
import { craftHints } from '../game/craftHints'
import { surfHints } from '../game/surfHints'
import type { RaceReading } from '../game/races'
import { Compass, type Point } from './compass'
import { Floor } from './notice'
import { RaceDisplay } from './race'
import { DepthGauge, Fading, Meters } from './vitals'

type Hint = [key: string, does: string]

const PAUSE: Hint = ['Esc', 'pause']
/** Always there, and so kept apart from what has just become useful. */
export const KEEP: readonly Hint[] = [['Z', 'activity'], ['P', 'photo'], ['X', 'study'], ['N', 'notebook'], ['M', 'goals'], ['B', 'gear'], ['O', 'recorder']]

/** What is worth knowing right now. `depth` is the water under the swimmer, in metres. */
export function hintsFor(s: Readonly<Swimmer>, depth: number, demand = 3, racing = false): Hint[] {
  if (s.vitals?.resting || s.vitals?.out) return []
  if (s.passage?.phase === 'helm') {
    const helm: Hint[] = [['W S', 'throttle'], ['A D', 'steer'], ['G / Space', 'jump']]
    if (s.activity !== 'scuba') helm.push(['C + G', 'dive'])
    return [...helm, ['V', 'view']]
  }
  if (s.passage) return []
  if (s.tube) return [['W A S D', 'paddle'], ['C', 'slip out'], ['V', 'view'], ...KEEP, PAUSE]
  if (s.ride) return surfHints(s.ride)
  if (s.crew) return craftHints(s.crew, racing)
  if (s.ladder) return [['V', 'view']]
  if (s.gear?.scooter && (s.charge ?? 1) > 0 && s.prone > 0.5) {
    return [['Shift + W', 'scooter'], ['C', 'dive'], ['Space', 'rise'], ['V', 'view'], ...KEEP, PAUSE]
  }
  if (s.haul) return [['V', 'view']]
  if (s.atEdge && (s.mode === 'surface' || s.mode === 'wade')) return [['Space', 'climb out'], s.mode === 'wade' ? ['W', 'wade deeper'] : ['C', 'dive'], ['V', 'view'], ...KEEP, PAUSE]
  if (s.atRope && s.mode === 'surface') return [['C', 'duck under the rope'], ['V', 'view'], ...KEEP, PAUSE]
  const ears: Hint[] = demand >= 3 ? [['Y', 'hold to equalise']] : []
  const diving: Hint[] = ['snorkel', 'freedive', 'scuba'].includes(s.activity) ? [['U', 'OK / hold to signal']] : []
  const frog = s.activity === 'scuba' ? 'frog kick' : 'breaststroke'
  const flutter = s.activity !== 'scuba' && s.mode === 'surface' ? 'freestyle' : 'flutter kick'
  const stroke = s.stroke === 'freestyle' ? frog : flutter
  const own: Hint[] = s.own ? [['W', 'pull'], ['Shift', 'kick']] : []
  switch (s.mode) {
    case 'walk':
      return [['W A S D', 'walk'], ['Mouse', 'look'], ['Shift', 'run'], ['V', 'view'], ...KEEP, PAUSE]
    case 'wade':
      return [['W', 'wade deeper to swim'], ['V', 'view'], ...KEEP, PAUSE]
    case 'surface':
      return [
        ...own, ['C', 'dive'], ...diving,
        depth < REACH * s.height ? ['Space', 'stand up'] : ['Shift', s.own ? 'kick' : 'faster'],
        ['Q', stroke],
        ['V', 'view'],
        ...KEEP,
        PAUSE,
      ]
    case 'underwater':
      return [
        ...(own.length ? own : ([['W', 'swim where you look']] satisfies Hint[])),
        ['Space', 'rise'],
        ['C', 'deeper'], ...ears, ...diving,
        ['T', 'torch'],
        ['Q', stroke],
        ...KEEP,
        PAUSE,
      ]
  }
}

/** What can be done with something within reach, if anything. */
export function promptFor(s: Readonly<Swimmer>): Hint | undefined {
  if (s.passage) return
  if (s.ladder) return ['G', 'Climb aboard']
  return
}

export interface Toast {
  title: string
  text: string
  picture?: Blob | undefined
}

const SVG = 'http://www.w3.org/2000/svg'
/** Seconds that hints stay after something changes. */
const HINTS = 9

/** Everything shown over the swim. Each part comes up when it matters and fades when it does not. */
export class Hud {
  readonly root = el('div', { className: 'hud', hidden: true })
  readonly compass = new Compass()
  readonly gauge = new DepthGauge()
  private readonly meters = new Meters()
  private readonly racing = new RaceDisplay()
  boatCall = ''
  use?: Hint | string
  /** What can be done now, as the keys are named to begin with. */
  hinted: readonly Hint[] = []
  offered: Hint | undefined
  private readonly hints = el('p', { className: 'hints' })
  private readonly hinting = new Fading(this.hints)
  private readonly notice = el('p', { className: 'notice' })
  private readonly action = el('p', { className: 'prompt', hidden: true })
  private readonly toasts = el('div', { className: 'toasts' })
  private readonly captions = el('div', { className: 'captions' })
  private readonly kit = el('div', { className: 'kit' })
  private readonly kitting = new Fading(this.kit)
  private readonly goal = el('div', { className: 'goal' })
  private readonly goaling = new Fading(this.goal)
  private readonly rate = el('output', { className: 'fps', hidden: true })
  private readonly ring = document.createElementNS(SVG, 'svg')
  private readonly arcs: SVGPathElement[] = []
  private readonly waiting: Toast[] = []
  private readonly showing = new Map<HTMLElement, Toast>()
  private readonly floor = new Floor()
  private shown = ''
  private prompted = ''
  private mode = ''
  private last = 0
  private timer = 0
  private goalText = ''
  private extra: Hint | undefined

  readonly guide: Guide

  constructor(private readonly settings: Settings, boat: boolean) {
    this.guide = new Guide(settings, boat)
    this.notice.setAttribute('role', 'status')
    this.notice.ontransitionend = () => {
      if (!this.notice.classList.contains('on')) this.notice.textContent = ''
    }
    this.toasts.setAttribute('role', 'status')
    this.captions.setAttribute('role', 'log')
    this.ring.setAttribute('class', 'danger')
    this.ring.setAttribute('viewBox', '-100 -100 200 200')
    this.ring.setAttribute('aria-hidden', 'true')
    for (let i = 0; i < 3; i++) {
      const arc = document.createElementNS(SVG, 'path')
      arc.setAttribute('d', 'M-17,-86 Q0,-94 17,-86')
      this.ring.append(arc)
      this.arcs.push(arc)
    }
    this.root.append(
      this.compass.root, this.goal, this.racing.root, this.toasts, this.gauge.root, this.ring, this.rate,
      el('div', { className: 'hud-foot' }, this.captions, this.notice, this.action, this.guide.root, this.hints,
        el('div', { className: 'hud-readings' }, this.kit, this.meters.root)),
    )
  }

  /** `depth` is the water under the swimmer. */
  update(s: Readonly<Swimmer>, depth: number, time: number, captured = true): void {
    if (this.root.hidden) return
    const now = performance.now() / 1000
    // The boat and the board have hints of their own, which matter more.
    if (s.passage || s.ladder || s.ride || s.crew) this.guide.root.hidden = true
    else this.guide.update(s.mode, depth, time)

    this.meters.battery(s.gear?.scooter ? s.charge ?? 1 : undefined)
    this.meters.update(s.vitals, s.mode === 'underwater' && !s.passage, s.abilities.breath === Infinity, now)

    this.offered = s.vitals?.resting || typeof this.use === 'string' ? undefined : this.use ?? promptFor(s) ?? this.extra
    const ladder = s.ladderAt
    let bearing = ''
    if (ladder && !s.ladder && !s.crew && !s.ride && !s.passage) {
      const dx = ladder.x - s.position.x, dz = ladder.z - s.position.z
      const degrees = Math.round(Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360
      bearing = 'Ladder · ' + lengthIn(Math.hypot(dx, dz), this.settings.units) + ' · ' + degrees + '°'
    }
    const prompt = s.vitals?.resting ? undefined : this.use ?? this.offered ?? (bearing || (!captured ? (['Click', 'to look around'] as Hint) : undefined))
    const button = Array.isArray(prompt) ? describe(this.settings.keys, prompt[0]) : ''
    const message = typeof prompt === 'string' ? prompt : prompt?.[1] ?? ''
    const text = button + message
    if (text !== this.prompted) {
      const meter = /[▮·]{10}/
      const changed = cueOf(text.replace(meter, '')) !== cueOf(this.prompted.replace(meter, ''))
      this.prompted = text
      if (changed && prompt && (this.offered || this.use) && this.settings.hints && this.guide.root.hidden) {
        speak(this.settings, button ? instruction(button, message.replace(meter, '')) : message)
      }
      this.action.hidden = !prompt
      if (button) this.action.replaceChildren(el('kbd', {}, button), message)
      else this.action.textContent = message
    }

    const hints = hintsFor(s, depth, this.settings.demand, !!this.raceTarget)
    if (this.boatCall) hints.unshift(['R', this.boatCall])
    this.hinted = hints
    const shown = hints.filter((h) => !KEEP.includes(h) && !tucked(h[0]))
    if (shown.length < hints.length) shown.splice(-1, 0, ['2', 'more'])
    const named = shown.map(([k, does]): Hint => [describe(this.settings.keys, k), does])
    const key = named.join()
    if (key !== this.shown) {
      this.shown = key
      this.hints.replaceChildren(...named.map(([k, does]) => el('span', {}, el('kbd', {}, k), ` ${does}`)))
    }
    // Small changes, such as of stroke, were asked for and need no reminder of everything else.
    const mode = `${!!this.raceTarget}${s.mode}${!!s.vitals?.resting}${s.activity}${s.passage?.phase ?? ''}${s.crew?.phase ?? ''}${s.crew?.byHand ?? ''}${!!s.ladder}${!!s.nearBoat}${!!s.atEdge}${!!s.haul}${!!s.own}${!!s.gear?.scooter}${this.boatCall}`
    if (mode !== this.mode) {
      this.hinting.show(now, HINTS)
      if (!this.use && this.settings.hints && this.guide.root.hidden) speak(this.settings, named.slice(0, 3).map(([k, action]) => instruction(k, action)).join('. '))
    }
    this.mode = mode
    if (!hints.length || !this.settings.hints || !this.guide.root.hidden) this.hinting.hide()
    this.hinting.update(now)
    this.kitting.update(now)
    this.goaling.update(now)
    this.last = now
    if (this.root.classList.contains('urgent') || this.root.classList.contains('alarmed') || this.root.querySelector('.study:not([hidden]), .dive-warning:not([hidden])')) {
      this.deferCards()
      return
    }
    if (this.waiting.length && this.toasts.childElementCount < (window.innerHeight < 500 ? 1 : 2)) this.raise(this.waiting.shift()!)
  }

  clear(): void {
    clearTimeout(this.timer)
    this.floor.clear()
    this.notice.classList.remove('on')
    this.notice.textContent = ''
    this.root.classList.remove('urgent')
    this.showing.clear()
    this.toasts.replaceChildren()
    this.captions.replaceChildren()
    this.waiting.length = 0
    this.mode = this.shown = ''
    this.extra = undefined
    this.gauge.reset()
  }

  /** A `pressing` warning is not replaced by anything less until it has been read. */
  say(text: string, seconds = 1.8, pressing = false): void {
    if (!this.floor.take(performance.now() / 1000, seconds, pressing)) return
    speak(this.settings, text, pressing)
    this.root.classList.toggle('urgent', pressing)
    if (pressing) this.deferCards()
    this.notice.textContent = text
    this.notice.classList.add('on')
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      this.notice.classList.remove('on')
      this.root.classList.remove('urgent')
    }, seconds * 1000)
  }

  /** Offers something to do with the surroundings, until called with nothing. The key is named as it is by default. */
  prompt(key?: string, does?: string): void {
    this.extra = key && does ? [key, does] : undefined
  }

  /** News that can wait its turn: an animal met, a goal reached. */
  toast(toast: Toast): void {
    this.waiting.push(toast)
  }

  private deferCards() {
    if (!this.showing.size) return
    this.waiting.unshift(...this.showing.values())
    this.showing.clear()
    this.toasts.replaceChildren()
  }

  private raise(card: Toast): void {
    const { title, text, picture } = card
    const src = picture && URL.createObjectURL(picture)
    const node = el('div', { className: 'toast' }, ...(src ? [el('img', { src, alt: '' })] : []), el('div', {}, el('strong', {}, title), el('span', {}, text)))
    this.showing.set(node, card)
    this.toasts.append(node)
    setTimeout(() => node.classList.add('gone'), 5000)
    setTimeout(() => {
      this.showing.delete(node)
      node.remove()
      if (src) URL.revokeObjectURL(src)
    }, 5600)
  }

  caption(text: string): void {
    if (!this.settings.captions || this.root.hidden) return
    const same = [...this.captions.children].find((c) => c.textContent === text)
    same?.remove()
    const node = el('p', {}, text)
    this.captions.append(node)
    while (this.captions.childElementCount > 3) this.captions.firstElementChild!.remove()
    setTimeout(() => node.remove(), 3500)
  }

  /** What the swimmer does and wears, shown for a moment when it changes. */
  outfit(activity: string, gear: string): void {
    this.kit.replaceChildren(el('strong', {}, activity), ...(gear ? [el('span', {}, gear)] : []))
    this.kitting.show(performance.now() / 1000, 6)
  }

  /** How a race stands, until called with nothing. */
  raceTarget = ''
  race(reading?: RaceReading): void {
    this.raceTarget = reading?.next ?? ''
    this.racing.show(reading)
  }

  search(name: string, hint: string, inside: boolean, radius: number) {
    this.goaling.show(this.last, 1)
    const label = inside ? 'Likely here' : 'Search radius · ' + lengthIn(radius, this.settings.units, 0)
    const text = name + label + hint
    if (text === this.goalText) return
    this.goalText = text
    this.goal.replaceChildren(el('strong', {}, name), el('span', {}, label), el('span', { className: 'small' }, hint))
  }

  /** A goal shows for a while when it changes, and for as long as it goes on if it is `steady`. */
  follow(goal: { name: string; progress: number } | undefined, steady = false): void {
    if (goal && steady) this.goaling.show(this.last, 1)
    const text = goal ? `${goal.name}${Math.round(goal.progress * 100)}` : ''
    if (text === this.goalText) return
    this.goalText = text
    if (!goal) return this.goaling.hide()
    const bar = el('span', { className: 'scale' })
    bar.style.setProperty('--at', `${goal.progress * 100}%`)
    bar.style.setProperty('--parts', '8')
    this.goal.replaceChildren(el('span', {}, goal.name), bar)
    this.goaling.show(this.last, 9)
  }

  /** Where something comes from that should be kept in mind: radians clockwise from straight ahead, how pressing it is, 0 to 1, and whether it is out of sight. */
  warn(from: readonly { angle: number; press: number; unseen?: boolean }[]): void {
    this.root.classList.toggle('alarmed', from.length > 0)
    this.arcs.forEach((arc, i) => {
      const threat = from[i]
      arc.classList.toggle('unseen', !!threat?.unseen)
      arc.style.opacity = threat?.unseen ? '1' : threat ? String(0.25 + 0.75 * threat.press) : '0'
      if (!threat) return
      arc.style.transform = `rotate(${threat.angle}rad)`
      arc.style.strokeWidth = String((1.5 + 1.5 * threat.press) * (threat.unseen ? 2.4 : 1))
    })
  }

  point(yaw: number, points: readonly Point[], dt: number): void {
    this.compass.update(yaw, points, this.settings.units, dt)
  }

  setRate(fps: number): void {
    this.rate.hidden = !this.settings.showFps
    const text = `${Math.round(fps)} fps`
    if (!this.rate.hidden && this.rate.value !== text) this.rate.value = text
  }
}
