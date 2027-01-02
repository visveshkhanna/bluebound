import { Euler, Matrix4, Quaternion, Vector3 } from 'three/webgpu'
import type { Swimmer } from '../../sim/types'
import { HULLS, type Crew } from '../../sim/craft'
import { facing, idle } from './clips'
import type { Limb, Pose } from './pose'
import type { Build, Posture } from './posture'
import type { Floor, Rig } from './rig'
import { BONE } from './skeleton'
import { Key, reachPins } from './surf'

const { PI, min, max, sin, cos, abs, exp, sign } = Math
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
/** From the wrist to the middle of a closed fist. */
const FIST = 0.085

const ramp = (from: number, to: number, v: number) => {
  const t = min(1, max(0, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const limbs = (p: Pose): readonly (readonly [Limb, 1 | -1])[] => [[p.right, 1], [p.left, -1]]

/** Metres from tip to tip, and between the two fists. */
export const PADDLE = { kayak: 2.24, paddleboard: 1.98, grip: 0.7, spread: 0.68 } as const

/** What the picture of a rider tells about the things in their hands. */
export interface Held {
  /** A paddle, in the world. Across a kayak x is its right blade, on a board -y is the blade and y the handle. */
  paddle?: Matrix4
  /** World places of the fists. */
  right: Vector3
  left: Vector3
}

/** Places someone on a kayak, a paddleboard or a dinghy. */
export class Mate {
  readonly pose: Pose
  readonly middle = new Vector3()
  readonly turn = new Quaternion()
  readonly held: Held = { right: new Vector3(), left: new Vector3() }
  weight = 0
  private readonly now = new Key()
  private readonly other = new Key()
  private readonly place = new Matrix4()
  private readonly paddle = new Matrix4()
  private readonly hullAt = new Vector3()
  private readonly hullTurn = new Quaternion()
  private readonly angles = new Euler(0, 0, 0, 'YXZ')
  private readonly one = new Vector3(1, 1, 1)
  private readonly q = new Quaternion()
  private readonly v = new Vector3()
  private readonly u = new Vector3()
  private readonly w = new Vector3()
  /** The paddle as it is meant to lie, on the hull: a point of it and the way it runs. */
  private readonly grip = new Vector3()
  private readonly along = new Vector3(1, 0, 0)
  private readonly goal = new Vector3()
  private readonly goalWay = new Vector3()
  private readonly aim = new Vector3()
  private readonly way = new Vector3()
  /** Which hand is at the top of a single blade, eased as it changes: 1 for the left. */
  private top = 1
  private lean = 0
  private fresh = true
  private kind: Crew['kind'] = 'kayak'
  private phase: Crew['phase'] = 'ride'

  constructor(private readonly build: Build) {
    this.pose = this.now.pose
  }

  /** Works out the pose. Returns how much of it counts. */
  update(s: Readonly<Swimmer>, c: Readonly<Crew>, time: number, dt: number, size: number): number {
    const { now, other } = this
    this.kind = c.kind
    this.phase = c.phase
    this.hullTurn.setFromEuler(this.angles.set(c.pitch, c.heading, c.roll))
    this.place.compose(this.hullAt.copy(c.at as Vector3), this.hullTurn, this.one)
    const settle = (rate: number) => (this.fresh ? 1 : 1 - exp(-rate * dt))
    const t = c.elapsed
    if (c.phase === 'haul') {
      this.held.paddle = undefined
      return (this.weight = 0)
    }
    if (c.phase === 'fall') {
      this.flail(now, c, t)
      this.middle.copy(s.position as Vector3)
      this.middle.y += 0.95 * (1 - ramp(0, 0.7, t) * 0.5)
      this.turn.setFromAxisAngle(Y, s.yaw).multiply(now.turn)
      this.held.paddle = undefined
      this.fresh = true
      return (this.weight = 1)
    }
    if (c.phase === 'right') {
      this.hang(now, c, time)
      this.weight = ramp(0, 0.5, t)
      this.held.paddle = undefined
    } else {
      this.ride(now, c, time, size, settle)
      this.weight = 1
      if (c.phase === 'mount') {
        const all = c.kind === 'sail' ? 2.3 : 1.9
        const k = t / all
        if (k < 0.72) {
          this.across(other, c, time)
          now.mix(other, 1 - ramp(0.48, 0.72, k))
        }
        if (k < 0.42) {
          this.hang(other, c, time)
          now.mix(other, 1 - ramp(0.14, 0.42, k))
        }
        this.weight = ramp(0, 0.22, k)
      } else if (c.phase === 'leave') this.weight = 1 - ramp(0.1, 0.6, t)
    }
    this.middle.copy(now.at).applyMatrix4(this.place)
    this.turn.copy(this.hullTurn).multiply(now.turn)
    this.fresh = false
    return this.weight
  }

  reach(pose: Pose, out: Posture, root: Matrix4, again = false): boolean {
    if (this.phase === 'fall') return false
    return reachPins(this.now, this.weight, this.place, this.build, pose, out, root, again)
  }

  /** After the posture is final: what is held lies in the fists as they really are. */
  tie(posture: Posture, root: Matrix4): void {
    const { held, v, u, w, q, paddle } = this
    this.fist(posture, root, 1, held.right)
    this.fist(posture, root, -1, held.left)
    const { kind, phase } = this
    if (kind === 'sail' || phase === 'fall' || phase === 'right' || this.weight < 0.6 || (phase === 'mount' && this.now.pins[0].w + this.now.pins[1].w < 1.7)) {
      if (kind === 'sail' || phase !== 'mount') held.paddle = undefined
      return
    }
    held.paddle = paddle
    if (kind === 'kayak') {
      u.copy(held.right).sub(held.left).normalize()
      v.copy(held.right).add(held.left).multiplyScalar(0.5)
      // The blades face the way they are pulled.
      w.copy(Z).applyQuaternion(this.hullTurn)
      w.addScaledVector(u, -w.dot(u)).normalize()
      paddle.makeBasis(u, this.aim.crossVectors(w, u), w)
      paddle.setPosition(v)
      return
    }
    const top = this.top > 0.5 ? held.left : held.right
    const low = this.top > 0.5 ? held.right : held.left
    u.copy(top).sub(low).normalize()
    w.copy(Z).applyQuaternion(q.copy(this.hullTurn))
    w.addScaledVector(u, -w.dot(u)).normalize()
    paddle.makeBasis(this.aim.crossVectors(u, w), u, w)
    paddle.setPosition(v.copy(top).addScaledVector(u, this.choke))
  }

  private choke = 0

  private fist(posture: Posture, root: Matrix4, side: 1 | -1, out: Vector3): void {
    const bone = side > 0 ? BONE.handR : BONE.handL
    // Fingers point down and out as modelled, and the palm faces in.
    out.set(side * (0.65 * FIST - 0.76 * 0.03), -0.76 * FIST - 0.65 * 0.03, 0).applyQuaternion(this.q.fromArray(posture.turn, bone * 4))
    out.x += posture.at[bone * 3]!
    out.y += posture.at[bone * 3 + 1]!
    out.z += posture.at[bone * 3 + 2]!
    out.applyMatrix4(root)
  }

  /** One hand behind the back at the handle of a hull that is dragged. `posture` is the walking body. */
  drag(c: Readonly<Crew>, rig: Rig, posture: Posture, spare: Posture, root: Matrix4, floor: Floor, time: number): void {
    const { v, q, build } = this
    const { pose } = this.other
    const h = HULLS[c.kind]
    const end = c.out ? -1 : 1
    v.set(0, c.kind === 'sail' ? 0.42 : 0.24, end * (h.length / 2 - 0.04)).applyMatrix4(this.place)
    idle(pose, time)
    const right = (c.beside > 0) !== c.out
    const limb = right ? pose.right : pose.left
    const arm = right ? BONE.armR : BONE.armL
    const scale = (build.arm[0] + build.arm[1]) / 0.545
    v.applyMatrix4(this.paddle.copy(root).invert())
    const chest = BONE.chest
    v.x -= posture.at[chest * 3]!
    v.y -= posture.at[chest * 3 + 1]!
    v.z -= posture.at[chest * 3 + 2]!
    v.applyQuaternion(q.fromArray(posture.turn, chest * 4).invert())
    v.x += build.at[chest * 3]! - build.at[arm * 3]!
    v.y += build.at[chest * 3 + 1]! - build.at[arm * 3 + 1]!
    v.z += build.at[chest * 3 + 2]! - build.at[arm * 3 + 2]!
    v.multiplyScalar(1 / scale)
    const far = v.length()
    if (far > 0.46) v.multiplyScalar((far - min(FIST, far - 0.3)) / far)
    limb.handX = v.x * (right ? 1 : -1)
    limb.handY = v.y
    limb.handZ = v.z
    limb.elbowX = 0.4
    limb.elbowZ = 1
    limb.curl = 1.5
    facing(limb, 0, 0, -1)
    rig.apply(pose, spare, root, floor, 0)
    const [from, to, hand] = right ? [BONE.clavR, BONE.clavL, BONE.fingersR] : [BONE.clavL, BONE.hipR, BONE.fingersL]
    posture.mix(spare, ramp(0, 0.5, c.elapsed), from, to)
    for (const b of [hand, hand + 1]) q.setFromAxisAngle(Z, (right ? -1 : 1) * 1.3).toArray(posture.local, b * 4)
    posture.solve(from)
  }

  private hold(key: Key, i: 0 | 1 | 2 | 3, x: number, y: number, z: number, w = 1): void {
    key.pins[i].set(x, y, z, w)
  }

  /** Puts a fist round a point, with the wrist on the side of the shoulder that it comes from. */
  private grasp(key: Key, right: boolean, at: Vector3): void {
    const { w } = this
    w.set(right ? 0.19 : -0.19, 0.33, 0).applyQuaternion(key.turn).add(key.at).sub(at).normalize().multiplyScalar(FIST).add(at)
    this.hold(key, right ? 0 : 1, w.x, w.y, w.z)
  }

  private ride(key: Key, c: Readonly<Crew>, time: number, size: number, settle: (rate: number) => number): void {
    key.start(time)
    if (c.kind === 'kayak') this.sits(key, c, time, settle)
    else if (c.kind === 'paddleboard') this.stands(key, c, size, settle)
    else this.sails(key, c, time, settle)
  }

  /** Where the blade and the other end of the paddle are in a stroke. Both for the right side. */
  private double(c: Readonly<Crew>, out: Vector3, way: Vector3): void {
    const { v, u } = this
    const wide = c.blade === 'sweep' ? 0.34 : 0
    const frame = (side: number, b: number) => {
      const k = min(1, b / 0.62)
      // Backwards, the same path is followed from the hip to the toes.
      const p = c.blade === 'back' ? 1 - k : k
      const bow = sin(PI * p)
      v.set(0.42 + 0.14 * p + (0.1 + wide) * bow, -0.16 - 0.16 * bow + 0.02 * p, -0.98 + 1.16 * p)
      u.set(-0.3 + 0.34 * p, 0.74 - 0.05 * p + 0.03 * bow, -0.3 - 0.16 * bow)
      u.sub(v).normalize()
      // Towards the right blade, and the middle between the hands.
      out.copy(v).addScaledVector(u, PADDLE.kayak / 2)
      way.copy(u).negate()
      if (side < 0) {
        out.x = -out.x
        way.set(way.x, -way.y, -way.z)
      }
    }
    if (c.blade === 'rest') {
      out.set(0, 0.45, -0.3)
      way.set(1, 0.06, 0.02).normalize()
      return
    }
    frame(c.side, min(c.beat, 0.62))
    if (c.beat <= 0.62) return
    const k = (c.beat - 0.62) / 0.38
    const from = this.aim.copy(out), by = this.way.copy(way)
    frame(-c.side, 0)
    const t = ramp(0, 1, k)
    out.lerp(from, 1 - t)
    out.y += 0.07 * sin(PI * k)
    way.lerp(by, 1 - t).normalize()
  }

  private sits(key: Key, c: Readonly<Crew>, time: number, settle: (rate: number) => number): void {
    const { trunk } = key.pose
    const z = HULLS.kayak.seat.z
    const works = c.blade === 'rest' ? 0 : 0.35 + 0.65 * c.power
    const goal = this.goal
    const way = this.goalWay
    this.double(c, goal, way)
    const k = settle(works ? 17 : 6)
    this.grip.lerp(goal, k)
    this.along.lerp(way, k).normalize()
    const { grip, along } = this
    // The chest turns with the shaft, which is where the strength of a stroke comes from.
    const turned = Math.atan2(along.z, along.x)
    const dip = along.y
    key.at.set(0.02 * dip, 0.405, z + 0.02)
    this.lean += (-0.22 * c.roll - 0.05 * dip - this.lean) * settle(5)
    key.turn.setFromAxisAngle(Z, this.lean).multiply(this.q.setFromAxisAngle(X, 0.07 - 0.13 * works))
    trunk.flex = 0.14 + 0.08 * works
    trunk.twist = -0.62 * turned
    trunk.turn = 0.5 * turned
    trunk.bend = 0.08 * dip
    trunk.nod = -0.06 + (works ? 0 : 0.03 * sin(time * 0.5))
    for (const [limb, out] of limbs(key.pose)) {
      this.v.copy(grip).addScaledVector(along, (out * PADDLE.spread) / 2)
      this.grasp(key, out > 0, this.v)
      // Each leg pushes on its foot rest as its side pulls.
      const push = works * 0.02 * out * dip
      this.hold(key, out > 0 ? 2 : 3, out * 0.15, 0.13, z - 0.71 - push)
      limb.kneeX = 0.34
      limb.toe = -0.25
      limb.level = 0.2
      limb.elbowX = 0.75
      limb.elbowY = -0.75
      limb.elbowZ = 0.3
      limb.curl = 1.5
      Object.assign(limb, { handX: 0.06, handY: -0.22, handZ: -0.36 })
      facing(limb, 0, -0.85, -0.5)
    }
  }

  /** Top hand and blade of a single paddle, for strokes on the right. */
  private single(c: Readonly<Crew>, out: Vector3, way: Vector3): void {
    const { v } = this
    const low = c.low
    const path = (b: number) => {
      const { side } = c
      if (b <= 0.62) {
        const k = b / 0.62
        const p = c.blade === 'back' ? 1 - k : k
        const bow = sin(PI * p)
        const wide = c.blade === 'sweep' ? 0.42 * bow : 0
        out.set(0.2 - 0.05 * p - 0.3 * wide, 1.5 - 0.1 * p - 0.04 * bow, -0.56 + 0.3 * p)
        v.set(0.44 + 0.05 * p + wide, -0.28 - 0.14 * bow, -1.04 + 1.1 * p)
      } else {
        const k = (b - 0.62) / 0.38
        const t = ramp(0, 1, k)
        out.set(0.15 + 0.05 * t, 1.4 + 0.1 * t, -0.26 - 0.3 * t)
        v.set(0.49 - 0.05 * t + 0.24 * sin(PI * k), -0.28 + 0.42 * sin(PI * k), 0.06 - 1.1 * t)
      }
      out.x *= side
      v.x *= side
    }
    if (c.blade === 'rest') {
      out.set(0.1 * c.side, 1.12, -0.36)
      v.set(1.25 * c.side, 0.12, -0.75)
    } else path(c.beat)
    // On the knees everything happens half a metre lower.
    out.y -= 0.5 * low
    out.z -= 0.06 * low
    way.copy(v).sub(out).normalize()
  }

  private stands(key: Key, c: Readonly<Crew>, size: number, settle: (rate: number) => number): void {
    const { trunk } = key.pose
    const { build } = this
    const { seat } = HULLS.paddleboard
    const low = ramp(0, 1, c.low)
    const works = c.blade === 'rest' ? 0 : 0.35 + 0.65 * c.power
    const goal = this.goal
    const way = this.goalWay
    this.single(c, goal, way)
    const k = settle(works ? 15 : 6)
    this.grip.lerp(goal, k)
    this.along.lerp(way, k).normalize()
    this.top += ((c.side > 0 ? 1 : 0) - this.top) * settle(7)
    const { grip, along } = this
    const pulls = works * (c.beat < 0.62 ? sin((PI * c.beat) / 0.62) : 0)
    const reaches = works * (c.beat < 0.62 ? cos((PI * c.beat) / 0.62) : -cos((PI * (c.beat - 0.62)) / 0.38))
    const bow = mix(0.1 + 0.2 * works + 0.12 * pulls + 0.05 * reaches, 0.16 + 0.16 * pulls, low)
    const drop = 0.035 + 0.025 * works + 0.045 * pulls + 0.12 * abs(c.wobble)
    const tall = build.pivot - 0.035 - drop
    const kneel = 0.64
    // The ankles give way to the board, so that the body stays over it.
    const upright = -c.roll * 0.85 + 0.34 * c.wobble
    key.at.set(-sin(upright) * 0.9 * (1 - low) - 0.1 * c.wobble, seat.y + mix(tall, kneel, low), seat.z + mix(0.03 + 0.1 * bow, 0.02, low))
    key.turn.setFromAxisAngle(Z, upright).multiply(this.q.setFromAxisAngle(X, -bow - 0.6 * c.pitch))
    trunk.flex = 0.1 + 0.12 * works + 0.12 * pulls
    trunk.twist = c.side * (0.1 * works + 0.36 * reaches)
    trunk.turn = -0.8 * trunk.twist
    trunk.bend = 0.1 * c.side * pulls
    trunk.nod = -0.5 * bow
    this.choke = 0.02 + 0.4 * low
    for (const [limb, out] of limbs(key.pose)) {
      const right = out > 0
      const isTop = right ? 1 - this.top : this.top
      const wave = c.phase === 'ride' ? ramp(0.45, 1, abs(c.wobble)) : 0
      this.v.copy(grip).addScaledVector(along, (1 - isTop) * PADDLE.grip)
      // Passing each other as they change places, one hand goes round the other.
      this.v.z += 0.1 * sin(PI * isTop) * (right ? 1 : -1)
      this.v.x += out * 0.14 * wave
      this.grasp(key, right, this.v)
      this.hold(key, right ? 2 : 3, out * mix(0.21, 0.15, low), seat.y + mix(build.ankle * size - 0.008, 0.075, low), seat.z + mix(0.03, 0.4, low))
      limb.kneeX = mix(0.22, 0.12, low)
      limb.toe = mix(-bow, 1.35, low)
      limb.level = 1 - low
      limb.elbowX = 0.85
      limb.elbowY = isTop > 0.5 ? -0.25 : -0.8
      limb.elbowZ = 0.4
      limb.curl = 1.5
      Object.assign(limb, isTop > 0.5 ? { handX: -0.1, handY: 0.05, handZ: -0.4 } : { handX: 0.1, handY: -0.3, handZ: -0.3 })
      facing(limb, isTop > 0.5 ? 0 : -1, isTop > 0.5 ? -0.8 : 0, -0.5)
    }
  }

  private sails(key: Key, c: Readonly<Crew>, time: number, settle: (rate: number) => number): void {
    const { trunk } = key.pose
    const k = min(1, max(-1, c.tack))
    const side = sign(k) || 1
    const out = ramp(0.25, 1, abs(k))
    const hike = c.hike * out
    const { seat } = HULLS.sail
    // Ducks under the boom on the way across.
    const under = 1 - ramp(0.1, 0.9, abs(k))
    const back = 0.06 + 1.02 * hike
    const pivot = mix(0.5, 0.73, out)
    key.at.set(k * (0.52 + 0.06 * out) + side * hike * 0.3, pivot - 0.16 * hike - 0.1 * under, seat.z - 0.04)
    const round = (PI / 2) * k * 0.86
    key.turn.setFromAxisAngle(Y, round).multiply(this.q.setFromAxisAngle(X, back - 0.62 * under - 0.12 * (1 - hike)))
    trunk.flex = 0.14 + 0.34 * under + 0.1 * hike
    // The face stays on the way ahead.
    trunk.twist = -0.3 * k
    trunk.turn = -0.62 * k + 0.1 * sin(time * 0.43)
    trunk.nod = 0.25 * hike - 0.1 + 0.2 * under
    const stick = settle(9)
    for (const [limb, hand] of limbs(key.pose)) {
      const right = hand > 0
      // The hand nearer to the bow has the sheet, the other one the tiller.
      const fore = ramp(-0.35, 0.35, k * hand)
      const sheet = this.v.set(k * mix(0.34, 0.5, hike), 0.52 + 0.04 * sin(time * 1.1) + 0.05 * hike, seat.z - 0.28)
      const tiller = this.u.set(k * mix(0.36, 0.52, hike) - 0.3 * c.rudder, 0.5 + 0.06 * hike, seat.z + 0.2)
      const at = right ? this.grip : this.along
      at.lerp(tiller.lerp(sheet, fore), this.fresh ? 1 : stick)
      this.grasp(key, right, at)
      const foot = seat.z - 0.03 + 0.15 * (k * hand > 0 ? -1 : 1) * abs(k)
      this.hold(key, right ? 2 : 3, k * mix(0.04, -0.06, hike) + hand * 0.12 * (1 - abs(k)), 0.155, foot)
      limb.kneeX = 0.16
      limb.toe = -0.2 - 0.3 * hike
      limb.level = 0.3
      limb.elbowX = 0.6
      limb.elbowY = -0.8
      limb.elbowZ = 0.5
      limb.curl = 1.5
      Object.assign(limb, { handX: 0, handY: -0.3, handZ: -0.3 })
      facing(limb, -0.4, -0.9, -0.1)
    }
  }

  /** In the water with both hands on the rail. */
  private hang(key: Key, c: Readonly<Crew>, time: number): void {
    key.start(time)
    const { trunk } = key.pose
    const h = HULLS[c.kind]
    const b = c.beside
    const rail = h.beam / 2
    const sail = c.kind === 'sail'
    const leans = c.phase === 'right' ? ramp(0.3, 0.9, c.elapsed) * (1 - ramp(2.6, 4, c.elapsed)) : 0
    key.at.set(b * (rail + 0.34 + 0.16 * leans), -0.3 + 0.1 * leans, h.seat.z)
    key.turn.setFromAxisAngle(Y, (b * PI) / 2).multiply(this.q.setFromAxisAngle(X, -0.25 + 0.6 * leans))
    trunk.nod = -0.3
    for (const [limb, out] of limbs(key.pose)) {
      this.hold(key, out > 0 ? 0 : 1, b * (rail - 0.02), sail ? 0.4 : 0.13, h.seat.z - b * out * 0.24)
      limb.elbowX = 0.8
      limb.elbowY = -0.5
      limb.elbowZ = 0.5
      limb.curl = 0.9
      limb.footY = -0.76 + 0.08 * sin(time * 5 + out)
      limb.footZ = 0.16 + 0.16 * sin(time * 5 + out * 1.57)
      limb.toe = 1
      limb.level = 0
      Object.assign(limb, { handX: 0.05, handY: 0, handZ: -0.4 })
      facing(limb, 0, -1, -0.2)
    }
  }

  /** Belly down across the hull, before the legs come round. */
  private across(key: Key, c: Readonly<Crew>, time: number): void {
    key.start(time)
    const { trunk } = key.pose
    const h = HULLS[c.kind]
    const b = c.beside
    const sail = c.kind === 'sail'
    key.at.set(b * (sail ? 0.42 : 0.14), (sail ? 0.58 : 0.2) + 0.13, h.seat.z)
    key.turn.setFromAxisAngle(Y, (b * PI) / 2).multiply(this.q.setFromAxisAngle(X, -1.25))
    trunk.flex = 0.1
    trunk.nod = -0.5
    trunk.turn = 0.3 * b
    for (const [limb, out] of limbs(key.pose)) {
      this.hold(key, out > 0 ? 0 : 1, b * (sail ? -0.12 : -h.beam * 0.4), sail ? 0.2 : 0.14, h.seat.z - b * out * 0.26)
      limb.elbowX = 1
      limb.elbowY = -0.3
      limb.elbowZ = 0.6
      limb.curl = 0.7
      limb.footX = 0.1
      limb.footY = -0.72
      limb.footZ = 0.1 + 0.1 * sin(time * 6 + out * 1.57)
      limb.kneeX = 0.3
      limb.toe = 1.1
      limb.level = 0
      Object.assign(limb, { handX: 0.1, handY: 0.1, handZ: -0.3 })
      facing(limb, 0, 0, -1)
    }
  }

  /** Arms out, on the way into the water. */
  private flail(key: Key, c: Readonly<Crew>, t: number): void {
    const { pose } = key
    idle(pose, t)
    const k = ramp(0, 0.35, t)
    key.turn.setFromAxisAngle(Y, c.beside * 0.4 * k).multiply(this.q.setFromAxisAngle(Z, -c.beside * 1.15 * k)).multiply(new Quaternion().setFromAxisAngle(X, -0.25 * k))
    key.at.set(0, 0, 0)
    key.pins.forEach((p) => p.set(0, 0, 0, 0))
    pose.trunk.flex = 0.2
    pose.trunk.twist = 0.3 * c.beside * k
    for (const [limb, out] of limbs(pose)) {
      const lead = out === c.beside ? 1 : 0.6
      limb.handX = 0.12 + 0.34 * k
      limb.handY = -0.3 + 0.42 * k * lead
      limb.handZ = -0.2
      limb.elbowX = 0.6
      limb.elbowY = -0.7
      limb.curl = 0.2
      limb.footX = 0.1 + 0.1 * k
      limb.footY = -0.76 + 0.2 * k * (1 - lead)
      limb.footZ = -0.12 * k * lead
      limb.kneeX = 0.2
      limb.toe = 0.5
      limb.level = 0
      facing(limb, 0, -1, -0.3)
    }
  }
}

