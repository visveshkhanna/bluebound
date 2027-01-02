import { buttonName } from '../input/keys'
import type { Press } from '../input/keys'
import { el } from './dom'
import { foot, type Screen } from './screens'

export interface QuickItem {
  id: Press
  name: string
}

/** Everything that can be done just now, for hands that cannot reach every key. */
export class QuickScreen implements Screen {
  readonly root = el('section', { className: 'quick' })
  readonly reach = 0.62
  readonly binding = 'more'
  private readonly list = el('div', { className: 'quick-list' })

  constructor(private readonly items: () => readonly QuickItem[], private readonly choose: (id: Press) => void, back: () => void) {
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Quick menu')
    this.root.append(el('header', {}, el('h2', {}, 'What now?')), this.list, foot([['↑ ↓ ← →', 'Move'], ['Enter', 'Choose']], { label: 'Back', go: back }))
  }

  open(): void {
    const more = buttonName('more')
    this.list.replaceChildren(...this.items().map(({ id, name }, i) => {
      const key = buttonName(id)
      const button = el('button', { type: 'button', className: 'quick-item' }, el('span', {}, name), ...(key !== more && key !== name ? [el('kbd', {}, key)] : []))
      button.lastElementChild?.setAttribute('data-cap', '')
      button.dataset.item = ''
      if (!i) button.dataset.first = ''
      button.onclick = () => this.choose(id)
      return button
    }))
  }
}
