import { destination, gentle, goals, goalsAt, rewards, type Goal } from '../game/goals'
import type { Profile } from '../game/profile'
import { PASS, stopwatch, type Course } from '../game/races'
import type { CraftKind } from '../sim/craft'
import type { Area, Site } from '../site/site'
import { drawChart, onChart, put, sheet } from './chart'
import { el } from './dom'
import { foot, type Screen } from './screens'
import { Tabs } from './tabs'

interface GoalSource {
  story?: ReturnType<typeof import('../game/homecoming').homecoming>
  outings?(): import('../game/game').Outing[]
  ghost?(): string
  switchGhost?(): void
  calm?(): boolean
  site: Site
  profile: Profile
  courses: readonly Course[]
  /** The course being swum. */
  racing(): Course | undefined
  /** What keeps a race from starting, if anything. */
  held(): string
  /** Whether a race can be started on the spot. */
  near(): boolean
  /** The craft that the player is in. */
  aboard(): CraftKind | undefined
  start(course: Course): void
  stop(): void
  save(): void
  back(): void
}

interface Spot {
  x: number
  z: number
}

const SVG = 'http://www.w3.org/2000/svg'
/** Width by height of the chart on a page. */
const SHAPE = 1.9

const pass = (what: keyof typeof PASS) => `Pass each buoy within ${PASS[what]} m.`
const HOW = {
  swim: 'You begin at the orange buoy. Wait there for the countdown, then swim past each buoy within 2 m, at the surface.',
  kayak: `You begin at the orange buoy, seated in the kayak. ${pass('kayak')} If you tip over, climb back on and go on.`,
  paddleboard: `You begin at the orange buoy, on the board. ${pass('paddleboard')} If you fall in, climb back on and go on.`,
  sail: `You begin at the orange buoy, in the dinghy. ${pass('sail')} When a buoy lies upwind, zigzag towards it.`,
}

/** The part of a place with all these spots in it, and some water around them. */
function around(spots: readonly Spot[]): Area {
  const xs = spots.map((s) => s.x), zs = spots.map((s) => s.z)
  const west = Math.min(...xs), east = Math.max(...xs), north = Math.min(...zs), south = Math.max(...zs)
  const tall = Math.max(100, (south - north) * 1.5, ((east - west) * 1.45) / SHAPE)
  const x = (west + east) / 2, z = (north + south) / 2
  return { west: x - (tall * SHAPE) / 2, east: x + (tall * SHAPE) / 2, north: z - tall / 2, south: z + tall / 2 }
}

/** Stories to follow, skills to build and courses to race, each with a page of its own. */
export class GoalsScreen implements Screen {
  readonly root = el('section', { className: 'goals' })
  readonly reach = 0.78
  readonly scenery = true
  readonly binding = 'goals'
  private readonly list = el('div', { className: 'lines' })
  private readonly page = el('article', { className: 'page' })
  private readonly tabs = new Tabs(['Stories', 'Skills', 'Races', 'Freediving', 'Outings'], (to, byHand) => this.fill(to, byHand))
  private readonly charts = new Map<string, HTMLCanvasElement>()

  constructor(private readonly source: GoalSource) {
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Goals')
    this.page.setAttribute('aria-live', 'polite')
    this.root.append(
      el('header', {}, el('h2', {}, 'Goals'), this.tabs.root),
      el('div', { className: 'book' }, this.list, this.page),
      foot([['↑ ↓', 'Choose'], ['Enter', 'Follow or start'], ['Q E', 'Tab']], { label: 'Back', go: source.back }),
    )
  }

  open(): void {
    this.tabs.go(this.source.near() ? 2 : this.tabs.at, false)
  }

  key(e: KeyboardEvent): boolean {
    return this.tabs.key(e)
  }

  private fill(tab: number, focus: boolean): void {
    const { profile, site } = this.source
    const lines = tab >= 3 ? (this.source.outings?.() ?? []).filter((o) => !!o.dives === (tab === 3)).map(o => this.line(o.id, o.name, 0, 1, o.state(), () => {
      this.page.replaceChildren(el('h3', {}, o.name), el('p', { className: 'story' }, o.story()))
    }, o.go)) : tab === 2
      ? this.source.courses.map((course) => this.race(course))
      : goalsAt(site.info).filter((g) => !!g.score === (tab === 1)).map((goal) => this.goal(this.source.calm?.() ? gentle(goal) : goal))
    if (tab === 2 && this.source.ghost) lines.push(this.line('ghost', 'Race ghost', 0, 1, this.source.ghost(), () => {
      this.page.replaceChildren(el('h3', {}, 'Race ghost'), el('p', {}, 'Press to cycle through your best run, a friend and off. Finish once to record a ghost. Share or import runs in Notebook → Save.'))
    }, () => this.source.switchGhost?.()))
    const story = this.source.story
    if (tab === 0 && story) {
      const n = story.chapter()
      const show = () => this.page.replaceChildren(el('h3', {}, 'Homecoming'), el('p', { className: 'story' }, story.story()),
        el('ol', { className: 'steps' }, ...story.titles.map((title, i) => el('li', { className: i < n ? 'done' : i === n ? 'now' : '' }, title))))
      if (story.active()) lines.unshift(this.line('pause-story', 'Pause Homecoming', 0, 1, '', show, story.pause))
      lines.unshift(this.line('homecoming', 'Homecoming', n / 4, 4, story.state(), show, story.go))
    }
    const active = this.source.racing()
    const at = tab === 0 && story ? Math.max(0, lines.findIndex(l => l.dataset.id === profile.tracked)) : tab === 2 ? Math.max(0, this.source.courses.findIndex((c) => active ? c === active : c.craft === this.source.aboard())) : Math.max(0, goals.filter((g) => lines.some((l) => l.dataset.id === g.id)).findIndex((g) => g.id === (profile.tracked ?? 'first')))
    for (const line of lines) delete line.dataset.first
    if (!lines.length) return this.list.replaceChildren(el('p', {}, 'The water here is not deep enough.'))
    lines[at]!.dataset.first = ''
    this.list.replaceChildren(...lines)
    if (focus) lines[at]!.focus({ preventScroll: true })
  }

  private line(id: string, name: string, share: number, parts: number, state: string, page: () => void, go: () => void): HTMLElement {
    const scale = el('span', { className: 'scale' })
    scale.style.setProperty('--parts', String(parts))
    scale.style.setProperty('--at', `${share * 100}%`)
    const line = el('button', { type: 'button', className: 'line goal-line' }, el('span', { className: 'line-name' }, name), el('small', {}, state), scale)
    line.dataset.item = ''
    line.dataset.id = id
    if (state !== 'Blocked' && state !== 'Done') line.dataset.action = state || 'Follow'
    line.onfocus = page
    line.onclick = () => {
      go()
      this.refresh(id)
    }
    return line
  }

  /** Writes the lines anew and stays where it was. */
  private refresh(id: string): void {
    if (!this.root.isConnected) return
    this.fill(this.tabs.at, false)
    const next = this.list.querySelector<HTMLElement>(`[data-id="${id}"]`) ?? this.list.querySelector<HTMLElement>('[data-first]')
    next?.focus({ preventScroll: true })
  }

  private goal(goal: Goal): HTMLElement {
    const { profile, site } = this.source
    const share = profile.goals[goal.id]?.progress ?? 0
    const followed = (profile.tracked ?? 'first') === goal.id && share < 1
    const done = Math.round(share * goal.steps.length)
    const follow = () => {
      if (share === 1) return
      profile.tracked = followed ? 'none' : goal.id
      this.source.save()
    }
    return this.line(goal.id, goal.name, share, goal.score ? 10 : goal.steps.length, share === 1 ? 'Done' : followed ? 'Following' : '', () => {
      const reward = rewards.filter((r) => r.unlock === goal.id).map(r => r.name).join(' and ')
      const spots = goal.steps.map((s) => destination(s, site.info)).filter((s) => s !== undefined)
      const scale = el('span', { className: 'scale' })
      scale.style.setProperty('--at', `${share * 100}%`)
      const steps = el('ol', { className: 'steps' }, ...goal.steps.map((s, i) => el('li', { className: i < done ? 'done' : i === done ? 'now' : '' }, s.text)))
      this.page.replaceChildren(
        ...(spots.length ? [this.chart(goal.id, spots, goal.steps.map((s) => destination(s, site.info)), done)] : []),
        el('h3', {}, goal.name),
        ...(goal.story ? [el('p', { className: 'story' }, goal.story)] : []),
        ...(goal.score ? [el('p', {}, goal.steps[0]!.text + '.'), scale, el('p', { className: 'small' }, share === 1 ? 'Reached. It counts in every place.' : `${share ? `${Math.floor(share * 100)}% of the way.` : 'Not begun.'} Your best counts in every place.`)] : [steps]),
        ...(reward ? [el('p', { className: 'reward' }, share === 1 ? `You won: ${reward}` : `Wins you: ${reward}`)] : []),
        ...(share < 1 ? [el('p', { className: 'small' }, el('kbd', {}, 'Enter'), followed ? 'Stop following' : 'Follow, to see the next step while you swim')] : []),
      )
    }, follow)
  }

  private race(course: Course): HTMLElement {
    const { source } = this
    const best = source.profile.records[course.id]?.value
    const on = source.racing() === course
    const held = source.held()
    const line = this.line(course.id, course.name, on ? 1 : 0, 1, on ? 'Under way' : best ? stopwatch(best) : 'No time yet', () => {
      const { marks } = course
      this.page.replaceChildren(
        this.chart(course.id, marks, [], 0, marks),
        el('h3', {}, course.name),
        el('p', { className: 'small' }, 'Ghost · ' + (source.ghost?.() ?? 'Best') + (source.ghost?.() === 'Friend' ? source.profile.guests?.[course.id] ? ' · ' + stopwatch(source.profile.guests[course.id]!.seconds) : ' · Import a run in Notebook → Save' : '')),
        el('p', {}, `${Math.round(course.metres)} m, starting at ${course.from}. ${best ? `Your best is ${stopwatch(best)}.` : 'You have no time here yet.'}`),
        el('p', { className: 'story' }, course.walls
          ? 'You begin at the wall in lane 5. Wait there for the countdown, then swim to the far wall, and touch or come within about a metre before you turn back.'
          : HOW[course.craft ?? 'swim']),
        el('p', { className: held && !on ? 'reward bad' : 'small' }, ...(held && !on ? [held] : [el('kbd', {}, 'Enter'), on ? 'Give up this race' : 'Go to the start'])),
      )
    }, () => {
      if (on) source.stop()
      else if (!held) source.start(course)
    })
    line.classList.add('race-line')
    return line
  }

  /** A chart round some spots, with numbers on the steps of a story or the line of a race. */
  private chart(id: string, spots: readonly Spot[], steps: readonly (Spot | undefined)[], done: number, course: readonly Spot[] = []): HTMLElement {
    const { info, terrain } = this.source.site
    // Up on the land there is nothing to go by, so the chart reaches down to the shore.
    const area = around(spots.every(({ x, z }) => terrain.heightAt(x, z) > 2) ? [...spots, info.entries[0]!] : spots)
    let canvas = this.charts.get(id)
    if (!canvas) this.charts.set(id, (canvas = drawChart(this.source.site, area, 760)))
    const marks: HTMLElement[] = []
    const mark = (at: Spot, text: string, kind: string) => {
      const node = el('span', { className: `step-mark ${kind}` }, text)
      put(node, area, at.x, at.z)
      marks.push(node)
    }
    steps.forEach((s, i) => s && mark(s, String(i + 1), i < done ? 'done' : i === done ? 'now' : ''))
    const root = sheet(canvas, ...marks)
    if (!course.length) return root
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', '0 0 100 100')
    svg.setAttribute('preserveAspectRatio', 'none')
    svg.setAttribute('class', 'course')
    svg.setAttribute('aria-hidden', 'true')
    const line = document.createElementNS(SVG, 'polyline')
    line.setAttribute('points', course.map((m) => onChart(area, m.x, m.z)).map(({ left, top }) => `${left},${top}`).join(' '))
    svg.append(line)
    const face = root.firstElementChild!
    face.append(svg)
    // A course that comes back the same way passes each of its buoys twice.
    const turns = course.slice(1, -1).filter((m, i, all) => all.findIndex((o) => o.x === m.x && o.z === m.z) === i)
    marks.length = 0
    mark(course[0]!, 'Start', 'now')
    turns.forEach((m, i) => mark(m, String(i + 1), ''))
    face.append(...marks)
    return root
  }
}
