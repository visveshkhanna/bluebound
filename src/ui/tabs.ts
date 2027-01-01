import { el } from './dom'

/** Names of the parts of a screen, turned through with Q and E or chosen with the mouse. */
export class Tabs {
  readonly root = el('div', { className: 'tabs' })
  at = 0
  private readonly buttons: HTMLButtonElement[]

  constructor(names: readonly string[], private readonly turned: (to: number, byHand: boolean) => void) {
    this.root.setAttribute('role', 'tablist')
    this.buttons = names.map((name, i) => {
      const b = el('button', { type: 'button', className: 'tab', tabIndex: -1 }, name)
      b.setAttribute('role', 'tab')
      b.onclick = () => this.go(i)
      return b
    })
    this.root.append(el('kbd', {}, 'Q'), ...this.buttons, el('kbd', {}, 'E'))
  }

  /** `byHand` is false when a screen opens at a part, rather than someone turning to it. */
  go(to: number, byHand = true): void {
    this.at = to
    this.buttons.forEach((b, i) => b.setAttribute('aria-selected', String(i === to)))
    this.turned(to, byHand)
  }

  /** Returns true if the key was one of its own. */
  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return false
    if (e.code !== 'KeyQ' && e.code !== 'KeyE') return false
    const n = this.buttons.length
    this.go((this.at + (e.code === 'KeyE' ? 1 : n - 1)) % n)
    return true
  }
}
