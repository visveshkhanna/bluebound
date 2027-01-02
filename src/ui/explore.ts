import type { Game } from '../game/game'
import { Finder } from './finder'
import { Unmade } from '../site/coast/maker'
import { asPlace, learn, placeBy } from '../site/coast/scenes'
import { pictureOf, type Place } from '../site/places'
import { WORDS } from '../site/waters'
import { forecast, skies, skyName, type Weather } from '../view/weather'
import { entryChart, survey, type Survey } from './chart'
import { currentMonth, months, season } from '../site/seasons'
import { clockFace, type Calendar } from './daylight'
import { el } from './dom'
import { act, pick, slide, type Row } from './rows'
import { TideTable } from './tidetable'
import { inMonth, today } from '../sim/day'
import { tideOf } from '../sim/tide'
import type { Units } from './units'
import { foot, type Screen } from './screens'
import type { Choices } from './menus'

interface ExploreActions {
  calendar?: Calendar
  player?: () => Game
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
  private readonly finder?: Finder
  private readonly heading: HTMLElement
  private plan: Plan
  private place: Place

  /** With `others` left out, only the way in and the day of this place can be changed. */
  constructor(private readonly home: Survey, private readonly actions: ExploreActions, private readonly others = true) {
    this.reach = others ? 0.75 : 0.72
    this.place = placeBy(home.info.id)!
    this.plan = this.current()
    this.heading = el('p', { className: 'explore-line' })
    this.go = act('', '', () => this.leave(), 'primary')
    if (others && actions.player) this.finder = new Finder(actions.player, p => void this.turn(p), this.chart)
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', others ? 'Explore' : 'Change entry')
    this.root.append(
      el('header', {}, el('h2', {}, others ? 'Explore' : 'Change entry'), this.heading),
      el('div', { className: 'explore-body' }, el('div', { className: 'explore-plan' }, ...(this.finder ? [this.finder.root] : [this.day]), this.go.root), this.chart, ...(this.finder ? [this.finder.map] : [])),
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
    this.place = placeBy(this.home.info.id)!
    this.plan = this.current()
    this.finder?.open()
    void this.show(this.home)
  }

  escape(): false | void {
    if (!this.finder?.clear()) return false
  }

  close(): void {
    this.actions.picture()
  }

  private async turn(place: Place): Promise<void> {
    if (place.id === this.place.id && !this.chart.querySelector('.explore-lost')) return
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
    if (!place.approximate) this.chart.classList.add('coming')
    const bar = el('div', { className: 'scale' }), status = el('p', { role: 'status' }, 'Reading the map of the world')
    if (place.approximate) this.chart.append(el('div', { className: 'explore-making' }, status, bar))
    try {
      const found = await survey(place.id, place.approximate && ((share, text) => {
        status.textContent = text
        bar.style.setProperty('--at', `${share * 100}%`)
      }))
      if (place.approximate) this.finder?.built(place.id)
      if (this.place.id !== place.id) return
      this.plan = { entry: found.info.entries[0]!.id, sea: 0, hour: 12, sky: 0 }
      await this.show(found)
    } catch (error) {
      if (this.place.id === place.id && error instanceof Unmade) this.refuse(error)
      else if (this.place.id === place.id) this.chart.replaceChildren(el('p', { className: 'explore-lost' }, `The chart of ${place.name} could not be loaded. Check your connection, then choose it again.`))
    } finally {
      if (this.place.id === place.id) this.chart.classList.remove('coming')
    }
  }

  /** Says why there is nothing to see, and offers the closest coast. */
  private refuse({ message, instead }: Unmade): void {
    const text = el('p', { className: 'explore-lost', role: 'alert' }, message)
    this.chart.replaceChildren(text)
    if (!instead) return
    const go = el('button', { type: 'button' }, `Make ${instead.name} instead`)
    go.dataset.item = ''
    go.onclick = () => {
      learn(instead)
      void this.turn(asPlace(instead))
    }
    this.chart.append(go)
  }

  private mark(): void {
    this.finder?.mark(this.place.id)
    const place = this.others ? this.place.line : `${this.place.name}. You start again from the ${WORDS[this.place.body ?? 'sea'].shore}.`
    this.heading.replaceChildren(...(this.place.approximate ? [el('strong', { className: 'rough' }, 'Approximate'), ' '] : []), place)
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
      show()
    }
    const tide = tideOf(info)
    const table = new TideTable(actions.units)
    const outlook = el('p', { className: 'small forecast' })
    const show = () => {
      table.show(tide, { ...plan, date: inMonth(today(), actions.calendar?.read()) })
      outlook.hidden = skies[plan.sky] !== 'Changing'
      if (!outlook.hidden) outlook.textContent = forecast(info, currentMonth(actions.calendar?.read()), plan.sea, this.here ? actions.weather.seconds : 0)
    }
    show()
    const label = this.go.root.querySelector('.line-name')!
    const name = () => {
      const entry = info.entries.find((e) => e.id === plan.entry) ?? info.entries[0]!
      label.textContent = this.here ? (entry.aboard ? 'Set off in the boat' : `Walk in from ${entry.name}`) : `Travel to ${entry.name}`
    }
    name()
    const days = [info.sea, ...(info.otherSeas ?? [])]
    const rows = [
      ...(days.length > 1 ? [pick({ name: this.place.body && this.place.body !== 'sea' ? 'Water' : 'Sea', help: '', options: days.map((d, value) => ({ value, label: d.name === 'January swell' ? 'Usual swell' : d.name ?? 'Usual day' })), read: () => plan.sea, write: (v) => set('sea', v) })] : []),
      pick({ name: 'Sky', help: '', options: skies.map((label_, value) => ({ value, label: skyName(label_, !!info.polar) })), read: () => plan.sky, write: (v) => set('sky', v) }),
      slide({ name: 'Time', help: '', from: 5, to: 21, step: 0.25, text: clockFace, parts: 8, read: () => plan.hour, write: (v) => set('hour', v) }),
      pick({ name: 'Clock', help: '', options: PACES, read: () => plan.pace ?? 0, write: (v) => set('pace', v) }),
    ]
    const calendar = actions.calendar
    if (calendar) rows.push(pick({ name: 'Month', help: '', options: months.map((label, value) => ({ label, value })), read: calendar.read, write: (month) => { calendar.change(month); show() } }))
    this.day.replaceChildren(...rows.map((r) => r.root))
    const month = currentMonth(calendar?.read() ?? 0)
    const noon = 90 - Math.abs(info.latitude - (season(month).tilt * 180) / Math.PI)
    const dim = noon > 8 ? '' : `The sun ${noon > 0 ? 'stays low all day' : 'does not rise'} here in ${months[month]}. Other months have more light.`
    const note = [season(1, info.seasons).note, dim].filter(Boolean).join(' ')
    this.chart.replaceChildren(entryChart(found, plan.entry, (id) => set('entry', id)),
      el('div', { className: 'explore-when' }, el('div', {}, outlook, table.root, ...(note ? [el('p', { className: 'small' }, note)] : [])), ...(this.finder ? [this.day] : [])),
      ...(info.approximate && this.finder ? [el('div', { className: 'explore-truth' }, ...info.credits.slice(1, 3).map((line) => el('p', { className: 'small' }, line)))] : []))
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
