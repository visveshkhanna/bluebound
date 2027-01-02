import { Euler, Matrix4, Quaternion, Vector3, Vector4 } from 'three/webgpu'
import type { Swimmer } from '../../sim/types'
import { boardOf, popTime, type Surfing } from '../../sim/surf'
import { deckAt, halfWidth, type Carried } from '../boards'
import { facing, glide, idle } from './clips'
import { createPose, mixPose, type Pose } from './pose'
import type { Build, Posture } from './posture'
import type { Floor, Rig } from './rig'
import { BONE } from './skeleton'

const { PI, min, max, sin, cos, abs, exp } = Math
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
/** Lengths of the limbs that poses are written for. */
const ARM = 0.545
const LEG = 0.84
/** Height of the wrist over what the palm lies on. */
const PALM = 0.035
/** From the middle of the chest to what it lies on. */
const CHEST = 0.118

const ramp = (from: number, to: number, v: number) => {
  const t = min(1, max(0, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** A pose whose body, hands and feet are placed on a board: x to the right, y up off the deck, -z to the nose. */
export class Key {
  readonly pose: Pose = createPose()
  readonly at = new Vector3()
  readonly turn = new Quaternion()
  /** Where the wrists and ankles are held, and how firmly: right hand, left hand, right foot, left foot. */
  readonly pins = [new Vector4(), new Vector4(), new Vector4(), new Vector4()] as const

  start(time: number): void {
    idle(this.pose, time)
    for (const p of this.pins) p.set(0, 0, 0, 0)
  }

  copy(from: Key): void {
    mixPose(this.pose, from.pose, 1)
    this.at.copy(from.at)
    this.turn.copy(from.turn)
    this.pins.forEach((p, i) => p.copy(from.pins[i]!))
  }

  mix(to: Key, t: number): void {
    if (t <= 0) return
    mixPose(this.pose, to.pose, t)
    this.at.lerp(to.at, t)
    this.turn.slerp(to.turn, t)
    this.pins.forEach((p, i) => {
      const q = to.pins[i]!
      const w = p.w + (q.w - p.w) * t
      // A hand that is only held in one of the two stays there while it lets go.
      if (p.w < 1e-3) p.copy(q)
      else if (q.w > 1e-3) p.lerp(q, t)
      p.w = w
    })
  }
}

const spot = new Vector3()
const q = new Quaternion()
const inverse = new Matrix4()

/** Moves the hands and feet of `pose` to where `key` pins them on something that lies at `place`. */
export function reachPins(key: Key, weight: number, place: Matrix4, build: Build, pose: Pose, out: Posture, root: Matrix4, again: boolean): boolean {
  let any = false
  inverse.copy(root).invert().multiply(place)
  key.pins.forEach((p, i) => {
    const w = p.w * weight
    if (w < 1e-3) return
    any = true
    const foot = i > 1
    const limb = i % 2 ? pose.left : pose.right
    const out_ = i % 2 ? -1 : 1
    const parent = foot ? BONE.hips : BONE.chest
    const joint = foot ? (i % 2 ? BONE.thighL : BONE.thighR) : i % 2 ? BONE.armL : BONE.armR
    const end = foot ? (i % 2 ? BONE.footL : BONE.footR) : i % 2 ? BONE.handL : BONE.handR
    const scale = foot ? (build.leg[0] + build.leg[1]) / LEG : (build.arm[0] + build.arm[1]) / ARM
    spot.set(p.x, p.y, p.z).applyMatrix4(inverse)
    const base = again ? end : parent
    spot.x -= out.at[base * 3]!
    spot.y -= out.at[base * 3 + 1]!
    spot.z -= out.at[base * 3 + 2]!
    spot.applyQuaternion(q.fromArray(out.turn, parent * 4).invert())
    if (!again) {
      spot.x += build.at[parent * 3]! - build.at[joint * 3]!
      spot.y += build.at[parent * 3 + 1]! - build.at[joint * 3 + 1]!
      spot.z += build.at[parent * 3 + 2]! - build.at[joint * 3 + 2]!
    }
    spot.multiplyScalar(w / scale)
    spot.x *= out_
    const keep = again ? 1 : 1 - w
    if (foot) {
      limb.footX = limb.footX * keep + spot.x
      limb.footY = limb.footY * keep + spot.y
      limb.footZ = limb.footZ * keep + spot.z
    } else {
      limb.handX = limb.handX * keep + spot.x
      limb.handY = limb.handY * keep + spot.y
      limb.handZ = limb.handZ * keep + spot.z
    }
  })
  return any
}

/** Each arm in turn: [phase, out past the rail, over the deck, towards the tail of the shoulder]. */
const STROKE = [
  [0, 0.07, 0.03, -0.47], [0.1, 0.085, -0.12, -0.42], [0.24, 0.095, -0.23, -0.24], [0.38, 0.1, -0.24, 0.02], [0.5, 0.1, -0.12, 0.25],
  [0.6, 0.13, 0.1, 0.3], [0.74, 0.2, 0.27, 0.06], [0.88, 0.14, 0.2, -0.28],
] as const

function stroke(phase: number, out: Vector3): void {
  const p = phase - Math.floor(phase)
  let i = STROKE.length - 1
  while (STROKE[i]![0] > p) i--
  const n = STROKE.length
  const key = (k: number) => STROKE[((k % n) + n) % n]!
  const a = key(i), b = key(i + 1)
  const span = (b[0] > a[0] ? b[0] : b[0] + 1) - a[0]
  const t = (p - a[0]) / span
  const along = (c: 1 | 2 | 3) => {
    const p0 = key(i - 1)[c], p1 = a[c], p2 = b[c], p3 = key(i + 2)[c]
    return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t)
  }
  out.set(along(1), along(2), along(3))
}

const limbs = (p: Pose) => [[p.right, 1], [p.left, -1]] as const

/** Places a surfer on their board, and the board in the world. */
export class Surfer {
  /** The board as drawn this frame. */
  readonly carried: Carried & { ankle?: Vector3 } = { board: '', place: new Matrix4() }
  /** World place of the body, for a body whose middle is the origin. */
  readonly root = new Matrix4()
  readonly middle = new Vector3()
  readonly turn = new Quaternion()
  /** What the limbs of the last pose were asked to do. */
  readonly pose: Pose
  /** How far the board rather than the water decides the pose. */
  weight = 0
  private readonly now = new Key()
  private readonly other = new Key()
  private readonly from = new Key()
  private readonly last = new Key()
  private readonly place = new Matrix4()
  private readonly boardAt = new Vector3()
  private readonly boardTurn = new Quaternion()
  private readonly angles = new Euler(0, 0, 0, 'YXZ')
  private readonly spot = new Vector3()
  private readonly q = new Quaternion()
  private readonly ankle = new Vector3()
  private fade = 1
  private phase = ''
  private side = 1
  private lead = 0

  constructor(private readonly build: Build) {
    this.pose = this.now.pose
  }

  /** Works out the pose. Returns how much of it counts. */
  update(s: Readonly<Swimmer>, r: Readonly<Surfing>, time: number, dt: number, size: number): number {
    const { now, other, from, last } = this
    const b = boardOf(r.board)
    const began = r.phase !== this.phase
    if (began) {
      const first = this.phase === '' || this.phase === 'carry'
      from.copy(last)
      // Losing the board is sudden. Lying down again takes its time.
      this.fade = first ? 1 : 0
      this.phase = r.phase
    }
    this.fade = min(1, this.fade + dt / (r.phase === 'paddle' ? 0.55 : r.phase === 'wipeout' ? 0.22 : 0.1))
    this.side = r.stance === 'goofy' ? -1 : 1
    this.lead += (r.steer - this.lead) * (1 - exp(-6 * dt))

    // Under a broken wave a large board is rolled over, with its surfer hanging below it.
    const over = r.phase === 'paddle' && !b.ducks ? PI * ramp(0, 1, r.under) : 0
    this.boardTurn.setFromEuler(this.angles.set(r.pitch * (r.phase === 'wipeout' ? 0 : 1), r.yaw, r.phase === 'wipeout' ? 0.9 * sin(time * 1.7) * min(1, abs(r.pitch) * 2) : r.roll + over))
    this.boardAt.copy(r.at as Vector3)
    this.place.compose(this.boardAt, this.boardTurn, this.spot.set(1, 1, 1))

    if (r.phase === 'wipeout') {
      const t = time - r.since
      const wild = exp(-t / max(0.6, 0.45 * r.hold))
      this.tumble(now, r, time, wild)
      this.weight = 1 - ramp(r.hold - 0.5, r.hold + 0.4, t)
      // The body turns in the water, away from the board.
      this.middle.copy(s.position as Vector3)
      this.turn.setFromAxisAngle(Y, s.yaw).multiply(now.turn)
      if (this.fade < 1) now.pins.forEach((p) => (p.w = 0))
      last.copy(now)
    } else {
      if (r.phase === 'paddle') {
        this.lie(now, r, s, time, size)
        if (r.sit > 0.001) {
          this.sit(other, r, time)
          now.mix(other, ramp(0, 1, r.sit))
        }
        if (r.under > 0.001) {
          this.duck(other, r, time)
          now.mix(other, ramp(0, 0.8, r.under))
        }
        this.weight = ramp(0.15, 1, r.mount)
      } else {
        this.weight = 1
        if (b.prone) this.ridesLow(now, r, time)
        else {
          const t = r.phase === 'popup' ? min(1, (time - r.since) / popTime(r)) : 1
          if (t < 0.38) {
            this.lie(now, r, s, time, size, 0)
            this.push(other, r, time)
            now.mix(other, ramp(0, 0.34, t))
          } else {
            this.stand(now, r, time, size)
            if (t < 0.66) {
              this.gather(now, r)
              if (t < 0.56) {
                this.push(other, r, time)
                now.mix(other, 1 - ramp(0.36, 0.56, t))
              }
            } else if (t < 1) {
              other.copy(now)
              this.gather(other, r)
              now.mix(other, 1 - ramp(0.66, 1, t))
            }
          }
        }
      }
      if (this.fade < 1) {
        const held = 1 - ramp(0, 1, this.fade)
        now.mix(from, held)
      }
      last.copy(now)
      // A body of another size still lies on the same deck.
      this.middle.copy(now.at).applyMatrix4(this.place)
      this.turn.copy(this.boardTurn).multiply(now.turn)
    }
    this.carried.board = r.board
    this.carried.place.copy(this.place)
    return this.weight
  }

  /**
   * Moves the hands and feet of `pose` to the points on the board they are held at. Call once the trunk is solved
   * into `out`, and `again` once the limbs are: knees and elbows bend off the line, which leaves a few centimetres.
   */
  reach(pose: Pose, out: Posture, root: Matrix4, again = false): boolean {
    return reachPins(this.now, this.weight, this.place, this.build, pose, out, root, again)
  }

  /** After the posture is final: the cord is tied to the back foot. */
  tie(posture: Posture, root: Matrix4): void {
    const { carried, ankle } = this
    if (carried.board === 'bodyboard') carried.ankle = undefined
    else {
      const bone = this.side > 0 ? BONE.footR : BONE.footL
      carried.ankle = ankle.fromArray(posture.at, bone * 3).applyMatrix4(root)
      ankle.y += 0.05
    }
  }

  /** The board under one arm. `posture` is the walking body, whose arm is bent round the board. */
  carry(r: Readonly<Surfing>, rig: Rig, posture: Posture, spare: Posture, root: Matrix4, yaw: number, size: number, girth: number, floor: Floor, time: number): void {
    const b = boardOf(r.board)
    const { pose } = this.other
    const { place, spot } = this
    this.phase = 'carry'
    idle(pose, time)
    const limb = pose.right
    const wide = 2 * halfWidth(b, 0)
    // The hand hangs as low as the board needs, and its fingers close under the rail.
    limb.handX = 0.2 + girth
    limb.handZ = 0.02
    limb.handY = -max(0.4, min(0.515, wide - 0.07))
    limb.elbowX = 0.9
    limb.elbowY = -0.2
    limb.elbowZ = 0.5
    limb.curl = 1.1
    limb.wrist = 0.1
    facing(limb, -1, 0, 0)
    rig.apply(pose, spare, root, floor, 0)
    posture.mix(spare, 1, BONE.clavR, BONE.tipsR + 1)
    posture.solve(BONE.clavR)
    spot.fromArray(posture.at, BONE.handR * 3).applyMatrix4(root)
    const lean = 0.1
    this.boardTurn.setFromEuler(this.angles.set(-0.05 + 0.02 * sin(time * 1.3), yaw + 0.05, PI / 2 - lean))
    const right = this.boardAt.set(cos(yaw), 0, -sin(yaw))
    const up = wide / 2 - 0.075 * size
    spot.addScaledVector(right, -(b.thick / 2 + 0.028) - sin(lean) * up * 0.5)
    spot.y += up
    // A long board balances at its middle, a short one is held a little ahead of it.
    spot.x -= sin(yaw) * 0.08
    spot.z -= cos(yaw) * 0.08
    place.compose(spot, this.boardTurn, this.middle.set(1, 1, 1))
    this.carried.board = r.board
    this.carried.place.copy(place)
    this.carried.ankle = undefined
    this.weight = 0
  }

  private hold(key: Key, i: 0 | 1 | 2 | 3, x: number, y: number, z: number, w = 1): void {
    key.pins[i].set(x, y, z, w)
  }

  /** The middle of a body that lies with its chest where the board floats level. */
  private chest(r: Readonly<Surfing>): number {
    return boardOf(r.board).prone ? 0.36 : 0.22
  }

  private lie(key: Key, r: Readonly<Surfing>, s: Readonly<Swimmer>, time: number, size: number, works = ramp(0.06, 0.35, s.effort)): void {
    const b = boardOf(r.board)
    const z = this.chest(r)
    key.start(time)
    const { trunk } = key.pose
    key.at.set(0, deckAt(b, z) + CHEST * size + 0.012, z)
    key.turn.setFromAxisAngle(X, -PI / 2 + 0.05)
    trunk.flex = -0.5
    trunk.nod = -0.5
    const beat = 2 * PI * s.phase
    trunk.twist = 0.1 * works * sin(beat)
    trunk.turn = -0.35 * r.steer
    const shoulder = z - 0.42 * size
    for (const [limb, out] of limbs(key.pose)) {
      const i = out > 0 ? 0 : 1
      stroke(s.phase + (out > 0 ? 0 : 0.5), this.spot)
      const { x, y, z: along } = this.spot
      const at = shoulder + along * size
      const rail = halfWidth(b, max(-b.length / 2 + 0.05, min(b.length / 2 - 0.1, at)))
      // At rest the hands lie on the rails beside the chest.
      const calm = 1 - works
      this.hold(key, i,
        out * ((max(rail, 0.2) + x) * works + calm * (halfWidth(b, shoulder + 0.08) - 0.035)),
        (y * size) * works + calm * (deckAt(b, shoulder + 0.08) + PALM),
        at * works + calm * (shoulder + 0.08))
      const over = ramp(-0.02, 0.12, y) * works
      limb.elbowX = 1
      limb.elbowY = -0.35 * calm
      limb.elbowZ = 0.35 + 0.75 * over + 0.4 * calm
      limb.curl = 0.05 + 0.15 * over
      limb.wrist = 0.1
      limb.footX = 0.035
      limb.footY = -0.815
      limb.footZ = 0.1 + 0.05 * works * sin(beat * 2 + (out > 0 ? 0 : PI))
      limb.kneeX = 0.1
      limb.toe = 1.25
      limb.level = 0
    }
    this.palms(key)
    if (b.prone) for (const [limb, out] of limbs(key.pose)) limb.footZ += 0.09 * sin(time * 9 + (out > 0 ? 0 : PI)) * max(works, 0.25)
  }

  /** Hands flat on what they are held to, roughly, for bodies that lie. */
  private palms(key: Key): void {
    for (const [limb] of limbs(key.pose)) {
      Object.assign(limb, { handX: 0.16, handY: 0.1, handZ: -0.3 })
      facing(limb, 0, 0, -1)
    }
  }

  private sit(key: Key, r: Readonly<Surfing>, time: number): void {
    const b = boardOf(r.board)
    const z = min(0.42, b.length * 0.17)
    key.start(time)
    const sway = sin(time * 0.9)
    const { trunk } = key.pose
    key.at.set(0.01 * sway, deckAt(b, z) + 0.3, z)
    // Upright in the world while the nose of the board rides high.
    key.turn.setFromAxisAngle(X, -r.pitch * 0.85 - 0.1)
    trunk.flex = 0.2
    trunk.nod = -0.12
    trunk.turn = 0.45 * sin(time * 0.37) + 0.3 * r.steer
    for (const [limb, out] of limbs(key.pose)) {
      const i = out > 0 ? 0 : 1
      const swing = sin(time * 1.4 + (out > 0 ? 0 : 2))
      this.hold(key, i, out * 0.2, deckAt(b, z) + 0.13, z - 0.27)
      this.hold(key, (i + 2) as 2 | 3, out * (halfWidth(b, z - 0.15) + 0.13 + 0.02 * swing), -0.47, z - 0.16 + 0.07 * swing)
      limb.elbowX = 0.8
      limb.elbowY = -0.5
      limb.elbowZ = 0.6
      limb.curl = 0.4
      limb.kneeX = 0.95
      limb.toe = 0.45
      limb.level = 0.3
      Object.assign(limb, { handX: 0.02, handY: -0.36, handZ: -0.25 })
      facing(limb, 0, -1, 0)
    }
  }

  private duck(key: Key, r: Readonly<Surfing>, time: number): void {
    const b = boardOf(r.board)
    const z = this.chest(r)
    key.start(time)
    const { trunk } = key.pose
    const deep = !!b.ducks
    key.at.set(0, deckAt(b, z) + (deep ? 0.27 : CHEST + 0.07), z + 0.04)
    key.turn.setFromAxisAngle(X, -PI / 2 + (deep ? -0.16 : 0.02))
    trunk.flex = deep ? 0.05 : 0
    trunk.nod = deep ? 0.15 : 0.3
    for (const [limb, out] of limbs(key.pose)) {
      const at = z - (deep ? 0.5 : 0.62)
      this.hold(key, out > 0 ? 0 : 1, out * (halfWidth(b, at) - 0.015), deckAt(b, at) + 0.02, at)
      limb.elbowX = 1
      limb.elbowY = -0.2
      limb.elbowZ = deep ? 0.1 : 0.7
      limb.curl = 0.9
      limb.footX = 0.05
      limb.toe = 1.2
      limb.level = 0
      // One knee pushes the tail down, and the other leg lifts behind.
      limb.footY = deep && out > 0 ? -0.62 : -0.8
      limb.footZ = deep ? (out > 0 ? 0.3 : 0.34) : 0.08
    }
    this.palms(key)
    for (const [limb] of limbs(key.pose)) limb.curl = 0.9
  }

  /** Chest off the deck on straightening arms. */
  private push(key: Key, r: Readonly<Surfing>, time: number): void {
    const b = boardOf(r.board)
    const z = this.chest(r)
    key.start(time)
    const { trunk } = key.pose
    key.at.set(0, deckAt(b, z) + 0.36, z + 0.03)
    key.turn.setFromAxisAngle(X, -PI / 2 + 0.3)
    trunk.flex = -0.22
    trunk.nod = -0.45
    for (const [limb, out] of limbs(key.pose)) {
      const at = z - 0.3
      this.hold(key, out > 0 ? 0 : 1, out * min(0.24, halfWidth(b, at) - 0.03), deckAt(b, at) + PALM, at)
      limb.elbowX = 0.9
      limb.elbowY = -0.5
      limb.elbowZ = 0.5
      limb.footX = 0.06
      limb.footY = -0.8
      limb.footZ = 0.02
      limb.toe = 0.9
      limb.level = 0
      limb.curl = 0
    }
    this.palms(key)
  }

  /** Where the front and back foot stand, in metres behind the middle. */
  private stance(r: Readonly<Surfing>): readonly [number, number] {
    const b = boardOf(r.board)
    const back = b.length < 2.2 ? b.length / 2 - 0.27 : b.length > 3 ? 0.68 : 0.5
    return [back - 0.74, back]
  }

  private stand(key: Key, r: Readonly<Surfing>, time: number, size: number): void {
    const b = boardOf(r.board)
    const { side: m, lead } = this
    const { build } = this
    key.start(time)
    const { trunk } = key.pose
    const [front, back] = this.stance(r)
    const low = r.crouch
    const drop = 0.18 + 0.38 * low
    // The chest opens towards where the board goes.
    const face = -m * (1.12 - 0.12 * low)
    // Toes press when it turns to that side, heels when it turns away. On a slope the body keeps partly upright.
    const heel = -m * r.lean
    const upright = m * (r.roll - 0.35 * r.lean) * 0.42
    const bow = max(-0.12, min(0.85, 0.2 + 0.34 * low - 0.3 * -heel + upright))
    const height = build.pivot - 0.13 - drop
    const mid = (front + back) / 2 - 0.02
    const off = 0.06 * m - r.lean * 0.16
    // Hips behind the heels as the chest comes forward.
    key.at.set(off + m * 0.14 * bow, deckAt(b, mid) + 0.13 + height, mid + 0.12 * r.pitch * (1 - low * 0.5) + 0.05 * (1 - low))
    key.turn.setFromAxisAngle(Y, face).multiply(this.q.setFromAxisAngle(X, -bow))
    trunk.flex = 0.16 + 0.28 * low
    trunk.twist = m * (0.34 + 0.1 * low) + 0.3 * lead
    trunk.turn = m * 0.62 + 0.32 * lead
    trunk.nod = -0.55 * bow - 0.12
    const sway = sin(time * 2.1) * 0.5 + sin(time * 3.7 + 1) * 0.5
    const wobble = (1 - r.balance) * sin(time * 9)
    const right = m > 0 ? 'back' : 'front'
    for (const [limb, out] of limbs(key.pose)) {
      const leads = (out > 0) === (right === 'front')
      const z = leads ? front : back
      const i = out > 0 ? 2 : 3
      this.hold(key, i, leads ? -0.02 * m : 0.015 * m, deckAt(b, z) + build.ankle * size - 0.008, z)
      limb.kneeX = leads ? 0.25 : -0.12 - 0.15 * low
      // The soles lie flat on the deck whatever the trunk does.
      limb.toe = -bow
      limb.level = 1
      if (leads) {
        limb.handX = 0.36 - 0.05 * low + 0.05 * wobble
        limb.handY = -0.17 - 0.1 * low + 0.05 * sway + 0.14 * wobble - 0.1 * heel
        limb.handZ = -0.25 - 0.06 * low
        limb.elbowX = 0.55
        limb.elbowY = -0.8
        limb.elbowZ = 0.5
      } else {
        limb.handX = 0.35 + 0.06 * abs(lead) - 0.06 * wobble
        limb.handY = -0.12 + 0.05 * sway + 0.16 * abs(lead) - 0.12 * wobble
        limb.handZ = -0.16 + 0.12 * lead * m
        limb.elbowX = 0.6
        limb.elbowY = -0.55
        limb.elbowZ = 0.85
      }
      limb.curl = 0.18
      limb.wrist = -0.1
      facing(limb, 0, -1, -0.15)
    }
    if (r.tube) {
      // Folded up as small as it goes, the lead hand pointing at the way out.
      const ahead = m > 0 ? key.pose.left : key.pose.right
      ahead.handY = -0.05
      ahead.handZ = -0.32
    }
  }

  /** The feet have just come under the body, and the hands are still on the rails. */
  private gather(key: Key, r: Readonly<Surfing>): void {
    const b = boardOf(r.board)
    const { side: m } = this
    const [front, back] = this.stance(r)
    const mid = (front + back) / 2
    key.at.set(0.05 * m, deckAt(b, mid) + 0.56, mid - 0.06)
    key.turn.setFromAxisAngle(Y, -m * 0.62).multiply(this.q.setFromAxisAngle(X, -0.95))
    const { trunk } = key.pose
    trunk.flex = 0.35
    trunk.twist = m * 0.3
    trunk.turn = m * 0.2
    trunk.nod = -0.75
    for (const [limb, out] of limbs(key.pose)) {
      const at = front - 0.18
      this.hold(key, out > 0 ? 0 : 1, out * min(0.23, halfWidth(b, at) - 0.03), deckAt(b, at) + PALM, at)
      limb.toe = -0.95
      limb.elbowX = 0.9
      limb.elbowY = -0.3
      limb.elbowZ = 0.4
      limb.kneeX = 0.35
      limb.curl = 0
    }
  }

  /** On a bodyboard: one hand at the nose, one on the rail, legs trailing. */
  private ridesLow(key: Key, r: Readonly<Surfing>, time: number): void {
    const b = boardOf(r.board)
    const z = this.chest(r)
    key.start(time)
    const { trunk } = key.pose
    key.at.set(-r.lean * 0.05, deckAt(b, z) + CHEST + 0.02, z)
    key.turn.setFromAxisAngle(X, -PI / 2 + 0.06)
    trunk.flex = -0.52
    trunk.nod = -0.45
    trunk.bend = -0.25 * r.lean
    trunk.turn = 0.4 * this.lead
    const inner = this.lead >= 0 ? -1 : 1
    for (const [limb, out] of limbs(key.pose)) {
      const nose = out === inner
      const at = nose ? -b.length / 2 + 0.05 : z - 0.36
      this.hold(key, out > 0 ? 0 : 1, out * (nose ? 0.12 : halfWidth(b, at) - 0.01), deckAt(b, at) + 0.02, at)
      limb.elbowX = 1
      limb.elbowY = -0.3
      limb.elbowZ = 0.55
      limb.curl = 0.8
      limb.footX = 0.07 + 0.05 * abs(r.lean)
      limb.footY = -0.8
      limb.footZ = 0.16 + 0.05 * sin(time * 5 + (out > 0 ? 0 : 2))
      limb.toe = 1.1
      limb.level = 0
    }
    this.palms(key)
    for (const [limb] of limbs(key.pose)) limb.curl = 0.8
  }

  /** Thrown about under water: curled up first, then loose. */
  private tumble(key: Key, r: Readonly<Surfing>, time: number, wild: number): void {
    const { pose } = key
    glide(pose)
    const t = time - r.since
    const spin = ramp(0, 0.35, t)
    key.turn.setFromAxisAngle(X, -PI / 2 * 0.55 + r.pitch * 1.5 * spin).multiply(this.q.setFromAxisAngle(Y, r.roll * 0.55 * spin))
    key.at.set(0, 0, 0)
    key.pins.forEach((p) => p.set(0, 0, 0, 0))
    pose.trunk.flex = 0.1 + 0.45 * wild
    pose.trunk.nod = 0.25 * wild
    pose.trunk.bend = 0.25 * wild * sin(time * 2.9)
    pose.trunk.twist = 0.35 * wild * sin(time * 2.3 + 1)
    for (const [limb, out] of limbs(pose)) {
      const o = out > 0 ? 0 : 2.1
      limb.handX = 0.2 + 0.2 * wild * (1 + sin(time * 4.1 + o)) * 0.5
      limb.handY = 0.05 + 0.34 * sin(time * 2.3 + o) * (0.35 + 0.65 * wild)
      limb.handZ = -0.24 + 0.14 * sin(time * 3.3 + o)
      limb.elbowX = 0.8
      limb.elbowY = -0.5
      limb.elbowZ = 0.2
      limb.curl = 0.3
      limb.footX = 0.08 + 0.1 * wild
      limb.footY = -0.72 + 0.26 * wild * sin(time * 3.1 + o)
      limb.footZ = 0.05 + 0.3 * wild * sin(time * 2.6 + o + 0.8)
      limb.kneeX = 0.3
      limb.toe = 0.8
      limb.level = 0
      facing(limb, 0, -0.5, -1)
    }
  }
}
