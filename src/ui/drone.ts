import { describe, type Keys } from '../input/keys'
import { choice, el } from './dom'

export interface DronePlace {
  name: string
  go(): void
}

interface DroneActions {
  daylight: HTMLElement
  places: readonly DronePlace[]
  /** How fast the world runs: 0 holds it still. */
  time(rate: number): void
  waves(size: number): void
  /** Puts the swimmer under the drone. */
  land(): void
  leave(): void
}

const KEYS = [
  ['Drag', 'look'], ['W A S D', 'fly'], ['Space', 'up'], ['C', 'down'],
  ['J L', 'earlier / later'], ['Shift', 'four times faster'], ['Wheel', 'speed'], ['F', 'back to swimmer'], ['Esc', 'pause'],
] as const

/** Tools for looking the whole place over. */
export class DronePanel {
  readonly root = el('aside', { className: 'drone', hidden: true })
  private readonly speed = el('p', { className: 'drone-speed' })

  private readonly keys = el('p', { className: 'drone-keys' })

  showKeys(mapping: Keys, visible: boolean): void {
    this.keys.hidden = !visible
    this.keys.replaceChildren(...KEYS.map(([key, does]) => el('span', {}, el('kbd', {}, describe(mapping, key)), ` ${does}`)))
  }

  constructor(actions: DroneActions) {
    const button = (label: string, act: () => void) => {
      const b = el('button', { type: 'button' }, label)
      b.addEventListener('click', () => {
        // Keeps Space and Enter for flying.
        b.blur()
        act()
      })
      return b
    }
    const size = el('input', { type: 'range', min: '0.2', max: '2.5', step: '0.1', value: '1' })
    const shown = el('output', {}, '1.0×')
    size.addEventListener('input', () => (shown.textContent = `${size.valueAsNumber.toFixed(1)}×`))
    size.addEventListener('change', () => {
      if (!size.matches(':focus-visible')) size.blur()
      actions.waves(size.valueAsNumber)
    })
    this.root.setAttribute('aria-label', 'Drone view')
    this.root.append(
      el('h2', {}, 'Drone view'),
      this.speed,
      el('div', { className: 'actions' }, ...actions.places.map(({ name, go }) => button(name, go))),
      choice(
        'Simulation',
        'drone-time',
        [
          { value: '0', label: 'Hold' },
          { value: '1', label: '1×' },
          { value: '4', label: '4×' },
        ],
        '1',
        (rate) => actions.time(Number(rate)),
      ),
      actions.daylight,
      el('label', { className: 'row' }, el('span', {}, 'Waves'), size, shown),
      el('div', { className: 'actions' }, button('Swim from here', actions.land), button('Back to swimmer', actions.leave)),
      this.keys,
    )
  }

  setSpeed(speed: number): void {
    const text = `${speed < 10 ? speed.toFixed(1) : speed.toFixed(0)} m/s`
    if (this.speed.textContent !== text) this.speed.textContent = text
  }
}
