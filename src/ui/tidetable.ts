import { today, type Day } from '../sim/day'
import { levelAt, trend, turnsAfter, type Tide, type Turn } from '../sim/tide'
import { clockFace } from './daylight'
import { el } from './dom'
import { lengthIn, type Units } from './units'

const SVG = 'http://www.w3.org/2000/svg'
const WIDE = 240
const TOP = 15
const TALL = 42
/** Metres an hour below which the tide is said to stand still. */
const SLACK = 0.02

type Moment = Pick<Day, 'hour' | 'date'>

export const heightIn = (metres: number, units: Units): string => {
  const text = lengthIn(Math.abs(metres), units)
  return metres < 0 && !/^0\.0 /.test(text) ? `−${text}` : text
}

const turning = ({ high, hour }: Turn) => `${high ? 'High' : 'Low'} at ${clockFace(hour)}`

/** What the tide does now and what comes next, such as “Falling, −0.4 m” and “Low at 12:36”. */
export function tideNow(tide: Tide, day: Moment, units: Units): { now: string; next: string; turn: Turn | undefined } {
  const change = trend(tide, day)
  const turn = turnsAfter(tide, day)[0]
  const does = Math.abs(change) < SLACK ? (turn?.high === false ? 'Near high' : 'Near low') : change > 0 ? 'Rising' : 'Falling'
  // Close to a turn the tide hardly moves, and the turn may lie just behind or just ahead.
  const named = Math.abs(change) < SLACK && turn && turn.in < 1 ? (turn.high ? 'Near high' : 'Near low') : does
  return { now: `${named}, ${heightIn(levelAt(tide, day), units)}`, next: turn ? turning(turn) : '', turn }
}

const draw = (name: string, set: Record<string, string | number>, text = ''): SVGElement => {
  const node = document.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(set)) node.setAttribute(key, String(value))
  node.textContent = text
  return node
}

/** The tide over one day as a curve, with its high and low waters and where it stands now. */
export class TideTable {
  readonly root = el('figure', { className: 'tide-table' })
  private readonly words = el('figcaption')
  private readonly chart = draw('svg', { viewBox: `0 0 ${WIDE} ${TOP + TALL + 15}`, 'aria-hidden': 'true' })
  private readonly mark = draw('g', { class: 'tide-now' })
  private shown = ''
  private drawn = ''
  private y = (level: number) => level

  constructor(private readonly units: () => Units) {
    this.mark.append(draw('line', { x1: 0, x2: 0, y1: TOP - 6, y2: TOP + TALL }), draw('circle', { r: 3.4 }))
    this.root.append(this.words, this.chart)
  }

  show(tide: Tide | undefined, { hour, date = today() }: Moment): void {
    const units = this.units()
    const key = [tide?.gauge, tide?.scale, date, units].join()
    const now = `${key},${clockFace(hour)}`
    if (this.shown === now) return
    this.shown = now
    this.chart.toggleAttribute('hidden', !tide)
    if (!tide) return void (this.words.textContent = 'No tide here')
    if (this.drawn !== key) this.curve(tide, date, units)
    this.drawn = key
    const says = tideNow(tide, { hour, date }, units)
    this.words.replaceChildren(el('strong', {}, tide.approximate ? 'Approximate tide' : 'Tide'), ` ${says.now}. ${says.next}.`)
    const x = (hour / 24) * WIDE
    this.mark.setAttribute('transform', `translate(${x.toFixed(1)} 0)`)
    this.mark.lastElementChild!.setAttribute('cy', this.y(levelAt(tide, { hour, date })).toFixed(1))
  }

  private curve(tide: Tide, date: number, units: Units): void {
    const levels = Array.from({ length: 73 }, (_, i) => levelAt(tide, { hour: i / 3, date }))
    const low = Math.min(...levels), high = Math.max(...levels)
    const y = (this.y = (level: number) => TOP + TALL * (1 - (level - low) / (high - low)) * 0.86 + 2)
    const line = levels.map((l, i) => `${i ? 'L' : 'M'}${((i / 72) * WIDE).toFixed(1)} ${y(l).toFixed(1)}`).join('')
    const turns = turnsAfter(tide, { hour: 0, date }, 24)
    let room = -Infinity
    const labels = turns.flatMap(({ hour, level, high: up }) => {
      const x = Math.min(WIDE - 20, Math.max(20, (hour / 24) * WIDE))
      if (x < room) return []
      room = x + 42
      return [draw('text', { x: x.toFixed(1), y: up ? TOP - 6 : TOP + TALL + 11 }, `${clockFace(hour)} ${heightIn(level, units)}`)]
    })
    this.chart.replaceChildren(
      draw('path', { class: 'tide-water', d: `${line}V${TOP + TALL}H0Z` }),
      draw('path', { class: 'tide-line', d: line }),
      ...labels,
      this.mark,
    )
  }
}
