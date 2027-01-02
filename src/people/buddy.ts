import { AFLOAT } from '../sim/step'
import { TICK, type Activity, type Swimmer, type Vec3, type World } from '../sim/types'
import type { Region } from '../site/site'
import type { Person } from './crowd'
import type { Gesture } from './manner'

const { hypot, min, max, sin, cos, atan2 } = Math
const kit = {
  scuba: { mask: 'mask', tank: 'tank', fins: 'short-fins' },
  snorkel: { mask: 'snorkel', fins: 'short-fins' },
  freedive: { mask: 'mask', fins: 'long-fins' },
}

export function paired(a: Activity): a is keyof typeof kit {
  return a === 'scuba' || a === 'snorkel' || a === 'freedive'
}

export class Buddy {
  order: 'follow' | 'wait' | 'lead' | 'guide' | 'home' | 'help' | 'up' = 'follow'
  touring = false
  goal?: Region
  anchor?: Vec3
  reserve = 1
  private next = 0
  private until = 0
  private warned = ''
  private last = ''
  private sight?: Vec3
  private previous?: Vec3
  private beside = 0

  join(p: Person, s: Swimmer, floor: (x: number, z: number) => number, rescue = false, sea = 0) {
    const b = p.body
    const side = s.yaw - (rescue ? 1.1 : 1.94)
    const x = s.position.x - sin(side) * (rescue ? 1.2 : 2.7)
    const z = s.position.z - cos(side) * (rescue ? 1.2 : 2.7)
    const y = floor(x, z)
    const afloat = sea - y > AFLOAT * b.height
    Object.assign(b.position, { x, z, y: afloat ? max(y + 0.45, s.activity === 'freedive' ? sea - 0.17 : s.position.y) : y })
    Object.assign(b.velocity, { x: 0, y: 0, z: 0 })
    Object.assign(b, { mode: afloat ? b.position.y < sea - 0.4 ? 'underwater' : 'surface' : 'walk',
      prone: Number(afloat), grounded: !afloat, yaw: side + Math.PI, pitch: 0, jacket: 0 })
    Object.assign(b.abilities, { walkSpeed: 1.8, runSpeed: 5, swimSpeed: 1.7 })
    Object.assign(p.intent, { yaw: b.yaw, forward: 0, strafe: 0, vertical: 0, fast: false })
    p.away = false
    p.act = rescue ? 'knees' : 'stand'
    p.gesture = undefined
    this.order = 'follow'
    this.next = this.until = this.beside = 0
    this.warned = this.last = ''
  }

  rescue(p: Person, s: Swimmer, time: number, floor: (x: number, z: number) => number, sea = 0) {
    this.join(p, s, floor, true, sea)
    this.beside = time + 6
    p.body.gear = undefined
    p.gaze = s.position
    this.reserve = 1
  }

  signal(p: Person, gesture: Gesture, time: number, gaze: Vec3) {
    p.gesture = gesture
    p.since = time
    this.until = time + 2.8
    this.sight = gaze
  }

  think(p: Person, s: Swimmer, world: World, visibility: number, floor: (x: number, z: number) => number, problem: boolean, unlimited = false) {
    const { time, tide: sea = 0 } = world
    const v = s.vitals!
    const b = p.body, a = s.position, at = b.position, i = p.intent
    const moved = this.previous && hypot(a.x - this.previous.x, a.z - this.previous.z) > 12
    this.previous ??= { ...a }
    Object.assign(this.previous, a)
    const shared = v.sharing
    v.sharing = false
    if (v.resting || time < this.beside) return
    if (!paired(s.activity) || s.passage) {
      p.away = true
      return
    }
    if (p.away || moved) this.join(p, s, floor, false, sea)
    p.act = 'stand'
    const scuba = s.activity === 'scuba'
    b.gear = kit[s.activity]
    i.activity = s.activity
    const gap = hypot(at.x - a.x, at.z - a.z)
    const distance = hypot(gap, at.y - a.y)
    const empty = scuba && v.tank === 0 && s.mode === 'underwater'
    const help = !!v.out || problem || empty || this.order === 'help'
    const watch = s.activity === 'freedive' && !v.out && !problem
    if (watch && s.mode === 'underwater' && b.mode === 'surface') p.act = 'snorkel'
    if (s.mode === 'walk' || unlimited) this.reserve = 1
    if (!unlimited && scuba && b.mode === 'underwater') {
      const requested = this.order === 'help' && (v.tank ?? 1) < 0.21 && s.mode === 'underwater'
      v.sharing = (empty || requested) && distance < 2.3 && this.reserve > 0
      this.reserve = max(0, this.reserve - TICK * (1 + max(0, sea - at.y) / 10) * (v.sharing ? 34 : 13) / 144000)
    }
    const low = scuba ? min(v.tank ?? 1, this.reserve) < 0.21 : v.air < v.airFull * 0.35
    const alert = help ? 'problem' : low ? scuba ? 'low' : 'up' : (v.narcosis ?? 0) > 0.32 ? 'up' : ''
    let message = ''
    if (alert && this.warned !== alert) {
      this.signal(p, alert, time, a)
      message = alert === 'low' ? 'Low air. Let’s go up' : alert === 'up' ? 'Time to go up' : 'Problem. I’m coming over'
    }
    this.warned = alert
    if (v.sharing && !shared) message = 'Take my spare regulator'
    if (time >= this.until) p.gesture = undefined
    if (!this.touring && !help && !low && time >= this.next && !p.gesture && distance < visibility) {
      this.next = time + 8
      let near = min(visibility, 16)
      let animal
      for (const id in world.creatures) {
        const c = world.creatures[id]!
        const d = hypot(c.position.x - at.x, c.position.z - at.z, c.position.y - at.y)
        if (d < near && id !== this.last && c.mood !== 'charge') {
          animal = c
          near = d
        }
      }
      if (animal && b.prone > 0.5) {
        this.last = animal.id
        this.signal(p, 'point', time, animal.position)
        message = 'Look · ' + animal.species
        this.next += 22
      } else if (!this.until || time > this.until + 45) {
        this.signal(p, 'ok', time, a)
        message = 'OK?'
      }
    }
    let x = a.x + 1.55 * cos(s.yaw) - 2.2 * sin(s.yaw)
    let z = a.z - 1.55 * sin(s.yaw) - 2.2 * cos(s.yaw)
    let y = a.y
    if (help) {
      x = a.x + 1.1 * cos(s.yaw)
      z = a.z - 1.1 * sin(s.yaw)
    } else if (this.order === 'wait' && this.anchor) {
      ;({ x, y, z } = this.anchor)
    } else if ((this.order === 'lead' || this.order === 'guide' || this.order === 'home') && this.anchor) {
      const dx = this.anchor.x - a.x, dz = this.anchor.z - a.z
      const far = hypot(dx, dz)
      const lead = min(4, visibility * 0.45, far) / max(0.1, far)
      x = a.x + lead * dx
      z = a.z + lead * dz
      if (this.order === 'guide') {
        y = this.anchor.y
        x += 1.15 * dz / max(1, far)
        z -= 1.15 * dx / max(1, far)
      } else if (far < 3) {
        message = this.order === 'home' ? 'Back where we began' : 'Here we are'
        this.order = 'follow'
      }
    }
    if (this.order === 'follow' && !help && gap > min(5, visibility * 0.7)) {
      x = a.x
      z = a.z
    }
    if (watch || this.order === 'up') y = sea - 0.15
    const dx = x - at.x, dz = z - at.z, dy = y - at.y
    const way = hypot(dx, dz)
    const face = p.gesture && this.sight ? this.sight : a
    p.gaze = face
    const stop = way < (help ? 0.35 : 0.7)
    const moving = hypot(s.velocity.x, s.velocity.z) > 0.3
    const alongside = v.sharing && way < 0.85
    if (this.touring && !help) {
      const hold = this.order === 'wait'
      const yaw = hold || stop ? atan2(at.x - a.x, at.z - a.z) : atan2(-dx, -dz)
      i.yaw = yaw
      i.pitch = 0
      i.forward = hold || stop ? max(-1, min(1, -dx * sin(yaw) - dz * cos(yaw))) : min(1, way * 0.75)
      i.strafe = hold || stop ? max(-1, min(1, dx * cos(yaw) - dz * sin(yaw))) : 0
      i.fast = !hold && way > 1.8
      i.vertical = !scuba || y > -0.4 ? Number(b.mode === 'underwater') :
        Math.abs(dy) < 0.1 ? 0 : max(-0.78, min(i.fast ? 0.24 : 1, dy * 2.5))
      b.abilities.fastSwimSpeed = max(2.6, hypot(s.velocity.x, s.velocity.z) + 0.55)
      return message
    }
    const target = alongside || (stop && moving && this.order === 'follow' && !help) ? s.yaw :
      stop ? atan2(at.x - face.x, at.z - face.z) : atan2(-dx, -dz)
    const turn = atan2(sin(target - i.yaw), cos(target - i.yaw))
    i.yaw += max(-3.8 * TICK, min(3.8 * TICK, turn))
    i.forward = stop ? 0 : min(1, way * 0.62)
    i.strafe = 0
    if (alongside) {
      i.forward = max(-1, min(1, -dx * sin(s.yaw) - dz * cos(s.yaw)))
      i.strafe = max(-1, min(1, dx * cos(s.yaw) - dz * sin(s.yaw)))
    }
    if (!alongside) i.forward *= max(0, cos(turn))
    i.fast = way > (this.order === 'guide' ? 1.4 : 3) || help || Math.abs(dy) > 0.7
    i.pitch = watch ? 0 : max(-0.65, min(0.65, dy * 0.6))
    i.vertical = watch || s.mode !== 'underwater' ? b.mode === 'underwater' ? 1 : 0 :
      Math.abs(dy) < 0.14 ? 0 : max(-1, min(1, dy * 1.8))
    if (scuba && i.vertical) i.pitch = 0
    b.abilities.fastSwimSpeed = max(2.6, hypot(s.velocity.x, s.velocity.z) + 0.55)
    return message
  }
}
