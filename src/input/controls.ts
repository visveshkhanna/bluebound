import { device, type Hands } from './device'
import { bindings, defaults, physical, pressed, sustained, type Binding, type Keys, type Press } from './keys'
import { Signals } from './signals'
import type { Activity, Intent, Stroke } from '../sim/types'

export type Action = Press | 'debug'

export interface LookSettings {
  sensitivity: number
  invert: boolean
  /** Whether one press keeps running or swimming fast, until the next one or until stopping. */
  sprint?: 'hold' | 'toggle'
  /** The same for rising and diving while under way in the water. */
  holds?: 'hold' | 'toggle'
  hands?: Hands
}

const MAX_PITCH = 1.5
const whole = (n: number) => Math.min(1, Math.max(-1, n))
/** Chrome sometimes reports one huge jump as the pointer locks. */
const MAX_JUMP = 350

/**
 * The one place where the player's wishes come together. Keyboard and mouse are read here. Controllers
 * and fingers say what they do in the same words: `hold`, `press`, `lean` and `turn`. Listens only
 * while active, and holds no key it cannot see released.
 */
export class Controls {
  inputCount = 0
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
  private dragged = false
  private locked = false
  private free = false
  private rushing = false
  /** Held down by something other than a key. */
  private readonly grasped = new Set<Binding>()
  /** Started with one press, until the next. */
  private readonly latched = new Set<Binding>()
  private readonly stick = { x: 0, y: 0 }
  /** How often the way forward and the faster way were asked for, which are pulls and kicks for who times them. */
  private readonly beats = { pulls: 0, kicks: 0 }
  private steady = false
  private glide = { yaw: 0, pitch: 0 }
  /** Whether one press may keep the swimmer rising or diving. Set by whoever knows where the swimmer is. */
  lasting: { rise: boolean; dive: boolean } = { rise: false, dive: false }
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
    surface.addEventListener('pointerdown', () => { if (this.active) this.inputCount++ })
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

  /** Whether the player already has a way to turn the view. */
  get captured(): boolean {
    return this.dragged || this.locked || this.free || this.loose
  }

  /** Played without the mouse, or with a pointer that has to stay in sight. */
  private get loose(): boolean {
    return device.now !== 'keys' || this.look.hands === 'mouse'
  }

  /** Whether it is being done: held down, or kept going by an earlier press. */
  holding(key: Binding): boolean {
    return this.held.has(this.keys[key]) || this.grasped.has(key) || this.latched.has(key) ||
      (key === 'fast' && this.lastsFast && this.rushing) || (key === 'auto' && this.steady)
  }

  /** Takes hold of something, or lets go of it. */
  hold(key: Binding, on: boolean): void {
    if (!on) {
      if (key === 'buddy') this.signals.release(performance.now())
      return void this.grasped.delete(key)
    }
    if (!this.active) return
    this.inputCount++
    this.began(key)
    if (this.latches(key)) return
    this.grasped.add(key)
    this.tapped.add(this.keys[key])
  }

  press(action: Press): void {
    if (!this.active) return
    this.inputCount++
    if (action === 'auto') this.steady = !this.steady
    this.onAction(action)
  }

  /** No longer moves on by itself. */
  halt(): void {
    this.steady = false
  }

  /** Right and forward, each from -1 to 1. */
  lean(x: number, y: number): void {
    if (!this.active) x = y = 0
    if (Math.abs(y) > 0.6 && Math.abs(this.stick.y) <= 0.6) {
      this.steady = false
      if (y > 0) this.beats.pulls++
    }
    this.stick.x = x
    this.stick.y = y
  }

  /** Turns the view, in radians to the left and up. */
  turn(left: number, up: number): void {
    if (!this.active) return
    if (left || up) { this.inputCount++; this.onLook() }
    this.yaw += left
    this.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, this.pitch + up))
  }

  /** Leaves the game for the pause screen, as Escape does. */
  leave(): void {
    this.release()
  }

  /** Turns the view by the keys for it. Call once a frame. */
  glance(seconds: number): void {
    const { glide } = this
    const on = (key: Binding) => Number(this.held.has(this.keys[key]) || this.grasped.has(key))
    const ease = 1 - Math.exp(-9 * seconds)
    glide.yaw += (on('lookLeft') - on('lookRight') - glide.yaw) * ease
    glide.pitch += (on('lookUp') - on('lookDown') - glide.pitch) * ease
    if (Math.abs(glide.yaw) + Math.abs(glide.pitch) < 0.01) return
    const pace = seconds * this.look.sensitivity
    this.turn(glide.yaw * 1.9 * pace, glide.pitch * 1.2 * pace)
  }

  /** Lets go of what one press has kept going, once it has done its work. */
  settle(): void {
    if (!this.lasting.rise) this.latched.delete('rise')
    if (!this.lasting.dive) this.latched.delete('dive')
  }

  private get lastsFast(): boolean {
    return this.look.sprint === 'toggle' || this.handed || device.now === 'touch'
  }

  private get handed(): boolean {
    return !!this.look.hands && this.look.hands !== 'both'
  }

  private latches(key: Binding): boolean {
    return (this.look.holds === 'toggle' || this.handed) && (key === 'rise' || key === 'dive') && this.lasting[key]
  }

  private began(key: Binding): void {
    if (key === 'forward') this.beats.pulls++
    if (key === 'fast') {
      this.beats.kicks++
      this.rushing = !this.rushing
    }
    if (key === 'forward' || key === 'back') this.steady = false
    if (key !== 'rise' && key !== 'dive') return
    const on = this.latches(key) && !this.latched.has(key)
    this.latched.clear()
    if (on) this.latched.add(key)
  }

  read(): Intent {
    const on = (key: keyof Keys, arrow = '') => Number(this.grasped.has(key) || this.latched.has(key) || this.held.has(this.keys[key]) || this.tapped.has(this.keys[key]) ||
      (arrow && !Object.values(this.keys).includes(arrow) && this.held.has(arrow)))
    const intent: Intent = {
      board: !!on('boat'),
      care: !!on('care'),
      dive: !!on('dive'),
      forward: whole(on('forward', 'ArrowUp') - on('back', 'ArrowDown') + this.stick.y + Number(this.steady)),
      strafe: whole(on('right', 'ArrowRight') - on('left', 'ArrowLeft') + this.stick.x),
      vertical: on('rise') - Number(on('dive') || this.held.has('ControlLeft') || this.held.has('ControlRight')),
      yaw: this.yaw,
      pitch: this.pitch,
      fast: this.lastsFast ? this.rushing : !!on('fast'),
      stroke: this.stroke,
      activity: this.activity,
      ...this.beats,
    }
    this.tapped.clear()
    if (!intent.forward && !intent.strafe && !intent.vertical) this.rushing = false
    return intent
  }

  private lock(): void {
    if (this.free || this.loose) return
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
    this.rushing = this.steady = false
    this.grasped.clear()
    this.latched.clear()
    this.stick.x = this.stick.y = this.glide.yaw = this.glide.pitch = 0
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
    this.inputCount++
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
    if (this.free && e.target instanceof HTMLElement && e.target.matches('select')) return
    if (this.free && e.target instanceof HTMLElement && e.target.matches('button,input') &&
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
      if (e.repeat) return
      if (action === 'debug') return this.onAction(action)
      if (sustained(action)) this.held.add(code)
      this.press(action)
    } else if (action || code.startsWith('Arrow') || code.startsWith('Control')) {
      e.preventDefault()
      if (!e.repeat && action) this.began(action)
      if (code === 'ArrowUp' || code === 'ArrowDown') this.steady = false
      if (code === 'ArrowUp' && !action && !e.repeat) this.beats.pulls++
      if (action && this.latches(action)) return
      if (!e.repeat) this.tapped.add(code)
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
    if (e.movementX || e.movementY) {
      this.inputCount++
      if (!this.locked && !this.free) this.dragged = true
      this.onLook()
    }
    const scale = 0.0021 * this.look.sensitivity
    this.yaw -= e.movementX * scale
    const pitch = this.pitch - e.movementY * scale * (this.look.invert ? -1 : 1)
    this.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, pitch))
  }

  private wheel = (e: WheelEvent): void => {
    e.preventDefault()
    if (this.active) this.inputCount++
    if (this.active) this.onZoom(Math.sign(e.deltaY))
  }
}
