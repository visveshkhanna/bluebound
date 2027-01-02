import { describe, type Keys } from '../input/keys'
import { choice, el } from './dom'

export interface DronePlace {
  name: string
  go(): void
}

interface DroneActions {
  /** Time of day and weather, once for each tab. */
  daylight: readonly [HTMLElement, HTMLElement]
  places: readonly DronePlace[]
  /** How fast the world runs: 0 holds it still. */
  time(rate: number): void
  waves(size: number): void
  /** What the choice of a day is called. */
  water?: string
  /** Names of the days whose sea can be chosen. */
  seas: readonly string[]
  sea(day: number): void
  /** Puts the swimmer under the drone. */
  land(): void
  leave(): void
}

/** What the tab for trying things out can do. Anything missing is left out. */
interface Choice {
  name: string
  go(): void
}

export interface Workbench {
  /** Kinds of animals here, by the name to show. */
  animals: readonly { id: string; name: string }[]
  rescue?(species?: string): boolean
  /** Puts one into the water under the drone. False where it has no room. */
  summon(species: string): boolean
  /** Takes the swimmer to the nearest one. */
  join(species: string): boolean
  /** Spots to be put at straight away. */
  spots: readonly DronePlace[]
  /** Craft to be put on the water in straight away, and winds to sail them in. */
  crafts: readonly Choice[]
  winds: readonly Choice[]
  switches: readonly { name: string; read(): boolean; write(on: boolean): void }[]
}

const KEYS = [
  ['Drag', 'look'], ['W A S D', 'fly'], ['Space', 'up'], ['C', 'down'],
  ['J L', 'earlier, later'], ['Shift', 'four times faster'], ['Wheel', 'speed'], ['F', 'back to swimmer'], ['Esc', 'pause'],
] as const

/** Tools for looking the whole place over, and for trying things out. */
export class DronePanel {
  readonly root = el('aside', { className: 'plate drone', hidden: true })
  private readonly speed = el('p', { className: 'drone-speed' })
  private readonly keys = el('p', { className: 'drone-keys' })
  private readonly bench = el('div', { className: 'drone-tab', hidden: true })
  private refresh = () => {}

  constructor(actions: DroneActions) {
    const size = el('input', { type: 'range', min: '0.2', max: '2.5', step: '0.1', value: '1' })
    const shown = el('output', {}, '1.0×')
    size.addEventListener('input', () => (shown.textContent = `${size.valueAsNumber.toFixed(1)}×`))
    size.addEventListener('change', () => {
      if (!size.matches(':focus-visible')) size.blur()
      actions.waves(size.valueAsNumber)
    })
    const fly = el(
      'div',
      { className: 'drone-tab' },
      el('div', { className: 'actions' }, ...actions.places.map(({ name, go }) => this.button(name, go))),
      choice('Simulation', 'drone-time', [{ value: '0', label: 'Hold' }, { value: '1', label: '1×' }, { value: '4', label: '4×' }], '1', (rate) => actions.time(Number(rate))),
      actions.daylight[0],
      el('label', { className: 'row' }, el('span', {}, 'Waves'), size, shown),
      this.keys,
    )
    const tabs = [['Look around', fly], ['Try things out', this.bench]] as const
    const bar = el('div', { className: 'tabs' })
    bar.setAttribute('role', 'tablist')
    bar.append(...tabs.map(([name, tab], i) => {
      const b = this.button(name, () => {
        for (const [, t] of tabs) t.hidden = t !== tab
        for (const other of bar.children) other.setAttribute('aria-selected', String(other === b))
        this.refresh()
      }, 'tab')
      b.setAttribute('role', 'tab')
      b.setAttribute('aria-selected', String(!i))
      return b
    }))
    // Small screens have room for the tools or for the view.
    const more = this.button('Tools', () => more.setAttribute('aria-expanded', String(this.root.classList.toggle('open'))), 'drone-more')
    more.setAttribute('aria-expanded', 'false')
    this.seas = actions.seas
    this.water = actions.water ?? 'Sea'
    this.daylight = actions.daylight[1]
    this.sea = actions.sea
    this.root.setAttribute('aria-label', 'Dev mode')
    this.root.append(
      el('header', {}, el('h2', {}, 'Drone'), this.speed, more), bar, fly, this.bench,
      el('div', { className: 'actions drone-foot' }, this.button('Swim from here', actions.land, 'primary'), this.button('Back to swimmer', actions.leave)),
    )
  }

  private readonly seas: readonly string[]
  private readonly water: string
  private readonly daylight: HTMLElement
  private readonly sea: (day: number) => void

  private button(label: string, act: () => void, className = ''): HTMLButtonElement {
    const b = el('button', { type: 'button', className }, label)
    b.addEventListener('click', () => {
      // Keeps Space and Enter for flying.
      b.blur()
      act()
    })
    return b
  }

  /** Fills the second tab, once the animals of the place are known. */
  equip({ animals, summon, rescue, join, spots, crafts, winds, switches }: Workbench): void {
    const select = <T,>(options: readonly T[], name: (o: T) => string, change?: (o: T) => void) => {
      const s = el('select', {}, ...options.map((o, i) => el('option', { value: String(i) }, name(o))))
      s.onchange = () => {
        s.blur()
        change?.(options[s.selectedIndex]!)
      }
      return s
    }
    const animal = select(animals, (a) => a.name)
    const call = this.button('Summon here', () => {
      const came = summon(animals[animal.selectedIndex]!.id)
      call.textContent = came ? 'On its way' : 'No water for it'
      setTimeout(() => (call.textContent = 'Summon here'), 1600)
    })
    const swim = this.button('Swim to one', () => {
      if (join(animals[animal.selectedIndex]!.id)) return
      swim.textContent = 'Unavailable here · Try deeper water or check Calm animals'
      setTimeout(() => (swim.textContent = 'Swim to one'), 3200)
    })
    const help = this.button('Start wildlife rescue', () => {
      const species = animals[animal.selectedIndex]?.id
      const started = rescue?.(species)
      help.textContent = started ? 'Rescue started · Land to help' : 'No rescue for this animal here'
      setTimeout(() => (help.textContent = 'Start wildlife rescue'), 2200)
    })
    const spot = select(spots, (s) => s.name)
    const craft = select(crafts, (c) => c.name)
    const boxes = switches.map(({ name, read, write }) => {
      const input = el('input', { type: 'checkbox' })
      input.onchange = () => {
        write(input.checked)
        input.blur()
      }
      return { root: el('label', { className: 'row' }, el('span', {}, name), input), input, read }
    })
    this.refresh = () => {
      for (const { input, read } of boxes) input.checked = read()
    }
    this.refresh()
    this.bench.replaceChildren(
      ...(animals.length ? [el('fieldset', {}, el('legend', {}, 'Animal'), animal, el('div', { className: 'actions' }, call, swim))] : []),
      ...(rescue ? [help] : []),
      el('fieldset', {}, el('legend', {}, 'Place'), spot, el('div', { className: 'actions' }, this.button('Swim there', () => spots[spot.selectedIndex]!.go()))),
      ...(crafts.length ? [el('fieldset', {}, el('legend', {}, 'Craft'), craft, el('div', { className: 'actions' }, this.button('Take it out', () => crafts[craft.selectedIndex]!.go())),
        el('label', { className: 'row' }, el('span', {}, 'Wind'), select(winds, (w) => w.name, (w) => w.go())))] : []),
      ...(this.seas.length > 1 ? [el('label', { className: 'row' }, el('span', {}, this.water), select(this.seas, (s) => s, (s) => this.sea(this.seas.indexOf(s))))] : []),
      this.daylight,
      el('fieldset', {}, el('legend', {}, 'Rules'), ...boxes.map((b) => b.root)),
    )
  }

  showKeys(mapping: Keys, visible: boolean): void {
    this.keys.hidden = !visible
    this.keys.replaceChildren(...KEYS.map(([key, does]) => el('span', {}, el('kbd', {}, describe(mapping, key, 'drone')), ` ${does}`)))
  }

  setSpeed(speed: number): void {
    const text = `${speed < 10 ? speed.toFixed(1) : speed.toFixed(0)} m/s`
    if (this.speed.textContent !== text) this.speed.textContent = text
  }
}
