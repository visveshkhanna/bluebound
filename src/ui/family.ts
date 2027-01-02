import { el } from './dom'
import { foot, type Screen } from './screens'
import { hold, type Settings } from './settings'

const LONG = 4

/** Keeps the digits from being read at a glance. It would not stop anybody who tries. */
export const scramble = (digits: string): string => {
  let h = 2166136261
  for (const c of `bluebound ${digits}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return (h >>> 0).toString(36)
}

export function turnOn(settings: Settings, digits = ''): void {
  const { demand, calmAnimals, shallow } = settings
  settings.family = { before: { demand, calmAnimals, shallow }, code: digits && scramble(digits) }
  hold(settings)
}

/** False if those are not the digits. */
export function turnOff(settings: Settings, digits = ''): boolean {
  const { family } = settings
  if (!family) return true
  if (family.code && family.code !== scramble(digits)) return false
  Object.assign(settings, family.before)
  settings.family = undefined
  return true
}

const WHAT = 'Nothing attacks and breath never runs out. Large and threatening animals stay away. Swimmers and paddlers are turned back before deep water, and the boat and dev mode are off.'
const TRUTH = 'This is a convenience, not security. Anyone who clears the data of this site in the browser also removes it. Choose digits that you use for nothing else.'

/** Turns the family settings on and off, with four digits if a grown-up wants them. */
export class FamilyScreen implements Screen {
  readonly root = el('section', { className: 'menu-screen family' })
  readonly reach = 0.5
  private readonly state = el('p', { className: 'where' })
  private readonly ask = el('p', { role: 'status' })
  private readonly dots = el('output', { className: 'family-dots' })
  private readonly plain = el('button', { type: 'button' })
  private typed = ''
  private first = ''

  constructor(private readonly settings: Settings, private readonly changed: () => void, back: () => void) {
    const key = (label: string, name: string, go: () => void) => {
      const button = el('button', { type: 'button' }, label)
      button.dataset.item = ''
      button.setAttribute('aria-label', name)
      button.onclick = go
      return button
    }
    const pad = el('div', { className: 'family-pad' }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => key(String(n), String(n), () => this.type(String(n)))), key('⌫', 'Delete the last digit', () => this.erase()))
    this.plain.dataset.item = ''
    this.plain.onclick = () => {
      if (settings.family) this.end('')
      else this.start('')
    }
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Family settings')
    this.root.append(
      el('div', { className: 'menu-column' }, el('h2', {}, 'Family settings'), this.state, el('p', {}, WHAT), this.ask, el('div', { className: 'family-code' }, this.dots, pad), this.plain, el('p', { className: 'small' }, TRUTH)),
      foot([['↑ ↓ ← →', 'Move'], ['Enter', 'Press']], { label: 'Back', go: back }),
    )
  }

  open(): void {
    this.typed = this.first = ''
    this.show()
  }

  key(e: KeyboardEvent): boolean | void {
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1]
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
    if (digit) this.type(digit)
    else if (e.code === 'Backspace') this.erase()
    else return
    return true
  }

  private show(text?: string): void {
    const { family } = this.settings
    const locked = !!family?.code
    this.state.textContent = family ? 'On' : 'Off'
    this.ask.textContent = text ?? (locked ? 'Enter the four digits to turn them off.' : family ? 'No digits are needed to turn them off.' : this.first ? 'Once more, to be sure.' : 'Choose four digits to turn them on.')
    this.dots.textContent = Array.from({ length: LONG }, (_, i) => (i < this.typed.length ? '●' : '○')).join(' ')
    this.dots.setAttribute('aria-label', `${this.typed.length} of ${LONG} digits`)
    this.dots.parentElement!.hidden = !!family && !locked
    this.plain.hidden = locked
    this.plain.textContent = family ? 'Turn off' : 'Turn on without digits'
  }

  private erase(): void {
    this.typed = this.typed.slice(0, -1)
    this.show()
  }

  private type(digit: string): void {
    if (this.settings.family && !this.settings.family.code) return
    this.typed += digit
    if (this.typed.length < LONG) return this.show()
    const { typed } = this
    this.typed = ''
    if (this.settings.family) return this.end(typed)
    if (!this.first) {
      this.first = typed
      return this.show()
    }
    const same = typed === this.first
    this.first = ''
    if (same) this.start(typed)
    else this.show('Those were not the same. Choose four digits.')
  }

  private start(digits: string): void {
    turnOn(this.settings, digits)
    this.changed()
    this.show()
    this.root.querySelector<HTMLElement>('[data-item]:not([hidden])')?.focus({ preventScroll: true })
  }

  private end(digits: string): void {
    const right = turnOff(this.settings, digits)
    if (right) this.changed()
    this.show(right ? 'Turned off. Your own settings are back.' : 'Those are not the digits.')
  }
}
