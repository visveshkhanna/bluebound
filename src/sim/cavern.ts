import type { Caves } from '../site/caves'
import type { Demand } from '../ui/settings'
import { TICK, type Intent, type Swimmer, type Vec3 } from './types'

const { min, max, hypot, atan2 } = Math
/** Metres ahead along the line that a guide makes for. */
const LEAD = 2.6
/** Metres a second that someone calm swims out at. */
const PACE = 0.75
/** Share of a full tank that a minute at the surface takes, about. */
const SIP = 0.011
/** Metres over the floor within which a kick lifts silt. */
const LOW = 0.75
/** Seconds that silt takes to settle where no water moves. */
const SETTLE = 70
/** Metres past the sign at which someone without what it asks for is led back. */
const PAST = 7

export type Notice = 'in' | 'sign' | 'lamp' | 'turn' | 'roof' | 'silt' | 'led' | 'rising' | 'out' | undefined

/** Someone's visit to a cave with no way up: how far in, whose air lasts, how clear the water is, and the help that leads them out. */
export class Caving {
  inside = false
  cave = 0
  /** Metres along the line from open water. */
  along = 0
  /** Metres of it back to where the water above is open. */
  out = 0
  /** Silt in the water, 0 to 1. */
  silt = 0
  /** Share of a full tank at which to turn round: a third for the way in, a third for the way out, a third to spare. */
  turnAt = 0
  /** Being led out by the hand. */
  led: 'line' | 'rise' | undefined
  readonly aim: Vec3 = { x: 0, y: 0, z: 0 }
  private turned = false
  private signed = false
  private dusted = false
  private pressed = 0
  private last = { x: 0, z: 0 }

  constructor(private readonly caves: Caves) {}

  /** What a visit needs to be taken up again. */
  get kept() {
    const { inside, cave, silt, turnAt, led = '', turned, signed, dusted } = this
    return { inside, cave, silt, turnAt, led: led as string, turned, signed, dusted }
  }

  resume({ led, cave, ...kept }: Caving['kept'], { x, z }: Vec3): void {
    Object.assign(this, kept)
    this.cave = this.caves.mouths[cave] === undefined ? 0 : cave
    this.led = led === 'line' || led === 'rise' ? led : undefined
    this.last = { x, z }
  }

  /** How far along each line the sign stands. */
  signAt(cave: number): number {
    return this.caves.signs[cave] ?? Infinity
  }

  /** Asks to be led out. */
  call(): boolean {
    if (!this.inside) return false
    this.led ??= 'line'
    return true
  }

  /** Once per fixed step. `lamp` is whether a torch is lit. Says what is new. */
  step(s: Swimmer, lamp: boolean, demand: Demand, flow: number, vertical: number): Notice {
    const { caves } = this
    const { x, y, z } = s.position
    const was = this.inside
    const at = s.mode === 'underwater' && caves.holds(x, y, z) ? caves.section(x, z) : undefined
    const under = !!at && at.along > caves.mouths[at.cave]!
    this.inside = under
    const moved = was ? hypot(x - this.last.x, z - this.last.z) : 0
    this.last.x = x
    this.last.z = z
    this.silt = max(0, this.silt - TICK * (1 / SETTLE + flow / 9) - moved / 30)
    if (!under) {
      if (!was) return this.led === 'line' ? this.surface(s) : this.rise(s)
      this.pressed = 0
      if (this.led) return this.surface(s)
      return 'out'
    }
    this.cave = at.cave
    this.along = at.along
    this.out = at.along - caves.mouths[at.cave]!
    const tank = s.activity === 'scuba' ? s.vitals?.tank : undefined
    if (!was) {
      this.turned = this.signed = this.dusted = false
      this.turnAt = ((tank ?? 1) * 2) / 3
      if (!this.led) return 'in'
    }
    // A flutter kick blows down on the floor. A frog kick pushes back along it.
    const kick = s.effort > 0.25 && y - at.floor < LOW ? s.effort * (s.stroke === 'breaststroke' ? 0.12 : 1) : 0
    this.silt = min(1, this.silt + TICK * kick * 0.22)
    if (this.led) {
      this.led = 'line'
      return undefined
    }
    if (demand > 1 && this.short(s, tank)) return this.lead()
    const past = at.along - this.signAt(at.cave)
    const ready = tank !== undefined && lamp
    if (past > PAST && !ready && demand > 1) return this.lead()
    if (past > -3 && !this.signed) {
      this.signed = true
      return ready ? 'sign' : 'lamp'
    }
    if (past < -6) this.signed = false
    if (tank !== undefined && !this.turned && tank <= this.turnAt && demand > 1) {
      this.turned = true
      return 'turn'
    }
    this.pressed = vertical > 0.5 && at.roof - y < 1.3 ? this.pressed + TICK : 0
    if (this.pressed > 1.2) {
      this.pressed = -8
      return 'roof'
    }
    if (this.silt > 0.55 && !this.dusted) {
      this.dusted = true
      return 'silt'
    }
    return undefined
  }

  /** What to do while being led: along the line, and then slowly up. */
  steer(s: Swimmer, input: Intent): Intent {
    if (!this.led) return input
    const { aim } = this
    const { x, y, z } = s.position
    if (this.led === 'rise') {
      // Over the middle of the mouth there is nothing but water above.
      const mouth = this.caves.spot(this.cave, 0)
      const dx = mouth.x - x, dz = mouth.z - z
      const away = hypot(dx, dz)
      return { ...input, forward: y > -3 || away < 0.6 ? 0 : min(1, away / 2), strafe: 0, vertical: 1, yaw: away > 0.6 ? atan2(-dx, -dz) : input.yaw, pitch: 0, fast: false, dive: false }
    }
    const spot = this.caves.spot(this.cave, max(0, this.along - LEAD))
    Object.assign(aim, { x: spot.x, y: spot.floor + 0.45 * (spot.roof - spot.floor), z: spot.z })
    const dx = aim.x - x, dz = aim.z - z, dy = aim.y - y
    return { ...input, forward: 1, strafe: 0, vertical: 0, yaw: atan2(-dx, -dz), pitch: atan2(dy, hypot(dx, dz)), fast: true, dive: false }
  }

  private lead(): Notice {
    this.led = 'line'
    return 'led'
  }

  private surface(s: Swimmer): Notice {
    this.led = 'rise'
    return this.rise(s) ?? 'rising'
  }

  private rise(s: Swimmer): Notice {
    if (this.led !== 'rise' || s.mode === 'underwater') return undefined
    this.led = undefined
    return 'out'
  }

  /** Whether the air will not last to open water and up, with some to spare. */
  private short(s: Swimmer, tank: number | undefined): boolean {
    const { y } = s.position
    const mouth = this.caves.spot(this.cave, this.caves.mouths[this.cave]!)
    const seconds = this.out / PACE
    const deep = max(0, -y)
    const rise = max(0, -mouth.floor)
    if (tank !== undefined && tank > 0) return tank < 0.05 + ((seconds + rise / 0.15) / 60) * SIP * (1 + deep / 10) * 1.6
    const v = s.vitals
    return !!v && !v.sharing && v.air < 5 + (seconds + rise / 0.8) * 1.45
  }
}
