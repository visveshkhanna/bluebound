import { DOINGS, activityOf, entryFor, isDoing, specials, starts, surfDay, unfit, type Begin, type Doing, type Start } from '../game/doing'
import type { Game } from '../game/game'
import { Finder } from './finder'
import { Unmade } from '../site/coast/maker'
import { asPlace, learn, placeBy, sceneOf } from '../site/coast/scenes'
import { pictureOf, type Place } from '../site/places'
import { isCraft } from '../sim/craft'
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
import { icy } from '../site/sealife'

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
  enter(begin: Begin): void
  shallow?(): boolean
  /** Leaves for another place. */
  travel(site: string, plan: Plan): void
  back(): void
}

export type Plan = Pick<Choices, 'entry' | 'sea' | 'hour' | 'pace'> & { sky: number } & Begin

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
  /** What was searched for, to be done at the places that turn up. */
  private wish?: string | undefined

  /** Does what was searched for at the place that is shown. */
  private grant: (() => void) | undefined

  /** With `others` left out, only the way in and the day of this place can be changed. */
  constructor(private readonly home: Survey, private readonly actions: ExploreActions, private readonly others = true) {
    this.reach = others ? 0.75 : 0.72
    this.place = placeBy(home.info.id)!
    this.plan = this.current()
    this.heading = el('p', { className: 'explore-line' })
    this.go = act('', '', () => this.leave(), 'primary')
    if (others && actions.player) this.finder = new Finder(actions.player, (p, doing) => {
      this.wish = doing
      void this.turn(p)
    }, this.chart)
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
    const aboard = this.home.info.entries.find((e) => e.id === entry)?.aboard
    return { entry, sea, hour, pace, sky: skies.indexOf(this.actions.weather.choice), doing: this.actions.choices.activity, start: aboard ? 'boat' : 'shore' }
  }

  open(): void {
    this.place = placeBy(this.home.info.id)!
    this.wish = undefined
    this.plan = this.current()
    this.finder?.open()
    void this.show(this.home)
  }

  /** Left and right change a value, so up and down go through the two that lie side by side, and up from them to the button. */
  key(e: KeyboardEvent): boolean | void {
    const by = e.code === 'ArrowDown' ? 1 : e.code === 'ArrowUp' ? -1 : 0
    const ways = [this.go.root, ...this.chart.querySelectorAll<HTMLElement>('.explore-how .line, .entry[aria-pressed=true]')]
    const at = ways.indexOf(document.activeElement as HTMLElement)
    const across = e.code === 'ArrowRight' && (at === 0 || document.activeElement?.matches('.destination > button:last-child'))
    const next = across ? ways[1] : by && at > 0 && ways[at + by]
    if (!next) return
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'nearest' })
    return true
  }

  escape(): false | void {
    if (!this.finder?.clear()) return false
  }

  close(): void {
    this.actions.picture()
  }

  private async turn(place: Place): Promise<void> {
    if (place.id === this.place.id && !this.chart.querySelector('.explore-lost')) return this.grant?.()
    this.place = place
    this.actions.picture(this.here ? undefined : pictureOf(place))
    this.mark()
    if (this.here) {
      this.plan = this.current()
      return this.show(this.home)
    }
    this.go.root.hidden = true
    this.grant = undefined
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
      if (place.approximate) {
        const scene = sceneOf(place.id)
        if (scene) learn({ ...scene, does: specials(found) })
        this.finder?.built(place.id)
      }
      if (this.place.id !== place.id) return
      this.plan = { entry: found.info.entries[0]!.id, sea: 0, hour: 12, sky: 0, doing: this.plan.doing, start: 'shore' }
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
      if (this.here && this.others && key !== 'doing' && key !== 'start') {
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
    const why = el('p', { className: 'explore-why', role: 'status' })
    const shallow = !!actions.shallow?.()
    const known = new Map<Doing, string>()
    const refused = (what: Doing) => {
      if (!known.has(what)) known.set(what, unfit(found, what))
      return known.get(what)!
    }
    const ways = () => starts(info, plan.doing, plan.sea, shallow)
    const name = () => {
      const entry = info.entries.find((e) => e.id === plan.entry) ?? info.entries[0]!
      const no = refused(plan.doing) || ways().find((s) => s.id === plan.start)?.why || ''
      why.textContent = no
      ;(this.go.root as HTMLButtonElement).disabled = !!no
      label.textContent = no ? 'Not possible here' : this.here
        ? plan.start === 'boat' ? 'Set off in the boat' : plan.start === 'shore' ? `Walk in from ${entry.name}` : plan.doing === 'surf' ? 'Start at the break' : plan.doing === 'tube' ? 'Start in the tube' : `Start ${isCraft(plan.doing) ? 'on' : 'in'} the water`
        : `Travel to ${plan.start === 'boat' ? 'the boat' : entry.name}`
    }
    /** The entry goes along with the start, where a boat is one of the entries. */
    const begin = (start: Start) => {
      plan.start = start
      const { id } = entryFor(info, plan.entry, start)
      if (id !== plan.entry) set('entry', id)
      this.chart.querySelectorAll<HTMLElement>('.entry').forEach((b, i) => b.setAttribute('aria-pressed', String(info.entries[i]!.id === plan.entry)))
      renew()
    }
    const doing = (to: Doing) => {
      plan.doing = to
      if (to === 'surf' && surfDay(info, plan.sea) !== plan.sea) set('sea', surfDay(info, plan.sea))
      begin(ways().find((s) => s.id === plan.start && !s.why) ? plan.start : 'shore')
    }
    const first = ways()
    const start = pick<Start>({
      name: 'Begin', help: '', options: first.map(({ id }) => ({ value: id, get label() { return ways().find((s) => s.id === id)!.name } })),
      read: () => plan.start, write: begin,
    })
    const activity = pick<Doing>({ name: 'Activity', help: '', options: DOINGS.map(({ id, name }) => ({ value: id, label: name })), read: () => plan.doing, write: doing })
    const renew = () => {
      for (const row of [activity, start, ...rows]) row.refresh()
      name()
    }
    const days = [info.sea, ...(info.otherSeas ?? [])]
    const rows = [
      ...(days.length > 1 ? [pick({ name: this.place.body && this.place.body !== 'sea' ? 'Water' : 'Sea', help: '', options: days.map((d, value) => ({ value, label: d.name === 'January swell' ? 'Usual swell' : d.name ?? 'Usual day' })), read: () => plan.sea, write: (v) => set('sea', v) })] : []),
      pick({ name: 'Sky', help: '', options: skies.map((label_, value) => ({ value, label: skyName(label_, icy(info)) })), read: () => plan.sky, write: (v) => set('sky', v) }),
      slide({ name: 'Time', help: '', from: 5, to: 21, step: 0.25, text: clockFace, parts: 8, read: () => plan.hour, write: (v) => set('hour', v) }),
      pick({ name: 'Clock', help: '', options: PACES, read: () => plan.pace ?? 0, write: (v) => set('pace', v) }),
    ]
    const calendar = actions.calendar
    if (calendar) rows.push(pick({ name: 'Month', help: '', options: months.map((label, value) => ({ label, value })), read: calendar.read, write: (month) => { calendar.change(month); show() } }))
    /** Somebody who searched for waves or for a boat is taken straight to them. */
    this.grant = () => {
      const { wish } = this
      if (wish === 'boat') {
        if (['surf', 'tube'].includes(plan.doing) || isCraft(plan.doing)) doing('swim')
        if (!ways().find((s) => s.id === 'boat')?.why) begin('boat')
      } else if (isDoing(wish)) {
        doing(wish)
        if (wish === 'surf' && !refused(wish) && !ways()[1]!.why) begin('afloat')
      }
    }
    this.day.replaceChildren(...rows.map((r) => r.root))
    const month = currentMonth(calendar?.read() ?? 0)
    const noon = 90 - Math.abs(info.latitude - (season(month).tilt * 180) / Math.PI)
    const dim = noon > 8 ? '' : `The sun ${noon > 0 ? 'stays low all day' : 'does not rise'} here in ${months[month]}. Other months have more light.`
    const note = [season(1, info.seasons).note, dim].filter(Boolean).join(' ')
    this.chart.replaceChildren(el('div', { className: 'explore-how' }, activity.root, start.root), why, entryChart(found, plan.entry, (id) => {
      set('entry', id)
      const aboard = !!info.entries.find((e) => e.id === id)?.aboard
      if (aboard || plan.start === 'boat') plan.start = aboard ? 'boat' : 'shore'
      renew()
    }),
      el('div', { className: 'explore-when' }, el('div', {}, outlook, table.root, ...(note ? [el('p', { className: 'small' }, note)] : [])), ...(this.finder ? [this.day] : [])),
      ...(info.approximate && this.finder ? [el('div', { className: 'explore-truth' }, ...info.credits.slice(1, 3).map((line) => el('p', { className: 'small' }, line)))] : []))
    renew()
    this.grant()
    const no = refused(plan.doing)
    if (no && !this.wish) {
      doing('swim')
      why.textContent = `${no} Swimming instead.`
    }
    if (!this.others) this.root.querySelector<HTMLElement>('.entry[aria-pressed=true]')!.dataset.first = ''
  }

  private leave(): void {
    if (this.go.root.hidden || (this.go.root as HTMLButtonElement).disabled) return
    if (!this.here) return this.actions.travel(this.place.id, this.plan)
    const { sky, doing, start, ...visit } = this.plan
    this.actions.choices.activity = activityOf(doing)
    if (!this.others) {
      Object.assign(this.actions.choices, visit)
      this.actions.weather.choice = skies[sky]!
    }
    this.actions.enter({ doing, start })
  }
}
