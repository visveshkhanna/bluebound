import { PAD_BUTTONS, type PadButton } from './actions'
import type { PadNames } from './keys'

export interface Stick {
  x: number
  y: number
}

export interface PadEvents {
  /** Buttons that went down and came up since the last look. */
  down(button: PadButton): void
  up(button: PadButton): void
  /** Both sticks, right and up positive, past their dead zones. Called on every look while a controller is there. */
  sticks(left: Readonly<Stick>, right: Readonly<Stick>, seconds: number): void
  /** Something was touched on purpose. */
  used(names: PadNames): void
  lost(): void
}

/** Leaves out the middle, where a worn stick never quite rests, and the rim that some never reach. */
export function shape(x: number, y: number, dead: number, curve: number, out: Stick): Stick {
  const far = Math.hypot(x, y)
  const t = Math.min(1, Math.max(0, (far - dead) / (0.95 - dead)))
  const scale = far > 0 ? t ** curve / far : 0
  out.x = x * scale
  out.y = y * scale
  return out
}

export function namesFor(id: string): PadNames {
  if (/054c|playstation|dualshock|dualsense|^wireless controller/i.test(id)) return 'playstation'
  return /057e|nintendo|switch|joy-?con|pro controller/i.test(id) ? 'nintendo' : 'xbox'
}

type Reading = Pick<Gamepad, 'id' | 'index' | 'mapping' | 'axes' | 'buttons' | 'connected'>
const PRESSED = 0.4
/** Where the buttons of Sony controllers are when a browser passes them on as they come. */
const SONY: readonly number[] = [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11]

/** The buttons of one controller in the standard order, and its two sticks. */
export function readPad(pad: Reading, out: { buttons: boolean[]; axes: number[] }): void {
  const raw = pad.mapping !== 'standard' && namesFor(pad.id) === 'playstation' && pad.axes.length >= 6
  const held = (i: number) => !!pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > PRESSED)
  for (let i = 0; i < PAD_BUTTONS.length; i++) out.buttons[i] = held(raw && i < 12 ? SONY[i]! : i)
  const axis = (i: number) => pad.axes[i] ?? 0
  out.axes[0] = axis(0)
  out.axes[1] = axis(1)
  out.axes[2] = axis(2)
  out.axes[3] = axis(raw ? 5 : 3)
  // Without a standard mapping the D-pad is often an axis, in eighths of a turn from straight up. At rest it is past 1.
  if (pad.mapping === 'standard' || pad.axes.length < 10) return
  const hat = axis(9)
  const eighth = Math.round((hat + 1) * 3.5)
  const on = hat >= -1.01 && hat <= 1.01
  if (raw) for (let i = 12; i < 16; i++) out.buttons[i] = false
  if (!on) return
  out.buttons[12] ||= eighth === 7 || eighth <= 1
  out.buttons[15] ||= eighth >= 1 && eighth <= 3
  out.buttons[13] ||= eighth >= 3 && eighth <= 5
  out.buttons[14] ||= eighth >= 5 && eighth <= 7
}

/** Looks at whichever controller was touched last, for as long as one is plugged in. */
export class Pads {
  private readonly last = new Map<number, boolean[]>()
  private readonly now = { buttons: [] as boolean[], axes: [0, 0, 0, 0] }
  private readonly left: Stick = { x: 0, y: 0 }
  private readonly right: Stick = { x: 0, y: 0 }
  private current = -1
  private time = 0
  private running = false

  constructor(private readonly settings: { deadZone: number }, private readonly events: PadEvents) {
    window.addEventListener('gamepadconnected', () => this.run())
    window.addEventListener('gamepaddisconnected', () => this.run())
    if (this.all().length) this.run()
  }

  get there(): boolean {
    return this.running
  }

  private all(): Gamepad[] {
    try {
      return [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p?.connected)
    } catch {
      // Embedded pages may not be allowed to look.
      return []
    }
  }

  private run(): void {
    if (this.running) return
    this.running = true
    this.time = performance.now()
    requestAnimationFrame(this.look)
  }

  private look = (now: number): void => {
    const pads = this.all()
    const seconds = Math.min(0.1, Math.max(0, (now - this.time) / 1000))
    this.time = now
    for (const index of this.last.keys()) if (!pads.some((p) => p.index === index)) {
      this.last.delete(index)
      if (index !== this.current) continue
      this.current = -1
      this.events.lost()
    }
    for (const pad of pads) this.read(pad, seconds)
    this.running = pads.length > 0
    if (this.running) requestAnimationFrame(this.look)
  }

  private read(pad: Gamepad, seconds: number): void {
    const { now, events, left, right } = this
    readPad(pad, now)
    let was = this.last.get(pad.index)
    if (!was) this.last.set(pad.index, (was = now.buttons.map(() => false)))
    const moved = Math.max(...now.axes.map(Math.abs)) > 0.5
    const pressed = now.buttons.some((on, i) => on && !was[i])
    if (moved || pressed) {
      if (this.current !== pad.index && this.current >= 0) this.release()
      this.current = pad.index
      events.used(namesFor(pad.id))
    }
    if (pad.index !== this.current) return
    PAD_BUTTONS.forEach((button, i) => {
      const on = now.buttons[i]!
      if (on === was[i]) return
      was[i] = on
      if (on) events.down(button)
      else events.up(button)
    })
    const { deadZone } = this.settings
    shape(now.axes[0]!, -now.axes[1]!, deadZone, 1.2, left)
    shape(now.axes[2]!, -now.axes[3]!, deadZone, 2, right)
    events.sticks(left, right, seconds)
  }

  /** Lets go of everything on the controller that was put down for another. */
  private release(): void {
    this.last.get(this.current)?.forEach((on, i, all) => {
      if (!on) return
      all[i] = false
      this.events.up(PAD_BUTTONS[i]!)
    })
  }

  /** `strong` and `weak` from 0 to 1. */
  shake(strong: number, weak: number, ms: number): void {
    const pad = this.all().find((p) => p.index === this.current)
    const motor = pad?.vibrationActuator
    void motor?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {})
  }
}

/** A direction that is held down in a menu: once at once, then again and again after a wait. */
export class Repeat {
  private way = ''
  private next = 0

  /** Returns the direction whenever it counts. */
  take(way: string, now: number): string {
    if (way !== this.way) {
      this.way = way
      this.next = now + 380
      return way
    }
    if (!way || now < this.next) return ''
    this.next = now + 85
    return way
  }
}
