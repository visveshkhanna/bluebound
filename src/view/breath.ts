import { Group, Quaternion, Vector3 } from 'three/webgpu'
import type { Events, Happenings } from '../game/events'
import type { Swimmer } from '../sim/types'
import { Spare } from './spare'
import { BONE } from './character/skeleton'
import type { Frame, Layer, Stage } from './stage'
import type { Bather, Figure } from './water/limbs'

type Person = Readonly<Bather & Partial<Pick<Swimmer, 'activity' | 'gear' | 'vitals' | 'effort' | 'powered'>>>
interface Water extends Pick<Stage, 'bathers' | 'figure' | 'waterAt'> {
  bubbles: Pick<Stage['bubbles'], 'exhale' | 'pop' | 'focus'>
  wakes: Pick<Stage['wakes'], 'touch'>
  spray: Pick<Stage['spray'], 'drop'>
}

interface Air {
  seen: number
  wet: boolean
  scuba: boolean
  deep: boolean
  vented: boolean
  next: number
  cloud: number
  puff: number
  trapped: number
  inhale: boolean
}

/** Air from the animated face and clothes. Limb entry is handled by the splash simulation. */
export class Breath implements Layer {
  readonly object = new Group()
  private readonly spare = new Spare()
  private readonly people = new Map<string, Air>()
  private readonly eyes = new Vector3()
  private readonly angle = new Quaternion()
  private readonly point = new Vector3()
  private readonly jet = new Vector3()
  private seed = 187
  private frame = 0

  constructor(private readonly stage: Water, private readonly events: Events) {
    this.object.add(this.spare.hose)
  }

  private random(): number {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  reset(): void {
    this.people.clear()
  }

  update({ camera, dt, focus }: Pick<Frame, 'camera' | 'dt' | 'focus'>): void {
    const { stage } = this
    stage.bubbles.focus.copy(focus)
    if (dt <= 0) return
    this.spare.hose.visible = false
    this.frame++
    for (const s of stage.bathers) {
      if (s.mode === 'walk' || (s.passage && s.passage.phase !== 'glide' && s.passage.phase !== 'flight')) continue
      const d = camera.position.distanceToSquared(s.position)
      if (d > 22 * 22) continue
      const figure = stage.figure(s.id)
      if (!figure?.posture.turn) continue
      if ((s as Person).vitals?.sharing) {
        const buddy = stage.figure('buddy')
        if (buddy) this.spare.connect(buddy, figure)
      }
      this.follow(s, figure, dt, d < 90 ? 1 : 0.35)
    }
    for (const [id, a] of this.people) if (a.seen < this.frame - 12) this.people.delete(id)
    stage.bubbles.pop(stage.wakes)
  }

  private sound(s: Person, phase: Happenings['regulator']['phase']): void {
    const { x, y, z } = this.point
    this.events.send('regulator', { swimmer: s.id, phase, at: { x, y, z } })
  }

  private follow(s: Person, { root, posture }: Figure, dt: number, detail: number): void {
    const { point, eyes, angle, jet, stage } = this
    const { at, turn } = posture
    angle.fromArray(turn!, BONE.head * 4)
    eyes.fromArray(at, BONE.lids * 3)
    point.set(0, -0.061, -0.046).applyQuaternion(angle).add(eyes).applyMatrix4(root)
    const surface = stage.waterAt(point.x, point.z)
    const depth = surface - point.y
    let a = this.people.get(s.id)
    if (!a) {
      a = { seen: 0, wet: false, scuba: false, next: 0, cloud: 0, puff: 0, deep: false, vented: false, trapped: 0, inhale: false }
      this.people.set(s.id, a)
    }
    a.seen = this.frame
    if (s.powered) {
      for (let n = dt * 64 * detail; n > this.random(); n--) {
        const side = this.random() > 0.5 ? 1 : -1
        point.fromArray(at, (side === 1 ? BONE.handR : BONE.handL) * 3)
        point.x += side * (0.1 + 0.085 * this.random())
        point.z += (this.random() - 0.5) * 0.12
        point.applyMatrix4(root)
        jet.set(side * 0.16, -1, 0).transformDirection(root).multiplyScalar(1.6)
        stage.bubbles.exhale(point.x, point.y, point.z, jet.x, jet.y, jet.z, 0.003 + this.random() * 0.008, surface)
      }
    }
    const tube = s.activity === 'snorkel' || s.gear?.mask === 'snorkel'
    const scuba = s.activity === 'scuba' && (s.vitals?.tank !== 0 || !!s.vitals.sharing)
    if (a.scuba !== scuba) {
      a.scuba = scuba
      a.inhale = false
      a.next = a.cloud = 0
    }
    // On a steep ascent the mouth clears the water before the torso.
    if (tube && s.mode === 'underwater') a.deep = true
    if (tube && s.mode !== 'underwater' && a.deep && !s.vitals?.flooded && depth < 0.28) {
      point.set(-0.103, 0.16, 0.33).applyQuaternion(angle).add(eyes).applyMatrix4(root)
      this.sound(s, 'clear')
      for (let i = 0; i < 32; i++) {
        stage.spray.drop(point.x, Math.max(point.y, surface), point.z, this.random() - 0.5, 1.5 + 2 * this.random(), this.random() - 0.5, 0.001 + 0.003 * this.random())
      }
      stage.wakes.touch(point.x, point.z, 0.085, 0.19, 0.03)
      a.deep = false
    }
    if (depth < -0.012 || (tube && s.mode !== 'underwater' && depth < 0.28)) {
      a.cloud = a.next = 0
      if (!tube) a.deep = false
      a.wet = a.inhale = a.vented = false
      return
    }
    if (depth < 0.018) return
    if (!tube && depth > 0.48) a.deep = true
    if (!a.wet) {
      a.trapped = 1.35
      a.puff = 2.3 + this.random()
      if (!scuba) a.cloud = 0.26
    }
    a.wet = true
    a.next -= dt
    if (scuba && a.next <= 0) {
      a.next = 4 + 2 * this.random()
      a.cloud = 1.65
      a.inhale = true
      this.sound(s, 'out')
    } else if (scuba && a.inhale && a.next < 1.95) {
      a.inhale = false
      this.sound(s, 'in')
    } else if (!scuba && a.deep && depth < 1.05 && s.velocity.y > 0.13 && !a.vented) {
      a.vented = true
      a.cloud = 0.58
    } else if (!scuba && !a.vented && Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z) > 0.22) {
      a.puff -= dt
      if (a.puff <= 0) {
        a.puff = 2.3 + this.random() * 1.1
        a.cloud = 0.2
      }
    }

    const burst = a.cloud > 0
    if (burst || (!scuba && a.next <= 0)) {
      const amount = scuba ? 135 + 78 * Math.sin(a.cloud * 20) : 82
      const count = burst ? amount * dt : 2 + this.random() * 2
      const nose = !scuba && !s.gear?.mask && this.random() < 0.48
      for (let i = Math.floor(count * detail + this.random()); i > 0; i--) {
        const side = this.random() < 0.5 ? -1 : 1
        const size = !scuba && i === 1 ? 0.017 + 0.014 * this.random()
          : 0.003 + (scuba ? 0.038 : burst ? 0.031 : 0.016) * this.random() ** (scuba ? 5 : 2)
        point.set(side * (scuba ? 0.043 : 0.008), nose ? -0.038 : -0.061, scuba ? -0.077 : nose ? -0.063 : -0.046)
          .applyQuaternion(angle).add(eyes).applyMatrix4(root)
        jet.set(side * ((scuba ? 1.25 : 0.08) + this.random() * 0.34), this.random() * 0.5 - 0.18, (scuba ? -0.15 : -0.5) - this.random() * 0.78)
          .applyQuaternion(angle).transformDirection(root).multiplyScalar((scuba ? 1.1 : 0.48) + this.random() * 0.92)
        if (scuba && this.random() < 0.23) {
          // Some exhaust rolls forward off the lip of the regulator.
          jet.x -= 0.91 * Math.sin(s.yaw)
          jet.z -= 0.91 * Math.cos(s.yaw)
          jet.y = Math.max(jet.y, 0.36)
        } else if (!scuba) {
          // Downward jets curl around the cheeks and up on either side of the head.
          const out = 0.76 + this.random() * 0.48
          const ahead = 0.6 + this.random() * 0.45
          jet.x += side * out * Math.cos(s.yaw) - ahead * Math.sin(s.yaw)
          jet.z -= side * out * Math.sin(s.yaw) + ahead * Math.cos(s.yaw)
          jet.y = Math.max(jet.y, -0.46 + this.random() * 0.56)
        }
        jet.addScaledVector(s.velocity, scuba ? 1 : 1.62)
        stage.bubbles.exhale(point.x, point.y, point.z, jet.x, jet.y + 0.29, jet.z, size, surface)
      }
      if (!scuba && !burst) a.next = 0.12 + this.random() * 0.23
    }
    a.cloud -= dt
    if (a.trapped > 0) {
      a.trapped -= dt
      const amount = (0.35 + (s.effort ?? 0)) * a.trapped * 8 * detail * dt
      for (let i = Math.floor(amount + this.random()); i > 0; i--) {
        const hair = this.random() < 0.55
        const bone = hair ? BONE.head : BONE.hips
        const side = this.random() - 0.5
        point.set(side * (hair ? 0.16 : 0.33), hair ? 0.15 : 0.03, hair ? 0.06 : 0.1)
          .applyQuaternion(angle.fromArray(turn!, bone * 4)).add(jet.fromArray(at, bone * 3)).applyMatrix4(root)
        if (point.y < surface) stage.bubbles.exhale(point.x, point.y, point.z, side, 0.16, 0, 0.003 + this.random() * 0.009, surface)
      }
    }
  }
}
