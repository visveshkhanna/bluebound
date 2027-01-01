import type { Activity, Intent, Stroke } from '../sim/types'

export type Action = 'camera' | 'debug' | 'stroke' | 'activity' | 'drone'

export interface LookSettings {
  sensitivity: number
  invert: boolean
}

const ACTIONS: Record<string, Action> = { KeyV: 'camera', Backquote: 'debug', F3: 'debug', KeyQ: 'stroke', KeyE: 'activity', KeyF: 'drone' }
const MOVES = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'KeyG', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyC', 'ControlLeft', 'ControlRight',
])
const MAX_PITCH = 1.5
/** Chrome sometimes reports one huge jump as the pointer locks. */
const MAX_JUMP = 350

/** Keyboard and mouse. Listens only while active, and holds no key it cannot see released. */
export class Controls {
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
  private boardPressed = false
  private active = false
  private locked = false
  private free = false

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
    this.held.clear()
    this.lock()
  }

  stop(): void {
    this.active = false
    this.clear()
    if (this.locked) document.exitPointerLock()
  }

  /** Leaves the pointer visible for on-screen controls. The view then turns by dragging. */
  setFree(on: boolean): void {
    this.free = on
    if (on && this.locked) document.exitPointerLock()
    if (!on && this.active) this.lock()
  }

  read(): Intent {
    const on = (...codes: string[]) => Number(codes.some((c) => this.held.has(c)))
    const board = this.boardPressed || this.held.has('KeyG')
    this.boardPressed = false
    return {
      board,
      dive: this.held.has('KeyC'),
      forward: on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'),
      strafe: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'),
      vertical: on('Space') || -on('KeyC', 'ControlLeft', 'ControlRight'),
      yaw: this.yaw,
      pitch: this.pitch,
      fast: on('ShiftLeft', 'ShiftRight') === 1,
      stroke: this.stroke,
      activity: this.activity,
    }
  }

  private lock(): void {
    if (this.free) return
    // Refused right after Escape and in some embedded views. Dragging still turns the view, and
    // the next click asks again.
    Promise.resolve(this.surface.requestPointerLock()).catch(() => {})
  }

  private release(): void {
    if (!this.active) return
    this.stop()
    this.onRelease()
  }

  private clear = (): void => {
    this.boardPressed = false
    this.held.clear()
  }

  private lockChanged = (): void => {
    const was = this.locked
    this.locked = document.pointerLockElement === this.surface
    if (was && !this.locked && !this.free) this.release()
  }

  private down = (e: KeyboardEvent): void => {
    if (!this.active) return
    if (e.code === 'Escape') {
      e.preventDefault()
      this.release()
      return
    }
    // macOS never reports keys released while Command is down.
    if (e.metaKey || e.altKey) return this.clear()
    if (MOVES.has(e.code)) {
      e.preventDefault()
      if (e.code === 'KeyG' && !e.repeat) this.boardPressed = true
      this.held.add(e.code)
      return
    }
    const action = ACTIONS[e.code]
    if (!action) {
      if (e.ctrlKey) e.preventDefault()
      return
    }
    e.preventDefault()
    if (!e.repeat) this.onAction(action)
  }

  private up = (e: KeyboardEvent): void => {
    this.held.delete(e.code)
  }

  /** Ctrl+W cannot be blocked, so swimming down and forward with Ctrl asks before closing. */
  private guard = (e: BeforeUnloadEvent): void => {
    if (this.active && (this.held.has('ControlLeft') || this.held.has('ControlRight'))) e.preventDefault()
  }

  private move = (e: MouseEvent): void => {
    if (!this.active || (!this.locked && !(e.buttons & 1 && e.target === this.surface))) return
    if (Math.abs(e.movementX) > MAX_JUMP || Math.abs(e.movementY) > MAX_JUMP) return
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
