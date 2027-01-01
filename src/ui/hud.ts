import { describe } from '../input/keys'
import { Guide } from './guide'
import type { Settings } from './settings'
import type { Swimmer } from '../sim/types'
import { LIE_DOWN, REACH } from '../sim/step'
import { el } from './dom'
import { surfHints } from '../game/surfHints'

type Hint = [key: string, does: string]

const PAUSE: Hint = ['Esc', 'pause']
const KEEP: readonly Hint[] = [['P', 'photo'], ['N', 'notebook']]

/** What is worth knowing right now. `depth` is the water under the swimmer, in metres. */
export function hintsFor(s: Readonly<Swimmer>, depth: number): Hint[] {
  if (s.passage?.phase === 'helm') return [['W S', 'throttle'], ['A D', 'steer'], ['G / Space', 'jump'], ['C + G', 'dive'], ['V', 'view']]
  if (s.passage) return []
  if (s.ride) return surfHints(s.ride)
  if (s.ladder) return [['G', 'climb aboard'], ['V', 'view']]
  if (s.nearBoat) return [['G', 'board at the ladder'], ['Shift', 'faster'], ['V', 'view']]
  switch (s.mode) {
    case 'walk':
      return [['W A S D', 'walk'], ['Mouse', 'look'], ['Shift', 'run'], ['V', 'view'], ...KEEP, PAUSE]
    case 'wade':
      return depth > LIE_DOWN * s.height
        ? [['C', 'lean in and swim'], ['W', 'wade deeper'], ['V', 'view'], ...KEEP, PAUSE]
        : [['W', 'wade deeper to swim'], ['V', 'view'], ...KEEP, PAUSE]
    case 'surface':
      return [
        ['C', 'dive'],
        depth < REACH * s.height ? ['Space', 'stand up'] : ['Shift', 'faster'],
        ['Q', s.stroke === 'freestyle' ? 'breaststroke' : 'freestyle'],
        ['V', 'view'],
        ...KEEP,
        PAUSE,
      ]
    case 'underwater':
      return [
        ['W', 'swim where you look'],
        ['Space', 'rise'],
        ['C', 'deeper'],
        ['T', 'torch'],
        ['Q', s.stroke === 'freestyle' ? 'breaststroke' : 'flutter kick'],
        ['E', s.activity === 'swim' ? 'freediving' : 'swimming'],
        ...KEEP,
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

  constructor(private readonly settings: Settings, boat: boolean) {
    this.guide = new Guide(settings, boat)
    this.root.append(this.guide.root)
    this.notice.setAttribute('role', 'status')
    this.root.append(this.notice, this.hints)
  }

  update(s: Readonly<Swimmer>, depth: number, time: number): void {
    if (this.root.hidden) return
    // The boat's own hints matter more while on or beside it.
    if (s.passage || s.ladder) this.guide.root.hidden = true
    else this.guide.update(s.mode, depth, time, depth > LIE_DOWN * s.height)
    const hints = hintsFor(s, depth)
    this.hints.hidden = !hints.length || !this.settings.hints || !this.guide.root.hidden
    if (this.hints.hidden) return
    const named = hints.map(([k, does]): Hint => [describe(this.settings.keys, k), does])
    const key = named.join()
    if (key === this.shown) return
    this.shown = key
    this.hints.replaceChildren(...named.map(([k, does]) => el('span', {}, el('kbd', {}, k), ` ${does}`)))
  }

  clear(): void {
    clearTimeout(this.timer)
    this.notice.classList.remove('on')
    this.notice.textContent = ''
  }

  say(text: string, seconds = 1.8): void {
    this.notice.textContent = text
    this.notice.classList.add('on')
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.notice.classList.remove('on'), seconds * 1000)
  }
}
