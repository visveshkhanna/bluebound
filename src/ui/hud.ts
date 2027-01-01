import { describe } from '../input/keys'
import { Guide } from './guide'
import type { Settings } from './settings'
import type { Swimmer } from '../sim/types'
import { el } from './dom'

type Hint = [key: string, does: string]

const PAUSE: Hint = ['Esc', 'pause']

/** What is worth knowing right now. `depth` is the water under the swimmer, in metres. */
export function hintsFor(s: Readonly<Swimmer>, depth: number): Hint[] {
  switch (s.mode) {
    case 'walk':
      return [['W A S D', 'walk'], ['Mouse', 'look'], ['Shift', 'run'], ['V', 'view'], PAUSE]
    case 'wade':
      return depth > 0.55
        ? [['Shift + W', 'start swimming'], ['C', 'dive'], ['V', 'view'], PAUSE]
        : [['W', 'wade deeper to swim'], ['V', 'view'], PAUSE]
    case 'surface':
      return [
        ['C', 'dive'],
        depth < 0.87 ? ['Space', 'stand up'] : ['Shift', 'faster'],
        ['Q', s.stroke === 'freestyle' ? 'breaststroke' : 'freestyle'],
        ['V', 'view'],
        PAUSE,
      ]
    case 'underwater':
      return [
        ['W', 'swim where you look'],
        ['Space', 'rise'],
        ['C', 'deeper'],
        ['Q', s.stroke === 'freestyle' ? 'breaststroke' : 'flutter kick'],
        ['E', s.activity === 'swim' ? 'freediving' : 'swimming'],
        PAUSE,
      ]
  }
}

/** The hint line and short notices. */
export class Hud {
  readonly root = el('div', { className: 'hud', hidden: true })
  private readonly hints = el('p', { className: 'hints', hidden: true })
  private readonly notice = el('p', { className: 'notice' })
  private shown = ''
  private timer = 0

  readonly guide: Guide

  constructor(private readonly settings: Settings) {
    this.guide = new Guide(settings)
    this.root.append(this.guide.root)
    this.notice.setAttribute('role', 'status')
    this.root.append(this.notice, this.hints)
  }

  update(s: Readonly<Swimmer>, depth: number, time: number): void {
    if (this.root.hidden) return
    this.guide.update(s.mode, depth, time)
    this.hints.hidden = !this.settings.hints || !this.guide.root.hidden
    if (this.hints.hidden) return
    const hints = hintsFor(s, depth)
    for (const hint of hints) hint[0] = describe(this.settings.keys, hint[0])
    const key = hints.join()
    if (key === this.shown) return
    this.shown = key
    this.hints.replaceChildren(...hints.map(([k, does]) => el('span', {}, el('kbd', {}, k), ` ${does}`)))
  }

  clear(): void {
    clearTimeout(this.timer)
    this.notice.classList.remove('on')
    this.notice.textContent = ''
  }

  say(text: string): void {
    this.notice.textContent = text
    this.notice.classList.add('on')
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.notice.classList.remove('on'), 1800)
  }
}
