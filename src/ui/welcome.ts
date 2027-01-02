import { clean, LONGEST } from '../game/name'
import type { Sex } from '../people/manner'
import { PLACES, pictureOf, type Place } from '../site/places'
import { el } from './dom'
import { tour, type Journey } from './journey'
import { foot, type Screen } from './screens'

export interface Arrival {
  name: string
  character: Sex
  place: Place
}

/** What a newcomer is asked, once: what to call them, who swims, and where to begin. */
export class Welcome implements Screen {
  readonly root = el('section', { className: 'welcome' })
  readonly reach = 0.42
  private readonly body = el('div', { className: 'welcome-body' })
  private readonly count = el('p', { className: 'welcome-count' })
  private readonly sight = el('p', { className: 'loading-sight' })
  private journey: Journey<Place> | undefined
  private step = 0
  private picked: Place | undefined

  /** `first` is what to offer: who swam and where, for someone who has been here before. */
  constructor(private readonly picture: (src: string, drifts: boolean) => void, private readonly first: { character: Sex; place?: Place | undefined }, private readonly done: (arrival: Arrival) => void, private readonly random = Math.random) {
    this.name = ''
    this.character = first.character
    this.sight.setAttribute('aria-hidden', 'true')
    this.count.setAttribute('role', 'status')
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Welcome to Bluebound')
    this.root.append(el('div', { className: 'welcome-column' }, this.count, this.body), this.sight, foot([['↑ ↓', 'Choose'], ['Enter', 'Continue']], { label: 'Back', go: () => this.escape() }))
    this.ask(0)
  }

  private name: string
  private character: Sex

  open(): void {
    this.focus()
  }

  close(): void {
    this.journey?.stop()
  }

  escape(): void {
    if (this.step) this.ask(this.step - 1)
  }

  private ask(step: number): void {
    this.step = step
    this.count.textContent = `${step + 1} of 3`
    this.root.querySelector<HTMLElement>('.foot .plain')!.hidden = !step
    this.body.replaceChildren(...[() => this.greet(), () => this.who(), () => this.where()][step]!())
    if (step === 2) {
      this.journey?.stop()
      this.journey = undefined
    } else if (!this.journey) {
      this.journey = tour(this.picture, this.sight)
      void this.journey.start()
    }
    this.focus()
  }

  private focus(): void {
    this.body.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true })
  }

  private greet(): Node[] {
    const field = el('input', { type: 'text', id: 'welcome-name', maxLength: LONGEST, value: this.name, autocomplete: 'off', placeholder: 'Your name' })
    field.dataset.first = ''
    const go = el('button', { type: 'submit', className: 'primary' }, 'Continue')
    go.dataset.item = ''
    const form = el('form', {}, el('label', { htmlFor: 'welcome-name' }, 'What should we call you?'), field, el('p', { className: 'small' }, 'You can leave this empty. It is kept only on this device.'), go)
    form.onsubmit = (e) => {
      e.preventDefault()
      this.name = clean(field.value)
      this.ask(1)
    }
    return [el('h1', {}, 'Bluebound'), el('p', {}, 'Walk in from the beach at real places around the world. Swim, dive, surf, paddle and sail, and meet what lives there.'), form]
  }

  private who(): Node[] {
    const card = (id: Sex, name: string) => this.card(name, '', id === this.character, () => {
      this.character = id
      this.ask(2)
    })
    return [
      el('h2', {}, this.name ? `Nice to meet you, ${this.name}` : 'Nice to meet you'),
      el('p', {}, 'Who will you swim as?'),
      el('div', { className: 'cards' }, card('man', 'Man'), card('woman', 'Woman')),
      el('p', { className: 'small' }, 'Both swim equally well. Change build, skin, hair and swimwear at any time under Swimmer.'),
    ]
  }

  private where(): Node[] {
    const { place } = this.first
    const list = PLACES.map((p) => {
      const button = this.card(p.name, `${p.region}. ${p.line}`, p === (this.picked ?? place ?? PLACES[0]), () => this.leave(p))
      button.onfocus = () => this.look(p)
      return button
    })
    return [
      el('h2', {}, 'Where to first?'),
      el('p', {}, 'You can travel to the others, or to any coast in the world, from Explore.'),
      el('div', { className: 'cards welcome-places' }, ...list, this.card('Surprise me', 'Anywhere but the cold or the big waves.', false, () => {
        const easy = PLACES.filter((p) => p.difficulty !== 'hard')
        this.leave(easy[Math.floor(this.random() * easy.length)]!)
      })),
    ]
  }

  private look(place: Place): void {
    this.picked = place
    this.picture(pictureOf(place)!, true)
    this.sight.replaceChildren(el('strong', {}, place.name), place.region)
  }

  private card(name: string, text: string, first: boolean, go: () => void): HTMLButtonElement {
    const button = el('button', { type: 'button', className: 'card' }, el('strong', {}, name), ...(text ? [el('span', {}, text)] : []))
    button.dataset.item = ''
    if (first) button.dataset.first = ''
    button.onclick = go
    return button
  }

  private leave(place: Place): void {
    this.close()
    this.done({ name: this.name, character: this.character, place })
  }
}
