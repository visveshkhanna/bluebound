import { MAKERS } from './credits'
import { WORDS } from '../site/waters'
import { frightening } from '../life/calm'
import type { Sex } from '../people/manner'
import type { Place } from '../site/places'
import type { Activity } from '../sim/types'
import { el } from './dom'
import { tour, type Journey } from './journey'
import { foot, type Screen } from './screens'
import { tipsFor } from './tips'

export interface Choices {
  /** Which of the days of the place: the usual one, then the others. */
  sea: number
  entry: string
  activity: Activity
  character: Sex
  /** Time of day on arrival. */
  hour: number
  /** Seconds on the clock for each second in the water. The light and the tide hold if it is 0 or not given. */
  pace?: number
}

export interface MenuItem {
  name: string | (() => string)
  /** Shown beside it while it is chosen. */
  note?(): string
  go(): void
  /** Whether it can be chosen now. */
  ready?(): boolean
  /** Whether it is left out now. */
  hidden?(): boolean
}

/** A list of things to do. A lead on its line marks the one that is chosen, as when sounding for depth. */
export class Menu implements Screen {
  readonly root = el('section', { className: 'menu-screen' })
  private readonly buttons: { item: MenuItem; button: HTMLButtonElement; name: HTMLElement; note: HTMLElement }[]
  private readonly list = el('nav', { className: 'menu' })

  constructor(
    readonly reach: number,
    label: string,
    heading: HTMLElement,
    items: readonly MenuItem[],
    footing: HTMLElement,
    private readonly leave?: () => void,
  ) {
    this.buttons = items.map((item) => {
      const note = el('small')
      const name = el('span')
      const button = el('button', { type: 'button', className: 'menu-item' }, name, note)
      button.dataset.item = ''
      button.onclick = item.go
      button.onfocus = () => this.sound(button)
      return { item, button, name, note }
    })
    this.buttons[0]!.button.dataset.first = ''
    this.list.append(el('i', { className: 'lead' }), ...this.buttons.map((b) => b.button))
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', label)
    this.root.append(el('div', { className: 'menu-column' }, heading, this.list), footing)
  }

  open(): void {
    this.refresh()
  }

  refresh(): void {
    for (const { item, button, name, note } of this.buttons) {
      name.textContent = typeof item.name === 'string' ? item.name : item.name()
      button.hidden = !!item.hidden?.()
      note.textContent = item.note?.() ?? ''
      button.disabled = item.ready?.() === false
    }
  }

  escape(): false | void {
    if (!this.leave) return false
    this.leave()
  }

  private sound(button: HTMLElement): void {
    this.list.style.setProperty('--lead', `${button.offsetTop + button.offsetHeight / 2}px`)
  }
}

interface Loads {
  ready(value: number, message: string): void
}

/** The wait for a place: pictures of one place after another, how far along it is, and something true about the sea. */
export class Loading implements Screen, Loads {
  readonly root = el('section', { className: 'loading' })
  readonly reach = 0.34
  private readonly status = el('p', { className: 'loading-status' })
  private readonly bar = el('div', { className: 'scale loading-bar' })
  private readonly tip = el('p', { className: 'loading-tip' })
  private readonly sight = el('p', { className: 'loading-sight' })
  private readonly journey: Journey<Place>
  private go?: () => void

  constructor(place: Place, picture: (src: string, drifts: boolean) => void, calm = false) {
    this.sight.setAttribute('aria-hidden', 'true')
    this.journey = tour(picture, this.sight)
    void this.journey.start()

    this.bar.setAttribute('role', 'progressbar')
    this.bar.setAttribute('aria-label', `Loading ${place.name}`)
    this.bar.style.setProperty('--parts', '8')
    this.status.setAttribute('role', 'status')
    const tips = tipsFor(place.id).filter(t => !calm || !frightening(t))
    this.tip.textContent = tips[Math.floor(Math.random() * tips.length)]!
    this.root.append(
      el('div', { className: 'loading-column' }, el('h2', {}, place.name), el('p', { className: 'region' }, place.region), ...(place.approximate ? [el('p', { className: 'rough' }, 'Approximate scene')] : []), this.tip, el('div', { className: 'loading-foot' }, this.status, this.bar)),
      this.sight,
    )
    this.ready(4, place.approximate ? 'Reading the map of the world' : place.body === 'pool' ? 'Reading the plan of the pool' : `Reading the survey of the ${WORDS[place.body ?? 'sea'].floor}`)
  }

  /** `value` in percent. */
  ready(value: number, message: string): void {
    this.bar.style.setProperty('--at', `${value}%`)
    this.bar.setAttribute('aria-valuenow', String(value))
    this.status.textContent = message
  }

  /** Everything is there. Browsers hide the pointer only after a key or a click. */
  arrived(go: () => void, label = 'Walk in'): void {
    this.go = go
    this.close()
    this.bar.hidden = true
    const button = el('button', { type: 'button', className: 'primary', autofocus: true }, label)
    button.dataset.item = ''
    button.onclick = () => this.begin()
    this.status.replaceChildren('Press any key')
    this.status.after(button)
    button.focus()
    this.root.onclick = () => this.begin()
  }

  key(e: KeyboardEvent): boolean | void {
    if (!this.go || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.code === 'Tab' || e.code === 'Escape') return
    this.begin()
    return true
  }

  private begin(): void {
    const { go } = this
    delete this.go
    go?.()
  }

  fail(message: string): void {
    this.journey.stop()
    this.bar.hidden = true
    const text = el('p', {}, message)
    text.setAttribute('role', 'alert')
    const retry = el('button', { type: 'button', className: 'primary' }, 'Try again')
    retry.dataset.item = ''
    retry.onclick = () => location.reload()
    this.status.replaceChildren(text, retry, el('a', { href: '/reset' }, 'Repair offline files'))
    retry.focus()
  }

  close(): void {
    this.journey.stop()
    this.sight.hidden = true
  }
}

const ACTIVITY_NOTES: Record<Activity, string> = {
  swim: 'Strokes at the surface. The quickest way to get anywhere.',
  freedive: 'One breath, long glides and quiet company below.',
  snorkel: 'Float face down with a mask and watch what lives below.',
  scuba: 'Watch air and no-stop time. Rise slowly and pause at 3–6 m. Game simulation only, never for dive planning.',
  surf: 'Paddle out past the break, turn and catch a wave.',
  kayak: 'Sit on top, paddle far and look down. Anchor it and swim.',
  paddleboard: 'Stand up, or kneel when it is rough, and glide over the reef.',
  sail: 'A small dinghy that goes wherever the wind allows.',
}

/** What to do in the water next. */
export class ActivityScreen implements Screen {
  readonly root = el('section', { className: 'menu-screen' })
  readonly reach = 0.4
  private readonly list = el('div', { className: 'cards' })

  constructor(private readonly options: () => { id: Activity; name: string; allowed: boolean; now: boolean; why?: string | undefined }[], private readonly choose: (id: Activity) => void, back: () => void) {
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Change activity')
    this.root.append(el('div', { className: 'menu-column' }, el('h2', {}, 'Change activity'), this.list), foot([['↑ ↓', 'Choose'], ['Enter', 'Take it up']], { label: 'Back', go: back }))
  }

  open(): void {
    this.list.replaceChildren(
      ...this.options().map(({ id, name, allowed, now, why }) => {
        const button = el('button', { type: 'button', className: 'card', disabled: !allowed }, el('strong', {}, name), el('span', {}, allowed ? ACTIVITY_NOTES[id] : why || 'Not where you are now. Come up, or find a place with rideable waves.'))
        button.dataset.item = ''
        if (now) button.dataset.first = ''
        button.setAttribute('aria-pressed', String(now))
        button.onclick = () => this.choose(id)
        return button
      }),
    )
    this.list.querySelector('[data-first]')?.scrollIntoView({ block: 'nearest' })
  }
}

/** What a link is called: a licence by its usual short name, anything else by its address. */
function nameOf({ hostname, pathname }: URL): string {
  const licence = /^\/(?:licenses|publicdomain)\/([a-z-]+)\/([\d.]+)/.exec(pathname)
  if (hostname.endsWith('creativecommons.org') && licence) return licence[1] === 'zero' ? 'CC0' : `CC ${licence[1]!.toUpperCase()} ${licence[2]}`
  const site = hostname.replace(/^www\./, '')
  const path = pathname.replace(/\/$/, '')
  return path.length < 32 ? site + path : site
}

/** Where others' work is used and under which terms. Addresses become links. */
export class CreditsScreen implements Screen {
  readonly root = el('section', { className: 'credits' })
  readonly reach = 0.66
  readonly scenery = true

  /** `others` are the credits of the other places. */
  constructor(place: string, here: readonly string[], everywhere: readonly string[], back: () => void, rough = false, others: readonly { name: string; credits: readonly string[] }[] = []) {
    const link = (href: string, text = nameOf(new URL(href, location.href))) => el('a', { href, target: '_blank', rel: 'noreferrer' }, text)
    const say = (line: string) => el('p', {}, ...line.split(/(https?:\/\/[^\s),]+)/).map((part, i) => (i % 2 ? link(part) : part)))
    const base = import.meta.env.BASE_URL
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Credits')
    this.root.append(
      el('header', {}, el('h2', {}, 'Credits')),
      el(
        'div',
        { className: 'credits-text', tabIndex: 0 },
        el('h3', {}, 'Bluebound'),
        ...MAKERS.map(say),
        el('h3', {}, place),
        ...(rough ? [el('p', { className: 'rough' }, 'Approximate scene')] : []),
        ...here.map(say),
        el('h3', {}, 'Throughout the game'),
        ...everywhere.map(say),
        el('p', {}, 'Drawn with Three.js, used under the ', link(`${base}licences/three.txt`, 'MIT licence'), '.'),
        el('p', {}, 'Sources and licences for ', link(`${base}life/LICENSE.txt`, 'animals'), ', ', link(`${base}people/LICENSE.txt`, 'people'), ', ', link(`${base}ice/LICENSE.txt`, 'ice'), ', ', link(`${base}world/LICENSE.txt`, 'maps of the world'), ' and ', link(`${base}sound/credits.txt`, 'recordings'), '.'),
        el('p', {}, 'Ocean waves by transitking and jasinski, from OpenGameArt, ', link(`${base}licences/CC0.txt`, 'CC0 1.0'), '.'),
        ...others.flatMap(({ name, credits }) => [el('h3', {}, name), ...credits.map(say)]),
      ),
      foot([['↑ ↓', 'Read on'], ['Tab', 'Links']], { label: 'Back', go: back }),
    )
    this.root.querySelector<HTMLElement>('.credits-text')!.dataset.first = ''
  }

  key(e: KeyboardEvent): boolean | void {
    if (e.code !== 'ArrowDown' && e.code !== 'ArrowUp') return
    this.root.querySelector('.credits-text')!.scrollBy({ top: e.code === 'ArrowDown' ? 90 : -90 })
    return true
  }
}

/** Stands in until the part of the game that fills it is there. */
export function plainScreen(name: string, text: string, back: () => void): Screen {
  const root = el('section', { className: 'menu-screen' }, el('div', { className: 'menu-column' }, el('h2', {}, name), el('p', {}, text)), foot([], { label: 'Back', go: back }))
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', name)
  return { root, reach: 0.4 }
}
