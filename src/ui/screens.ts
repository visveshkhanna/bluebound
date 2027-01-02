import { device } from '../input/device'
import { menuCap, physical, type Binding, type Keys } from '../input/keys'
import { el } from './dom'
import { Tide } from './tide'

export interface Screen {
  readonly root: HTMLElement
  /** Share of the window's width that it covers. */
  readonly reach: number
  /** Whether the place itself is the picture beside it, with nobody posing in front. */
  readonly scenery?: boolean
  /** The key that opens it during play, which also closes it. */
  readonly binding?: Binding
  /** Called each time it comes to the front. */
  open?(): void
  /** Called when it is left, whichever way. */
  close?(): void
  /** What Escape does, unless it is to go back. Return false to go back after all. */
  escape?(): false | void
  /** Keys of its own. Return true if one was used. */
  key?(e: KeyboardEvent): boolean | void
  /** The stick of a controller that moves nothing else. Without this it scrolls. */
  tilt?(x: number, y: number): void
}

type Cue = 'focus' | 'confirm'
const ITEMS = '[data-item]:not(:disabled):not([aria-disabled=true]), a[href], summary'
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }

/** Every full screen of the game, one in front of another, moved through with keys as well as the mouse. */
export class Screens {
  readonly root = el('div', { className: 'screens' })
  /** Called for the small sounds of moving and choosing. */
  cue: (what: Cue) => void = () => {}
  /** Whether an Escape that comes now has already been used for something else. */
  spent: () => boolean = () => false
  /** Called on the way back from the last screen of all. */
  leave: () => void = () => {}
  private readonly tide = new Tide()
  private readonly pictures = el('div', { className: 'pictures' })
  private readonly stack: Screen[] = []
  private readonly places = new WeakMap<Screen, HTMLElement>()
  private byMouse = false
  /** Was chosen before the finger came down on it. */
  private again = false

  constructor(private readonly settings: { keys: Keys }) {
    this.root.append(this.pictures, this.tide.root)
    window.addEventListener('keydown', this.pressed, true)
    window.addEventListener('pointermove', () => (this.byMouse = true), { passive: true })
    // Pointing at something chooses it, as with the keys, so that only one thing is ever lit.
    this.root.addEventListener('pointerover', (e) => {
      const item = this.byMouse && e.target instanceof Element && e.target.closest<HTMLElement>(ITEMS)
      if (item && item !== document.activeElement && this.front?.root.contains(item)) item.focus({ preventScroll: true })
    })
    this.root.addEventListener('focusin', (e) => {
      if (this.front && e.target instanceof HTMLElement) this.places.set(this.front, e.target)
    })
    // Fingers cannot point without pressing, and not every browser gives what they press the focus.
    this.root.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || !(e.target instanceof Element)) return
      const item = e.target.closest<HTMLElement>(ITEMS)
      this.again = item === document.activeElement
      if (item && !this.again && !item.matches('input')) item.focus({ preventScroll: true })
    }, true)
    this.root.addEventListener('click', (e) => {
      if (device.now !== 'touch' || this.again || !(e.target instanceof Element) || !e.target.closest('.goal-line')) return
      // The first tap is for reading the page about it.
      e.stopPropagation()
      e.preventDefault()
    }, true)
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof HTMLElement) this.relabel(node)
    }).observe(this.root, { childList: true, subtree: true })
    this.root.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('button')) this.cue('confirm')
    })
  }

  get front(): Screen | undefined {
    return this.stack.at(-1)
  }

  /** Names the keys on a screen after what is in the player's hands. */
  relabel(within: HTMLElement = this.root): void {
    for (const cap of within.tagName === 'KBD' ? [within] : within.querySelectorAll<HTMLElement>('kbd')) {
      // Those that name a button already.
      if (cap.dataset.cap === '') continue
      const text = menuCap((cap.dataset.cap ??= cap.textContent ?? ''))
      if (cap.textContent !== text) cap.textContent = text
    }
  }

  tilt(x: number, y: number): void {
    const { front } = this
    if (!front) return
    if (front.tilt) return front.tilt(x, y)
    const at = document.activeElement
    const list = [...front.root.querySelectorAll<HTMLElement>('*')].filter((n) => n.scrollHeight > n.clientHeight + 4 && getComputedStyle(n).overflowY === 'auto')
    // The page beside a list, rather than the list that is being gone through.
    ;(list.find((n) => !n.contains(at)) ?? list[0])?.scrollBy({ top: y * 900 })
  }

  /** Lays a photograph between the game and its screens, or takes it away. One that drifts moves slowly closer. */
  picture(src?: string, drifts = false): void {
    const top = this.pictures.lastElementChild as HTMLImageElement | null
    if (src && top?.dataset.src === src && !top.classList.contains('gone')) return
    for (const old of this.pictures.children) {
      // Under one that drifts in, the last stays until it is covered, or both would dim.
      if (!drifts) old.classList.add('gone')
      setTimeout(() => old.remove(), 1000)
    }
    if (!src) return
    const next = el('img', { src, alt: '', decoding: 'async', className: 'gone' })
    next.dataset.src = src
    if (drifts) next.classList.add('drifts')
    this.pictures.append(next)
    const show = () => next.isConnected && next.classList.remove('gone')
    next.decode().then(() => requestAnimationFrame(show), () => next.remove())
  }

  /** Puts a screen in front. The one behind it waits. */
  push(screen: Screen): void {
    if (this.stack.includes(screen)) return
    const behind = this.front
    if (behind) behind.root.hidden = true
    this.stack.push(screen)
    this.show(screen)
  }

  /** Goes back to the screen behind, or leaves the last one. */
  back(): void {
    if (this.stack.length < 2) return this.leave()
    this.drop()
    this.show(this.front!)
  }

  /** Leaves everything that is open, and shows this screen alone if there is one. */
  only(screen?: Screen): void {
    if (screen && this.front === screen && this.stack.length === 1) return
    while (this.stack.length) this.drop()
    if (screen) {
      this.stack.push(screen)
      this.show(screen)
    } else this.tide.reach(0)
  }

  private drop(): void {
    const screen = this.stack.pop()!
    screen.root.hidden = true
    screen.root.remove()
    screen.close?.()
  }

  private show(screen: Screen): void {
    const { root } = screen
    root.classList.add('screen')
    root.hidden = false
    this.root.append(root)
    this.tide.reach(screen.reach)
    this.byMouse = false
    screen.open?.()
    const last = this.places.get(screen)
    this.relabel(root)
    const first = last?.isConnected && !last.matches(':disabled') ? last : this.root.querySelector<HTMLElement>('.screen:not([hidden]) [data-first]') ?? this.items()[0]
    first?.focus({ preventScroll: true })
  }

  private items(): HTMLElement[] {
    return [...(this.front?.root.querySelectorAll<HTMLElement>(ITEMS) ?? [])].filter((i) => i.offsetParent !== null)
  }

  private pressed = (e: KeyboardEvent): void => {
    this.byMouse = false
    const { front } = this
    if (!front) return
    if (front.key?.(e)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      return
    }
    if (e.code === 'Escape' && !e.repeat) {
      e.preventDefault()
      // Or whatever it returns to would take the same press as its own.
      e.stopImmediatePropagation()
      if (this.spent()) return
      if (front.escape && front.escape() !== false) return
      this.cue('confirm')
      this.back()
      return
    }
    if (e.target instanceof HTMLInputElement && e.code !== 'Tab') return
    if (front.binding && !e.repeat && physical(e.code) === this.settings.keys[front.binding]) {
      e.preventDefault()
      e.stopImmediatePropagation()
      this.back()
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.code === 'Tab') return this.cycle(e)
    const to = ARROWS[e.code]
    if (!to || e.defaultPrevented) return
    // Left and right set the value of a row.
    if (to[0] && document.activeElement instanceof HTMLElement && document.activeElement.dataset.item === 'value') return
    e.preventDefault()
    this.step(to)
  }

  private cycle(e: KeyboardEvent): void {
    e.preventDefault()
    const items = this.items()
    const at = items.indexOf(document.activeElement as HTMLElement)
    this.select(items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length])
  }

  /** To the nearest item that way. Up and down go round at the ends. */
  private step([dx, dy]: readonly [number, number]): void {
    const items = this.items()
    const from = document.activeElement
    if (!from || !items.includes(from as HTMLElement)) return this.select(items[0])
    const a = from.getBoundingClientRect()
    const gap = (lo: number, hi: number, lo2: number, hi2: number) => Math.max(0, lo2 - hi, lo - hi2)
    let best: HTMLElement | undefined
    let least = Infinity
    for (const item of items) {
      if (item === from) continue
      const b = item.getBoundingClientRect()
      const ahead = dx ? (b.left + b.right - a.left - a.right) * dx : (b.top + b.bottom - a.top - a.bottom) * dy
      if (ahead <= 4) continue
      const aside = dx ? gap(a.top, a.bottom, b.top, b.bottom) : gap(a.left, a.right, b.left, b.right)
      // Something level with it must lie in the way, or left would jump to another line.
      if (dx && aside > a.height * 3) continue
      const score = ahead / 2 + aside * 3
      if (score < least) [least, best] = [score, item]
    }
    if (!best && dy) best = dy > 0 ? items[0] : items.at(-1)
    this.select(best)
  }

  private select(item?: HTMLElement): void {
    if (!item || item === document.activeElement) return
    this.byMouse = false
    item.focus({ preventScroll: true })
    item.scrollIntoView({ block: 'nearest' })
    this.cue('focus')
  }
}

/** The line at the foot of a screen: what the keys do, and a way back for the mouse. */
export function foot(hints: readonly (readonly [key: string, does: string])[], back?: { label: string; go(): void }): HTMLElement {
  const root = el('footer', { className: 'foot' })
  if (back) {
    const button = el('button', { type: 'button', className: 'plain' }, el('kbd', {}, 'Esc'), back.label)
    button.onclick = back.go
    button.tabIndex = -1
    root.append(button)
  }
  root.append(...hints.map(([key, does]) => el('span', {}, ...key.split(' ').map((k) => el('kbd', {}, k)), does)))
  return root
}
