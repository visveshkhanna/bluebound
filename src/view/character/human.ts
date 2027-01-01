import { Quaternion, Vector3 } from 'three/webgpu'
import type { Swimmer } from '../../sim/types'
import type { Character, Surroundings } from './character'
import * as clips from './clips'
import { createPose, mixPose, type Pose } from './pose'
import { HEIGHT, PIVOT, Rig } from './rig'

const { PI, min, max, hypot, sin, cos, exp } = Math
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)

const between = (lo: number, hi: number, v: number) => {
  const t = min(1, max(0, (v - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

/** The code-built person: turns simulation state into a blend of clips on a rig. */
export class Human implements Character {
  readonly centre = new Vector3()
  readonly eye = new Vector3()
  private readonly rig = new Rig()
  readonly object = this.rig.object
  private readonly pose_: Pose = createPose()
  private readonly other: Pose = createPose()
  private readonly water: Pose = createPose()
  private readonly stroke: Pose = createPose()
  private readonly turn = new Quaternion()
  private readonly offset = new Vector3()
  private readonly last = { x: 0, z: 0, yaw: 0, pitch: 0 }
  private fresh = true
  private inside = false
  /** Cycles walked, driven by distance so that planted feet do not slide. */
  private gait = 0
  private ease = { speed: 0, moving: 0, ahead: 0, breast: 0, under: 0, upright: 1, yawRate: 0, dive: 0, effort: 0 }

  reset(): void {
    this.fresh = true
  }

  setFirstPerson(on: boolean): void {
    this.inside = on
    this.rig.bone('head').scale.setScalar(on ? 0.001 : 1)
    this.rig.bone('neck').scale.setScalar(on ? 0.001 : 1)
  }

  pose(s: Readonly<Swimmer>, around: Surroundings): void {
    const { dt } = around
    const e = this.ease
    const p = this.pose_
    if (this.fresh) Object.assign(this.last, { x: s.position.x, z: s.position.z, yaw: s.yaw, pitch: s.pitch })

    const settle = (rate: number) => (this.fresh ? 1 : 1 - exp(-rate * dt))
    const towards = (key: keyof typeof e, goal: number, rate: number) => (e[key] += (goal - e[key]) * settle(rate))
    const ahead = -s.velocity.x * sin(s.yaw) - s.velocity.z * cos(s.yaw)
    const travelled = hypot(s.position.x - this.last.x, s.position.z - this.last.z)
    const turned = s.yaw - this.last.yaw
    const rate = dt > 0 ? 1 / dt : 0
    towards('speed', hypot(s.velocity.x, s.velocity.z), 14)
    towards('ahead', ahead, 8)
    towards('effort', s.effort, 6)
    towards('breast', s.stroke === 'breaststroke' ? 1 : 0, 5)
    towards('under', s.mode === 'underwater' ? 1 : 0, 5)
    towards('yawRate', Math.atan2(sin(turned), cos(turned)) * rate, 8)
    towards('dive', s.mode === 'underwater' || s.pitch < -0.05 ? -(s.pitch - this.last.pitch) * rate : 0, 7)
    const swim = between(0, 1, s.prone)
    const along = hypot(s.velocity.x, s.velocity.y, s.velocity.z)

    // Legs and arms on land.
    const length = max(0.55, 0.6 + 0.47 * e.speed)
    this.gait += ((ahead < -0.1 ? -1 : 1) * travelled) / length
    clips.idle(p, around.time)
    const walking = between(0.05, 0.6, e.speed)
    const running = between(2.1, 3.1, e.speed)
    clips.walk(this.other, this.gait, length)
    mixPose(p, this.other, walking)
    if (running > 0) {
      clips.run(this.other, this.gait, length)
      mixPose(p, this.other, running)
    }
    const wading = between(0.22, 0.5, s.immersion) * (1 - swim)
    if (wading > 0) {
      clips.wadeArms(this.other, this.gait, walking)
      // Only the arms and chest change; the legs keep walking.
      Object.assign(this.other.right, pickFeet(p.right))
      Object.assign(this.other.left, pickFeet(p.left))
      this.other.trunk.rise = p.trunk.rise
      mixPose(p, this.other, wading)
    }

    const stroking = between(0.06, 0.4, s.effort) * between(-0.3, 0.15, e.ahead + e.under)
    towards('moving', stroking, stroking > e.moving ? 5 : 2.2)
    if (swim > 0) {
      this.swimPose(s, around.time, along)
      mixPose(p, this.water, swim)
    }

    // The body hangs upright when it rests, if the water is deep enough to hang in.
    const room = between(0.35, 1.0, s.position.y - around.groundAt(s.position.x, s.position.z))
    const restful = (1 - e.moving) * (1 - between(0.3, 0.9, along) * e.under)
    towards('upright', restful * room * (1 - 0.45 * e.under), 3)
    const flat = PI / 2 - s.pitch - 0.05 * (1 - e.under)
    const tilt = swim * (flat + (0.14 - flat) * e.upright) + p.trunk.lean
    const bank = e.yawRate * -0.16 * swim * e.moving
    p.trunk.turn += e.yawRate * 0.1
    p.trunk.bend += e.yawRate * -0.05 * (1 - swim)
    const pike = min(1.1, max(-0.25, e.dive * 0.34)) * swim
    p.trunk.pike += pike

    const size = s.height / HEIGHT
    const { object } = this
    object.scale.setScalar(size)
    object.position.set(
      s.position.x,
      s.position.y + ((1 - s.prone) * PIVOT + p.trunk.rise) * size,
      s.position.z,
    )
    object.quaternion
      .setFromAxisAngle(Y, s.yaw)
      .multiply(this.turn.setFromAxisAngle(X, -tilt))
      .multiply(this.turn.setFromAxisAngle(Y, p.trunk.roll + bank))
    // Measured here because `grounded` drops out for single ticks on the way downhill.
    const gap = s.position.y - around.groundAt(s.position.x, s.position.z)
    this.rig.apply(p, around.groundAt, (1 - swim) * (1 - between(0.06, 0.3, gap)))

    this.centre.set(s.position.x, s.position.y + (1 - s.prone) * PIVOT * size, s.position.z)
    // Lying flat, the eye sits a little high and back so that the reaching hands stay in view.
    const lying = swim * (1 - e.upright)
    this.offset.set(0, 0.55 - 0.21 * lying, -0.13 + lying * (0.46 - 0.17 * e.under))
    this.turn.setFromAxisAngle(Y, s.yaw)
    this.eye
      .copy(this.offset)
      .applyAxisAngle(X, -(tilt - p.trunk.lean))
      .applyQuaternion(this.turn)
      .multiplyScalar(size)
      .add(this.centre)

    Object.assign(this.last, { x: s.position.x, z: s.position.z, yaw: s.yaw, pitch: s.pitch })
    this.fresh = false
  }

  private swimPose(s: Readonly<Swimmer>, time: number, speed: number): void {
    const e = this.ease
    const { water, stroke, other } = this
    clips.tread(water, time)
    if (e.under > 0) {
      clips.hover(other, time)
      mixPose(water, other, e.under)
    }
    if (e.moving > 0 && e.under < 1) {
      clips.freestyle(stroke, s.phase, e.effort)
      if (this.inside) {
        // A flatter, lower recovery keeps the arms from sweeping through the view.
        stroke.trunk.roll *= 0.35
        for (const limb of [stroke.right, stroke.left]) {
          limb.handZ = min(limb.handZ, 0.02)
          limb.elbowZ = min(limb.elbowZ, 0.15)
        }
      }
      clips.breaststroke(other, s.phase)
      mixPose(stroke, other, e.breast)
      mixPose(water, stroke, e.moving * (1 - e.under))
    }
    if (e.under > 0) {
      clips.glide(other)
      mixPose(water, other, e.under * between(0.25, 0.8, speed))
      clips.dolphin(other, s.phase, e.effort)
      mixPose(water, other, e.under * e.moving)
    }
  }
}

function pickFeet({ footX, footY, footZ, kneeX, toe, level }: Pose['right']) {
  return { footX, footY, footZ, kneeX, toe, level }
}
