import { stopwatch, type RaceReading } from '../game/races'
import { el } from './dom'
import { distanceIn, type Units } from './units'

/** The clock of a race, with the next buoy, the course so far and the gap to the best time. */
export class RaceDisplay {
  readonly root = el('div', { className: 'race', hidden: true })
  private readonly count = el('output', { className: 'race-count' })
  private readonly clock = el('output', { className: 'race-clock' })
  private readonly next = el('p', { className: 'race-next' })
  private readonly lead = el('p', { className: 'race-lead' })
  private readonly scale = el('span', { className: 'scale' })

  constructor() {
    this.root.append(this.count, el('div', { className: 'race-plate' }, this.clock, this.lead, this.scale, this.next))
  }

  show(race: RaceReading | undefined, units: Units): void {
    this.root.hidden = !race
    if (!race) return
    const say = (node: HTMLElement, text: string) => node.textContent !== text && (node.textContent = text)
    say(this.count, race.countdown ? String(race.countdown) : '')
    say(this.clock, stopwatch(race.seconds))
    say(this.next, race.away === undefined ? race.next : `${race.next}, ${distanceIn(race.away, units)}`)
    const { lead } = race
    say(this.lead, lead === undefined ? '' : `${Math.abs(lead).toFixed(1)} s ${lead < 0 ? 'behind' : 'ahead'}`)
    this.lead.classList.toggle('bad', (lead ?? 0) < 0)
    this.scale.style.setProperty('--at', `${(race.done * 100).toFixed(1)}%`)
  }
}
