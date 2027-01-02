type Permission = 'granted' | 'denied' | 'default'
type Asking = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<Permission> }
/** What became of a wish to look by tilting. */
export type Tilted = 'on' | 'denied' | 'missing'

const { sin, cos, asin, atan2, PI, abs } = Math
const RADIANS = PI / 180
/** Turned faster than this from one reading to the next, in radians, it is a jump of the sensor. */
const JUMP = 0.6

/** Which way the back of the device looks, in radians left and up. Angles as browsers give them, in degrees. */
export function facing(alpha: number, beta: number, gamma: number): { yaw: number; pitch: number } {
  const [a, b, g] = [alpha * RADIANS, beta * RADIANS, gamma * RADIANS]
  // The screen's inward normal, in a world where x is east, y north and z up.
  const east = -(cos(a) * sin(g) + sin(a) * sin(b) * cos(g))
  const north = -(sin(a) * sin(g) - cos(a) * sin(b) * cos(g))
  const up = -cos(b) * cos(g)
  return { yaw: atan2(-east, north), pitch: asin(Math.min(1, Math.max(-1, up))) }
}

/** Looks round as a phone or tablet is turned. Only changes count, so that it can be held in any way. */
export class Tilt {
  /** Seen from the last reading on, until taken. */
  private owed = { yaw: 0, pitch: 0 }
  private last: { yaw: number; pitch: number } | undefined
  private allowed = false
  private listening = false
  private asking: Promise<Tilted> | undefined
  private heard: (() => void) | undefined

  constructor(private readonly page: Pick<Window, 'addEventListener' | 'removeEventListener'> & { DeviceOrientationEvent?: Asking } = window as never) {}

  get possible(): boolean {
    return !!this.page.DeviceOrientationEvent
  }

  get on(): boolean {
    return this.allowed && this.listening
  }

  /** Has to follow a tap, or Safari will not ask. Waits for a first reading, which tells whether there is a sensor at all. */
  start(): Promise<Tilted> {
    if (this.on) return Promise.resolve('on')
    return (this.asking ??= this.ask().finally(() => (this.asking = undefined)))
  }

  private async ask(): Promise<Tilted> {
    const sensor = this.page.DeviceOrientationEvent
    if (!sensor) return 'missing'
    try {
      if (sensor.requestPermission && (await sensor.requestPermission()) !== 'granted') return 'denied'
    } catch {
      return 'denied'
    }
    this.page.addEventListener('deviceorientation', this.read)
    this.listening = true
    const found = await new Promise<boolean>((done) => {
      const late = setTimeout(() => done(false), 1500)
      this.heard = () => {
        clearTimeout(late)
        done(true)
      }
    })
    this.heard = undefined
    this.allowed = found
    if (!found) this.stop()
    return found ? 'on' : 'missing'
  }

  stop(): void {
    this.page.removeEventListener('deviceorientation', this.read)
    this.listening = this.allowed = false
    this.rest()
  }

  /** Forgets how it was held, as while the game waits. */
  rest(): void {
    this.last = undefined
    this.owed.yaw = this.owed.pitch = 0
  }

  /** How far to turn the view in this frame. Spread over a few, as the readings tremble. */
  take(seconds: number): { yaw: number; pitch: number } {
    const share = 1 - Math.exp(-22 * seconds)
    const { owed } = this
    const yaw = owed.yaw * share
    const pitch = owed.pitch * share
    owed.yaw -= yaw
    owed.pitch -= pitch
    return { yaw, pitch }
  }

  private read = (e: DeviceOrientationEvent): void => {
    const { alpha, beta, gamma } = e
    // Computers without a sensor send one empty reading.
    if (beta === null || gamma === null) return
    this.heard?.()
    const now = facing(alpha ?? 0, beta, gamma)
    const { last } = this
    this.last = now
    // Looking straight up or down, left and right mean nothing.
    if (!last) return
    const turned = atan2(sin(now.yaw - last.yaw), cos(now.yaw - last.yaw))
    const steep = abs(now.pitch) > 1.45 || abs(last.pitch) > 1.45
    if (abs(turned) < JUMP && !steep) this.owed.yaw += turned
    if (abs(now.pitch - last.pitch) < JUMP) this.owed.pitch += now.pitch - last.pitch
  }
}
