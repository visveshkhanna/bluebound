import type { Swimmer } from '../sim/types'
import { el } from './dom'

type Hint = [key: string, does: string]

const PAUSE: Hint = ['Esc', 'pause']

/** What is worth knowing right now. `depth` is the water under the swimmer, in metres. */
export function hintsFor(s: Readonly<Swimmer>, depth: number): Hint[] {
  if (s.passage?.phase === 'helm') return [['W S', 'throttle'], ['A D', 'steer'], ['G / Space', 'jump'], ['C + G', 'dive'], ['V', 'view']]
  if (s.passage) return []
  if (s.ladder) return [['G', 'climb aboard'], ['V', 'view']]
  if (s.nearBoat) return [['G', 'board at the starboard ladder'], ['Shift', 'faster'], ['V', 'view']]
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
  private readonly hints = el('p', { className: 'hints' })
  private readonly notice = el('p', { className: 'notice' })
  private shown = ''
  private timer = 0

  constructor() {
    this.notice.setAttribute('role', 'status')
    this.root.append(this.notice, this.hints)
  }

  update(s: Readonly<Swimmer>, depth: number): void {
    const hints = hintsFor(s, depth)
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
