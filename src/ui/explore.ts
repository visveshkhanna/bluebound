import { pictureOf, PLACES, type Place } from '../site/places'
import { skies, type Weather } from '../view/weather'
import { entryChart, survey, type Survey } from './chart'
import { clockFace } from './daylight'
import { el } from './dom'
import { act, pick, slide, type Row } from './rows'
import { TideTable } from './tidetable'
import { tideOf } from '../sim/tide'
import type { Units } from './units'
import { foot, type Screen } from './screens'
import type { Choices } from './menus'

interface ExploreActions {
  choices: Choices
  weather: Weather
  /** The world behind the screen follows what is chosen for the place it shows. */
  changed?(what: 'entry' | 'sea' | 'hour' | 'pace'): void
  picture(src?: string): void
  units(): Units
  /** Goes in at the place that is already there. */
  enter(): void
  /** Leaves for another place. */
  travel(site: string, plan: Plan): void
  back(): void
}

export type Plan = Pick<Choices, 'entry' | 'sea' | 'hour' | 'pace'> & { sky: number }

/** Seconds on the clock for each second in the water. */
const PACES = [{ value: 0, label: 'Stands still' }, { value: 1, label: 'Real time' }, { value: 60, label: '1 hour a minute' }]

/** Where to swim, where to walk in, and on what kind of day. */
export class ExploreScreen implements Screen {
  readonly root = el('section', { className: 'explore' })
  readonly reach: number
  readonly scenery = true
  private readonly chart = el('div', { className: 'explore-chart' })
  private readonly day = el('div', { className: 'lines' })
  private readonly go: Row
  private readonly places = new Map<string, HTMLButtonElement>()
  private readonly heading: HTMLElement
  private plan: Plan
  private place: Place

  /** With `others` left out, only the way in and the day of this place can be changed. */
  constructor(private readonly home: Survey, private readonly actions: ExploreActions, private readonly others = true) {
    this.reach = others ? 0.75 : 0.72
    this.place = PLACES.find((p) => p.id === home.info.id)!
    this.plan = this.current()
    this.heading = el('p', { className: 'explore-line' })
    this.go = act('', '', () => this.leave(), 'primary')
    const list = el('div', { className: 'places' })
    for (const place of PLACES) {
      const button = el('button', { type: 'button', className: 'place' }, el('strong', {}, place.name), el('span', {}, place.region))
      button.dataset.item = ''
      button.onclick = () => this.turn(place)
      this.places.set(place.id, button)
      list.append(button)
    }
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', others ? 'Explore' : 'Change entry')
    this.root.append(
      el('header', {}, el('h2', {}, others ? 'Explore' : 'Change entry'), this.heading),
      el('div', { className: 'explore-body' }, el('div', { className: 'explore-plan' }, ...(others ? [list] : []), this.day, this.go.root), this.chart),
      foot([['↑ ↓ ← →', 'Move'], ['Enter', 'Choose']], { label: 'Back', go: actions.back }),
    )
  }

  private get here(): boolean {
    return this.place.id === this.home.info.id
  }

  private current(): Plan {
    const { entry, sea, hour, pace } = this.actions.choices
    return { entry, sea, hour, pace, sky: skies.indexOf(this.actions.weather.choice) }
  }

  open(): void {
    this.place = PLACES.find((p) => p.id === this.home.info.id)!
    this.plan = this.current()
    if (this.others) for (const [id, b] of this.places) {
      if (id === this.place.id) b.dataset.first = ''
      else delete b.dataset.first
    }
    void this.show(this.home)
  }

  close(): void {
    this.actions.picture()
  }

  private async turn(place: Place): Promise<void> {
    if (place === this.place && !this.chart.querySelector('.explore-lost')) return
    this.place = place
    this.actions.picture(this.here ? undefined : pictureOf(place))
    this.mark()
    if (this.here) {
      this.plan = this.current()
      return this.show(this.home)
    }
    this.go.root.hidden = true
    this.day.replaceChildren()
    this.chart.replaceChildren()
    this.chart.classList.add('coming')
    try {
      const found = await survey(place.id)
      if (this.place !== place) return
      this.plan = { entry: found.info.entries[0]!.id, sea: 0, hour: 12, sky: 0 }
      await this.show(found)
    } catch {
      if (this.place === place) this.chart.replaceChildren(el('p', { className: 'explore-lost' }, `The chart of ${place.name} could not be loaded. Check your connection, then choose it again.`))
    } finally {
      if (this.place === place) this.chart.classList.remove('coming')
    }
  }

  private mark(): void {
    for (const [id, b] of this.places) b.setAttribute('aria-pressed', String(id === this.place.id))
    const place = this.others ? this.place.line : `${this.place.name}. You start again from the sand.`
    this.heading.textContent = place
  }

  private async show(found: Survey): Promise<void> {
    this.go.root.hidden = false
    this.chart.classList.remove('coming')
    const { plan, actions } = this
    const { info } = found
    this.mark()
    const set = <K extends keyof Plan>(key: K, value: Plan[K]) => {
      plan[key] = value
      if (this.here && this.others) {
        if (key === 'sky') actions.weather.choice = skies[plan.sky]!
        else {
          Object.assign(actions.choices, { [key]: value })
          actions.changed?.(key as 'entry' | 'sea' | 'hour' | 'pace')
        }
      }
      name()
      table.show(tide, plan)
    }
    const tide = tideOf(info.id)
    const table = new TideTable(actions.units)
    table.show(tide, plan)
    const label = this.go.root.querySelector('.line-name')!
    const name = () => {
      const entry = info.entries.find((e) => e.id === plan.entry) ?? info.entries[0]!
      label.textContent = this.here ? `Walk in from ${entry.name}` : `Travel to ${entry.name}`
    }
    name()
    const days = [info.sea, ...(info.otherSeas ?? [])]
    const rows = [
      ...(days.length > 1 ? [pick({ name: 'Sea', help: '', options: days.map((d, value) => ({ value, label: d.name ?? 'Usual day' })), read: () => plan.sea, write: (v) => set('sea', v) })] : []),
      pick({ name: 'Sky', help: '', options: skies.map((label_, value) => ({ value, label: label_ })), read: () => plan.sky, write: (v) => set('sky', v) }),
      slide({ name: 'Time', help: '', from: 5, to: 21, step: 0.25, text: clockFace, parts: 8, read: () => plan.hour, write: (v) => set('hour', v) }),
      pick({ name: 'Clock', help: '', options: PACES, read: () => plan.pace ?? 0, write: (v) => set('pace', v) }),
    ]
    this.day.replaceChildren(...rows.map((r) => r.root))
    this.chart.replaceChildren(entryChart(found, plan.entry, (id) => set('entry', id)), table.root)
    if (!this.others) this.root.querySelector<HTMLElement>('.entry[aria-pressed=true]')!.dataset.first = ''
  }

  private leave(): void {
    if (this.go.root.hidden) return
    if (!this.here) return this.actions.travel(this.place.id, this.plan)
    if (!this.others) {
      const { sky, ...visit } = this.plan
      Object.assign(this.actions.choices, visit)
      this.actions.weather.choice = skies[sky]!
    }
    this.actions.enter()
  }
}
