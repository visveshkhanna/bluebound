import { Signals } from './signals'
import { bindings, defaults, physical, pressed, type Keys, type Press } from './keys'
import type { Activity, Intent, Stroke } from '../sim/types'

export type Action = Press | 'debug'

export interface LookSettings {
  sensitivity: number
  invert: boolean
  /** Whether one press keeps running or swimming fast, until the next one or until stopping. */
  sprint?: 'hold' | 'toggle'
}

const MAX_PITCH = 1.5
/** Chrome sometimes reports one huge jump as the pointer locks. */
const MAX_JUMP = 350

/** Keyboard and mouse. Listens only while active, and holds no key it cannot see released. */
export class Controls {
  readonly signals = new Signals()
  private dismissed = -Infinity
  keys: Keys = { ...defaults }
  onLook = () => {}
  yaw = 0
  pitch = 0
  stroke: Stroke = 'freestyle'
  activity: Activity = 'swim'
  look: LookSettings = { sensitivity: 1, invert: false }
  onAction: (action: Action) => void = () => {}
  onZoom: (steps: number) => void = () => {}
  /** The player left mouse look, usually with Escape. */
  onRelease: () => void = () => {}
  private readonly held = new Set<string>()
  /** Pressed since last read, so that a tap shorter than a frame counts. */
  private readonly tapped = new Set<string>()
  private active = false
  private locked = false
  private free = false
  private rushing = false
  private lost = -Infinity
  private again = 0

  constructor(private readonly surface: HTMLElement) {
    const { document, window } = globalThis
    window.addEventListener('keydown', this.down)
    window.addEventListener('keyup', this.up)
    window.addEventListener('blur', this.clear)
    window.addEventListener('beforeunload', this.guard)
    document.addEventListener('visibilitychange', () => document.hidden && this.release())
    document.addEventListener('pointerlockchange', this.lockChanged)
    document.addEventListener('mousemove', this.move)
    surface.addEventListener('click', () => this.active && !this.locked && this.lock())
    surface.addEventListener('wheel', this.wheel, { passive: false })
    surface.addEventListener('contextmenu', (e) => e.preventDefault())
  }

  /** Call from a click or key press, which browsers require before hiding the pointer. */
  start(): void {
    this.active = true
    this.clear()
    this.lock()
  }

  stop(): void {
    this.active = false
    clearTimeout(this.again)
    this.clear()
    if (this.locked) document.exitPointerLock()
  }

  /** Leaves the pointer visible for on-screen controls. The view then turns by dragging. */
  setFree(on: boolean): void {
    this.free = on
    // The same keys mean something else on the other side.
    this.clear()
    if (on && this.locked) document.exitPointerLock()
    if (!on && this.active) this.lock()
  }

  /** Whether the mouse turns the view without being held down. */
  get captured(): boolean {
    return this.locked || this.free
  }

  holding(key: keyof Keys): boolean {
    return this.held.has(this.keys[key])
  }

  read(): Intent {
    const on = (key: keyof Keys, arrow = '') => Number(this.held.has(this.keys[key]) || this.tapped.has(this.keys[key]) ||
      (arrow && !Object.values(this.keys).includes(arrow) && this.held.has(arrow)))
    const intent: Intent = {
      board: !!on('boat'),
      care: !!on('care'),
      dive: !!on('dive'),
      forward: on('forward', 'ArrowUp') - on('back', 'ArrowDown'),
      strafe: on('right', 'ArrowRight') - on('left', 'ArrowLeft'),
      vertical: on('rise') - Number(on('dive') || this.held.has('ControlLeft') || this.held.has('ControlRight')),
      yaw: this.yaw,
      pitch: this.pitch,
      fast: this.look.sprint === 'toggle' ? this.rushing : !!on('fast'),
      stroke: this.stroke,
      activity: this.activity,
    }
    this.tapped.clear()
    if (!intent.forward && !intent.strafe && !intent.vertical) this.rushing = false
    return intent
  }

  private lock(): void {
    if (this.free) return
    clearTimeout(this.again)
    // Refused for a moment after Escape, and always in some embedded views. Dragging still turns the
    // view, and the next click asks again.
    Promise.resolve(this.surface.requestPointerLock()).catch(() => {
      const wait = this.lost + 1400 - performance.now()
      if (wait > 0) this.again = window.setTimeout(() => this.active && !this.locked && this.lock(), wait)
    })
  }

  /** Whether the browser has just used an Escape to give the pointer back. Some then pass the same press on. */
  get spent(): boolean {
    return performance.now() - this.lost < 250
  }

  private release(): void {
    if (!this.active) return
    this.stop()
    this.onRelease()
  }

  private clear = (): void => {
    this.signals.close()
    this.tapped.clear()
    this.held.clear()
    this.rushing = false
  }

  private lockChanged = (): void => {
    const was = this.locked
    this.locked = document.pointerLockElement === this.surface
    // A dialog can open while a request for the pointer is still pending.
    if (this.locked && (!this.active || this.free)) document.exitPointerLock()
    if (was && !this.locked) this.lost = performance.now()
    if (was && !this.locked && !this.free) {
      if (this.signals.open) this.dismiss()
      else if (performance.now() - this.dismissed > 250) this.release()
    }
  }

  private dismiss() {
    this.signals.close()
    this.dismissed = performance.now()
  }

  private down = (e: KeyboardEvent): void => {
    if (!this.active) return
    if (this.signals.open && (e.code === 'Escape' || physical(e.code) === this.keys.buddy || /^Digit[1-8]$/.test(e.code))) {
      e.preventDefault()
      if (e.repeat) return
      if (e.code === 'Escape') this.dismiss()
      else if (physical(e.code) === this.keys.buddy) this.signals.close()
      else this.signals.pick(Number(e.code.slice(-1)) - 1)
      return
    }
    if (e.code === 'Escape') {
      if (performance.now() - this.dismissed < 250) return
      e.preventDefault()
      this.release()
      return
    }
    // macOS never reports keys released while Command is down.
    if (e.metaKey || e.altKey) return this.clear()
    if (this.free && e.target instanceof HTMLElement && e.target.matches('button,input,select') &&
        (e.code.startsWith('Arrow') || ['Enter', 'Space', 'Home', 'End'].includes(e.code))) return
    const code = physical(e.code)
    // A key let go of by clear() stays so until pressed again.
    if (e.repeat && !this.held.has(code)) {
      if (bindings.some((k) => this.keys[k] === code) || code.startsWith('Arrow')) e.preventDefault()
      return
    }
    const action = code === 'F3' || code === 'Backquote' ? 'debug' : bindings.find(k => this.keys[k] === code)
    if (action === 'debug' || (action && pressed(action))) {
      e.preventDefault()
      if (!e.repeat) {
        if (action === 'care' || action === 'use') this.held.add(code)
        this.onAction(action)
      }
    } else if (action || code.startsWith('Arrow') || code.startsWith('Control')) {
      e.preventDefault()
      if (!e.repeat) this.tapped.add(code)
      if (!e.repeat && action === 'fast') this.rushing = !this.rushing
      this.held.add(e.code)
      this.held.add(code)
    }
  }

  private up = (e: KeyboardEvent): void => {
    if (physical(e.code) === this.keys.buddy) this.signals.release(performance.now())
    this.held.delete(e.code)
    if (!e.shiftKey) this.held.delete('ShiftLeft')
  }

  /** Ctrl+W cannot be blocked, so swimming down and forward with Ctrl asks before closing. */
  private guard = (e: BeforeUnloadEvent): void => {
    if (this.active && (this.held.has('ControlLeft') || this.held.has('ControlRight'))) e.preventDefault()
  }

  private move = (e: MouseEvent): void => {
    if (!this.active || (!this.locked && !(e.buttons & 1 && e.target === this.surface))) return
    if (Math.abs(e.movementX) > MAX_JUMP || Math.abs(e.movementY) > MAX_JUMP) return
    if (e.movementX || e.movementY) this.onLook()
    const scale = 0.0021 * this.look.sensitivity
    this.yaw -= e.movementX * scale
    const pitch = this.pitch - e.movementY * scale * (this.look.invert ? -1 : 1)
    this.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, pitch))
  }

  private wheel = (e: WheelEvent): void => {
    e.preventDefault()
    if (this.active) this.onZoom(Math.sign(e.deltaY))
  }
}
