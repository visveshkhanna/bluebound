import { sustained, type Press, type Binding } from '../input/keys'
import type { Offer } from '../input/offers'
import { shape } from '../input/pad'
import { el } from './dom'

export interface TouchActions {
  hold(id: Binding, on: boolean): void
  press(id: Press): void
  lean(x: number, y: number): void
  /** How far a finger dragged, in pixels. */
  drag(x: number, y: number): void
  /** Two fingers moved apart, or together when `steps` is positive. */
  pinch(steps: number): void
  pause(): void
  /** Whether it is kept going by an earlier press. */
  holding(id: Binding): boolean
  isPress(id: Binding): id is Press
}

interface Key {
  root: HTMLButtonElement
  does: readonly Binding[]
}

const TOP: readonly (readonly [Press | 'pause', string])[] = [['pause', 'Pause'], ['more', 'More'], ['photo', 'Photo'], ['inspect', 'Study']]
/** A finger may slide this far on a button before it turns the view instead. */
const SLOP = 10

/** A stick and buttons for thumbs. Dragging anywhere else turns the view. */
export class TouchControls {
  readonly root = el('div', { className: 'touch', hidden: true })
  private readonly zone = el('div', { className: 'stick-zone' })
  private readonly base = el('div', { className: 'stick' }, el('i'))
  private readonly main = el('div', { className: 'touch-main' })
  private readonly side = el('div', { className: 'touch-side' })
  private readonly top = el('div', { className: 'touch-top' })
  private readonly go: Key
  private readonly fingers = new Map<number, { x: number; y: number }>()
  private readonly keys: Key[] = []
  private shown = ''
  private apart = 0

  constructor(surface: HTMLElement, private readonly actions: TouchActions) {
    this.root.setAttribute('role', 'group')
    this.root.setAttribute('aria-label', 'Controls')
    this.zone.append(this.base)
    for (const [id, label] of TOP) {
      const b = id === 'pause' ? this.button([], label, actions.pause) : this.button([id], label)
      b.root.dataset.does = id
      this.top.append(b.root)
    }
    this.go = this.button(['auto'], 'Go')
    this.go.root.classList.add('touch-go')
    this.root.append(this.zone, this.side, this.main, this.go.root, this.top)
    this.zone.addEventListener('pointerdown', this.grab)
    surface.addEventListener('pointerdown', this.touch)
    surface.addEventListener('pointermove', this.slide)
    for (const type of ['pointerup', 'pointercancel'] as const) surface.addEventListener(type, this.lift)
  }

  show(on: boolean): void {
    if (this.root.hidden === !on) return
    this.root.hidden = !on
    this.fingers.clear()
    if (on) return
    this.shown = ''
    this.main.replaceChildren()
    this.side.replaceChildren()
    this.keys.length = 0
    this.rest()
  }

  /** Keeps buttons that stay as they are, so that a finger on one does not lose it. */
  offer(offers: readonly Offer[], top: ReadonlySet<string>): void {
    const text = offers.map((o) => `${o.kind}${o.does}${o.label}`).join() + [...top].join()
    if (text !== this.shown) {
      this.shown = text
      for (const b of this.top.children) (b as HTMLElement).hidden = !top.has((b as HTMLElement).dataset.does!)
      const old = this.keys.splice(0)
      const keys = offers.map(({ does, label, kind }) => {
        const same = old.find((k) => k.does.join() === does.join() && !this.keys.includes(k))
        const key = same ?? this.button(does, label)
        key.root.textContent = label
        key.root.className = `touch-key ${kind} ${does.join(' ')}`
        this.keys.push(key)
        return { key, kind }
      })
      for (const k of old) if (!this.keys.includes(k)) k.root.remove()
      for (const [holder, wanted] of [[this.main, keys.filter((k) => k.kind === 'main')], [this.side, keys.filter((k) => k.kind !== 'main')]] as const) {
        wanted.forEach(({ key }, i) => {
          // Moving a button that is being held would let go of it.
          if (holder.children[i] !== key.root) holder.insertBefore(key.root, holder.children[i] ?? null)
        })
      }
    }
    for (const k of [...this.keys, this.go]) {
      const on = k.does.length === 1 && this.actions.holding(k.does[0]!)
      if (k.root.classList.contains('on') !== on) k.root.classList.toggle('on', on)
    }
  }

  private button(does: readonly Binding[], label: string, act?: () => void): Key {
    const { actions } = this
    const root = el('button', { type: 'button', className: 'touch-key', tabIndex: -1 }, label)
    let finger = -1, x = 0, y = 0, slid = false
    const held = does.filter((id) => !actions.isPress(id) || sustained(id))
    const end = (on: boolean) => {
      if (finger < 0) return
      finger = -1
      root.classList.remove('down')
      for (const id of held) actions.hold(id, false)
      // At the end rather than the start, or the rest of the tap would land on what has just opened.
      if (on && !slid) {
        act?.()
        for (const id of does) if (actions.isPress(id) && !sustained(id)) actions.press(id)
      }
    }
    root.onpointerdown = (e) => {
      if (finger >= 0 || e.button > 0) return
      e.preventDefault()
      finger = e.pointerId
      ;[x, y, slid] = [e.clientX, e.clientY, false]
      try {
        root.setPointerCapture(finger)
      } catch {
        // The finger has already gone.
      }
      root.classList.add('down')
      for (const id of held) {
        if (sustained(id)) actions.press(id as Press)
        actions.hold(id, true)
      }
    }
    root.onpointermove = (e) => {
      if (e.pointerId !== finger) return
      if (!slid && Math.hypot(e.clientX - x, e.clientY - y) < SLOP) return
      if (slid) actions.drag(e.clientX - x, e.clientY - y)
      slid = true
      ;[x, y] = [e.clientX, e.clientY]
    }
    root.onpointerup = () => end(true)
    root.onpointercancel = root.onlostpointercapture = () => end(false)
    return { root, does }
  }

  private grab = (e: PointerEvent): void => {
    if (this.stick >= 0 || e.button > 0) return
    e.preventDefault()
    this.stick = e.pointerId
    try {
      this.zone.setPointerCapture(e.pointerId)
    } catch {
      return this.rest()
    }
    const zone = this.zone.getBoundingClientRect()
    const size = this.base.offsetWidth
    // The stick comes to the thumb.
    const within = (at: number, room: number) => Math.min(room - size / 2, Math.max(size / 2, at))
    const x = within(e.clientX - zone.left, zone.width), y = within(e.clientY - zone.top, zone.height)
    this.base.classList.add('held')
    this.base.style.translate = `${x - this.base.offsetLeft - size / 2}px ${y - this.base.offsetTop - size / 2}px`
    const at = { x: zone.left + x, y: zone.top + y }
    const out = { x: 0, y: 0 }
    const move = (m: PointerEvent) => {
      if (m.pointerId !== this.stick) return
      const dx = (m.clientX - at.x) / (size * 0.42), dy = (m.clientY - at.y) / (size * 0.42)
      const far = Math.max(1, Math.hypot(dx, dy))
      this.base.style.setProperty('--x', String(dx / far))
      this.base.style.setProperty('--y', String(dy / far))
      shape(dx / far, -dy / far, 0.14, 1.1, out)
      this.actions.lean(out.x, out.y)
    }
    const end = (m: PointerEvent) => m.pointerId === this.stick && this.rest()
    this.zone.onpointermove = move
    this.zone.onpointerup = this.zone.onpointercancel = this.zone.onlostpointercapture = end
    move(e)
  }

  private stick = -1

  private rest(): void {
    this.stick = -1
    const { style, classList } = this.base
    classList.remove('held')
    style.translate = ''
    style.setProperty('--x', '0')
    style.setProperty('--y', '0')
    this.actions.lean(0, 0)
  }

  private touch = (e: PointerEvent): void => {
    if (this.root.hidden || e.pointerType === 'mouse') return
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this.apart = this.spread()
  }

  private slide = (e: PointerEvent): void => {
    const finger = this.fingers.get(e.pointerId)
    if (!finger) return
    const x = e.clientX - finger.x, y = e.clientY - finger.y
    finger.x = e.clientX
    finger.y = e.clientY
    if (this.fingers.size === 1) return this.actions.drag(x, y)
    const apart = this.spread()
    if (!apart || !this.apart) return
    const steps = Math.trunc(Math.log(this.apart / apart) / Math.log(1.1))
    if (!steps) return
    this.apart = apart
    for (let i = 0; i < Math.abs(steps); i++) this.actions.pinch(Math.sign(steps))
  }

  private lift = (e: PointerEvent): void => {
    this.fingers.delete(e.pointerId)
    this.apart = this.spread()
  }

  private spread(): number {
    const [a, b] = [...this.fingers.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
}
