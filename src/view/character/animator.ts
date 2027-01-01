import { boatPose } from './boat'
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu'
import type { Swimmer } from '../../sim/types'
import { ON_SAND, type Act, type Ground, type Manner, type Sex } from '../../people/manner'
import type { Surroundings } from './character'
import * as clips from './clips'
import type { Feel } from './clips'
import type { Clip, Motions } from './motion'
import { createPose, mixPose, type Pose } from './pose'
import { Posture, type Build } from './posture'
import { Expression } from './expression'
import { mixGrounded, onGround } from './rest'
import type { Rig } from './rig'
import { BONE } from './skeleton'

const { PI, min, max, hypot, sin, cos, exp, abs } = Math
/** Seconds to get down onto the sand or back up. */
const GETTING_UP = 2
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const ARMS: readonly [number, number] = [BONE.clavR, BONE.tipsL + 1]

const between = (lo: number, hi: number, v: number) => {
  const t = min(1, max(0, (v - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}
const wrap = (a: number) => Math.atan2(sin(a), cos(a))

const CHAIR: Act = 'chair'

/** Turns simulation state into a posture: recorded movement on land, written poses in water. */
export class Animator {
  readonly posture: Posture
  /** Places the body in the world. */
  readonly root = new Matrix4()
  readonly centre = new Vector3()
  readonly eye = new Vector3()
  /** Eases every change, so that no state starts or ends with a jump. */
  readonly ease = {
    speed: 0, moving: 0, ahead: 0, breast: 0, under: 0, upright: 1, yawRate: 0, effort: 0, hard: 0, coast: 0, lag: 0, duck: 0,
    step: 0, heading: 0, sand: 0, chair: 0, look: 0, lookYaw: 0, lookPitch: 0, calm: 0,
  }
  private readonly written: Posture
  private readonly spare: Posture
  private readonly pose_: Pose = createPose()
  private readonly other: Pose = createPose()
  private readonly water: Pose = createPose()
  private readonly stroke: Pose = createPose()
  private readonly sand: Pose = createPose()
  private readonly ground: Pose = createPose()
  /** Whether `sand` holds a pose to ease from. */
  private settled = false
  private readonly turn = new Quaternion()
  private readonly facing = new Quaternion()
  private readonly offset = new Vector3()
  private readonly scale = new Vector3()
  private readonly last = { x: 0, z: 0, yaw: 0, phase: 0 }
  private readonly feel: Feel = { hard: 0, cycle: 0, seed: 0 }
  private fresh = true
  inside = false
  private life: Expression | undefined
  /** Strides walked, driven by distance so that planted feet do not slide. */
  private gait = 0
  private act: Act = 'stand'
  private sandWay: Ground = 'knees'
  private clip: Clip
  private clipTime = 0
  private before: Clip | undefined
  private beforeTime = 0
  private fade = 1
  private turnNo = 0
  private readonly walks: { slow: Clip; walk: Clip; run: Clip }
  private readonly clipsFor: Record<'stand' | 'talk' | 'listen' | 'laugh' | 'wave' | 'fidget', readonly Clip[]>
  private readonly sit: Clip
  /** How far the recorded sitter has to come down for the feet to touch the ground. */
  private readonly sitDrop: number
  /** Height of the seat above the soles when in a chair, as modelled. */
  readonly seat: number

  constructor(
    readonly sex: Sex,
    readonly build: Build,
    private readonly rig: Rig,
    motions: Motions,
  ) {
    this.posture = new Posture(build)
    this.written = new Posture(build)
    this.spare = new Posture(build)
    const s = sex === 'man' ? 'M' : 'F'
    const get = (...names: string[]) => names.map((n) => motions[n]!)
    this.walks = { slow: motions[`stroll${s}`]!, walk: motions[`walk${s}`]!, run: motions.runM! }
    this.sit = motions[`sit${s}`]!
    this.sit.apply(this.spare, 0)
    this.spare.solve()
    const { at } = this.spare
    const foot = (bone: number) => at[bone * 3 + 1]! - build.at[bone * 3 + 1]!
    this.sitDrop = min(foot(BONE.footR), foot(BONE.footL), foot(BONE.toesR), foot(BONE.toesL))
    this.seat = at[BONE.hips * 3 + 1]! + build.pivot - this.sitDrop - 0.1
    this.clipsFor = {
      stand: get(`idle1${s}`, `idle2${s}`),
      talk: get(`talk1${s}`, `talk2${s}`),
      listen: get(`listen1${s}`, `idle1${s}`),
      laugh: get(`laugh${s}`),
      wave: get(`wave${s}`),
      fidget: s === 'M' ? get('stretchM', 'idle2M') : get('hairF', 'idle2F'),
    }
    this.clip = this.clipsFor.stand[0]!
  }

  /** How far the face smiles, 0 to 1. */
  get smile(): number {
    return this.life?.smile ?? 0
  }

  reset(): void {
    this.fresh = true
  }

  /** True for a moment when a foot comes down. */
  get stepPhase(): number {
    return this.gait
  }

  pose(s: Readonly<Swimmer>, around: Surroundings, manner?: Manner): void {
    const { dt } = around
    const e = this.ease
    if (this.fresh) {
      Object.assign(this.last, { x: s.position.x, z: s.position.z, yaw: s.yaw, phase: s.phase })
      e.lag = s.pitch
      if (manner) this.gait = manner.seed
    }
    const settle = (rate: number) => (this.fresh ? 1 : 1 - exp(-rate * dt))
    const towards = (key: keyof typeof e, goal: number, rate: number) => (e[key] += (goal - e[key]) * settle(rate))
    const dx = s.position.x - this.last.x
    const dz = s.position.z - this.last.z
    const ahead = -s.velocity.x * sin(s.yaw) - s.velocity.z * cos(s.yaw)
    const aside = s.velocity.x * cos(s.yaw) - s.velocity.z * sin(s.yaw)
    const turned = s.yaw - this.last.yaw
    const rate = dt > 0 ? 1 / dt : 0
    towards('speed', hypot(s.velocity.x, s.velocity.z), 12)
    towards('ahead', ahead, 8)
    towards('effort', s.effort, 6)
    towards('breast', s.stroke === 'breaststroke' ? 1 : 0, 5)
    towards('under', s.mode === 'underwater' ? 1 : 0, 5)
    towards('yawRate', wrap(turned) * rate, 8)
    // The legs follow the chest into a turn up or down.
    towards('lag', s.pitch, 2.1)
    if (s.phase < this.last.phase - 0.5) this.feel.cycle++
    const beats = ((s.phase - this.last.phase + 1) % 1) * rate
    const easy = (s.stroke === 'breaststroke' ? (s.mode === 'underwater' ? 0.42 : 0.6) : 0.52) * max(0.2, s.effort)
    towards('hard', s.effort > 0.1 && beats < 3 ? between(1.1, 1.4, beats / easy) : 0, 2.5)
    const swim = between(0, 1, s.prone)
    const along = hypot(s.velocity.x, s.velocity.y, s.velocity.z)
    const act = manner?.act ?? 'stand'
    const seed = manner?.seed ?? 0
    const time = around.time + seed * 50
    this.feel.hard = e.hard
    this.feel.seed = seed

    const { posture, written, spare, build } = this
    const p = this.pose_
    const size = s.height / build.height
    const hips = build.pivot - 0.205

    // Sitting and lying are entered and left through the written poses.
    const sand = ON_SAND.has(act)
    if (sand) this.sandWay = act as Ground
    const down = sand ? 1 : 0
    e.sand = this.fresh ? down : e.sand + max(-dt / GETTING_UP, min(dt / GETTING_UP, down - e.sand))
    towards('chair', act === CHAIR ? 1 : 0, 2.6)
    const low = between(0, 1, e.sand)

    const stroking = between(0.06, 0.4, s.effort) * between(-0.3, 0.15, e.ahead + e.under)
    towards('moving', stroking, stroking > e.moving ? 3.5 : 2.2)
    towards('calm', act === 'float' ? 1 : 0, 1.5)

    // The body hangs upright when it rests, if the water is deep enough to hang in.
    const room = between(0.35, 1.0, s.position.y - around.groundAt(s.position.x, s.position.z))
    // Way carried from the last stroke is ridden out flat before the legs sink.
    towards('coast', (1 - e.moving) * between(0.35, 1, e.ahead) * (1 - e.under), 3)
    const restful = (1 - e.moving) * (1 - between(0.3, 0.9, along) * e.under) * (1 - e.coast)
    const lazy = act === 'snorkel' || act === 'float'
    towards('upright', lazy ? 0 : restful * room * (1 - 0.45 * e.under), 2.4)
    const flat = PI / 2 - s.pitch - 0.05 * (1 - e.under)
    const lay = flat + (0.14 - flat) * e.upright
    const bank = e.yawRate * -0.16 * swim * e.moving

    clips.idle(p, time)
    const fold = max(-0.22, min(1.25, (e.lag - s.pitch) * 1.35)) * swim * (1 - e.upright)
    // Arms press down past the hips as the body folds, and only then reach ahead again.
    const ducking = between(0.25, 0.7, fold)
    e.duck = ducking > e.duck ? e.duck + (ducking - e.duck) * settle(9) : max(ducking, e.duck - dt / 0.9)
    if (swim > 0) {
      this.swimPose(s, time, along)
      if (lazy) this.lazyPose(act, time, e.moving)
      mixPose(p, this.water, swim)
    }
    if (low > 0) {
      onGround(this.ground, this.sandWay, hips, time, seed)
      mixGrounded(this.sand, this.ground, this.settled ? settle(2.6) : 1, hips)
      // Down by way of sitting, or of hands and knees.
      const fours = this.sandWay === 'prone'
      const first = between(0.1, 0.62, e.sand)
      onGround(this.ground, fours ? 'fours' : 'knees', hips, time, seed)
      mixGrounded(p, this.ground, first, hips, fours ? 0 : 2.4 * first * (1 - first))
      mixGrounded(p, this.sand, between(0.55, 1, e.sand), hips)
    }
    this.settled = low > 0
    const aboard = s.passage ? boatPose(p, this.other, s.passage, time, build) : 0
    const dive = s.passage?.dive && (s.passage.phase === 'flight' || s.passage.phase === 'glide')
    const lean = lay + ((dive ? PI / 2 - s.pitch : 0.12) - lay) * aboard
    const tilt = swim * (lean + (-PI / 2 + 0.05 - lay) * e.calm) + p.trunk.lean * (1 - swim * e.calm)
    p.trunk.turn += e.yawRate * 0.1
    p.trunk.bend += e.yawRate * -0.05 * (1 - swim)
    p.trunk.bend += e.yawRate * 0.07 * swim
    p.trunk.pike += fold

    // Recorded poses give way before the body starts to tilt.
    const dry = (1 - aboard) * (1 - swim) * (1 - between(0, 0.22, e.sand))
    const landRise = dry > 0 ? this.land(s, around, dx, dz, aside, act, seed, dry) : 0

    // Someone treading water floats with the chin at the surface.
    const sunk = lazy ? 0 : 0.2 * e.upright * swim * (1 - e.under)
    // Root first, since hands and feet are placed against the ground.
    const rise = p.trunk.rise * (1 - dry) + landRise * dry - sunk
    this.scale.setScalar(size)
    this.offset.set(s.position.x, s.position.y + ((1 - s.prone) * build.pivot + rise) * size, s.position.z)
    this.facing
      .setFromAxisAngle(Y, s.yaw)
      .multiply(this.turn.setFromAxisAngle(X, -tilt))
      .multiply(this.turn.setFromAxisAngle(Y, p.trunk.roll * (1 - dry) + bank))
    this.root.compose(this.offset, this.facing, this.scale)

    const wading = between(0.22, 0.5, s.immersion) * dry * (1 - e.chair)
    if (dry < 1) {
      this.rig.apply(p, written, this.root, around.groundAt, 0)
      hands(written, p, 0.3 * (1 - swim))
      if (dry <= 0) posture.copy(written)
      else posture.mix(written, 1 - dry)
    }
    if (wading > 0) {
      clips.wadeArms(this.other, this.gait, between(0.1, 0.6, e.speed))
      this.rig.apply(this.other, spare, this.root, around.groundAt, 0)
      hands(spare, this.other, 0.15)
      posture.mix(spare, wading * 0.8, ...ARMS)
    }
    this.face(s, around, manner, seed, swim, low)
    posture.solve()
    // Measured here because `grounded` drops out for single ticks on the way downhill.
    const gap = s.position.y - around.groundAt(s.position.x, s.position.z)
    if (dry > 0.5 && gap < 0.3) this.rig.plant(posture, this.root, around.groundAt, 1 + (this.stride - 1) * dry)
    posture.spread()

    this.centre.set(s.position.x, s.position.y + ((1 - s.prone) * build.pivot - sunk) * size, s.position.z)
    // Lying flat, the eye sits a little high and back so that the reaching hands stay in view.
    const lying = swim * (1 - e.upright)
    this.offset.set(0, 0.55 - 0.21 * lying, -0.13 + lying * (0.46 - 0.17 * e.under))
    this.turn.setFromAxisAngle(Y, s.yaw)
    this.eye
      .copy(this.offset)
      .applyAxisAngle(X, -swim * lean)
      .applyQuaternion(this.turn)
      .multiplyScalar(size)
      .add(this.centre)

    Object.assign(this.last, { x: s.position.x, z: s.position.z, yaw: s.yaw, phase: s.phase })
    this.fresh = false
  }

  /** How much longer or shorter than recorded each step is. */
  private stride = 1

  /** Recorded movement: standing about, gestures, walking and running. Returns the lift of the body. */
  private land(
    s: Readonly<Swimmer>, around: Surroundings, dx: number, dz: number, aside: number, act: Act, seed: number, dry: number,
  ): number {
    const { dt } = around
    const e = this.ease
    const { posture, spare, walks, build } = this
    const settle = (rate: number) => (this.fresh ? 1 : 1 - exp(-rate * dt))
    this.gesture(act, seed, dt)
    this.clip.apply(posture, this.clipTime / this.clip.info.duration)
    if (this.before && this.fade < 1) {
      this.before.apply(spare, this.beforeTime / this.before.info.duration)
      posture.mix(spare, 1 - between(0, 1, this.fade))
    }
    if (e.chair > 0.002) {
      this.sit.apply(spare, (around.time + seed * 9) / this.sit.info.duration)
      posture.mix(spare, between(0, 1, e.chair))
    }

    // Feet shuffle while the body turns on the spot.
    const spin = between(0.5, 2.2, abs(e.yawRate)) * (1 - between(0.1, 0.5, e.speed))
    const walking = max(between(0.05, 0.45, e.speed), 0.45 * spin)
    const running = between(1.9, 2.9, e.speed)
    const brisk = between(0.65, 1.1, e.speed)
    const speedOf = (c: Clip) => c.info.length / c.info.duration
    const natural = (1 - running) * ((1 - brisk) * speedOf(walks.slow) + brisk * speedOf(walks.walk)) + running * speedOf(walks.run)
    const length = (1 - running) * ((1 - brisk) * walks.slow.info.length + brisk * walks.walk.info.length) + running * walks.run.info.length
    // Faster than recorded means longer steps as well as quicker ones.
    const reach = min(1.3, max(0.55, max(0.2, e.speed) / natural)) ** 0.55
    const size = s.height / build.height
    const backwards = e.ahead < -0.1 && abs(e.ahead) > abs(aside) ? -1 : 1
    this.gait += (backwards * hypot(dx, dz)) / (length * reach * size) + spin * dt * 0.75
    this.stride = 1 + (reach - 1) * walking

    if (walking > 0) {
      walks.slow.apply(spare, this.gait)
      const mixed = this.written
      if (brisk > 0) {
        walks.walk.apply(mixed, this.gait)
        spare.mix(mixed, brisk)
      }
      if (running > 0) {
        walks.run.apply(mixed, this.gait)
        spare.mix(mixed, running)
      }
      posture.mix(spare, walking)
    }
    // Going sideways, the legs face the way they travel more than the chest does.
    const slant = e.speed > 0.2 ? max(-0.9, min(0.9, Math.atan2(-aside * backwards, abs(e.ahead) + 0.05))) * walking : 0
    e.heading += (slant - e.heading) * settle(7)
    if (abs(e.heading) > 0.01) {
      twist(posture, BONE.hips, e.heading)
      for (const bone of [BONE.spine, BONE.ribs, BONE.chest]) twist(posture, bone, -e.heading / 3)
    }
    return -0.05 * max(0, this.stride - 1) * dry - this.sitDrop * between(0, 1, e.chair)
  }

  /** Moves from one recording to the next with a cross-fade, never repeating in step with others. */
  private gesture(act: Act, seed: number, dt: number): void {
    const kind = act in this.clipsFor ? (act as keyof typeof this.clipsFor) : 'stand'
    const pick = () => {
      const from = this.clipsFor[kind]
      return from[Math.floor(seed * 97 + this.turnNo * 1.618) % from.length]!
    }
    if (this.fresh) {
      this.act = kind
      this.clip = pick()
      this.clipTime = seed * this.clip.info.duration
      this.fade = 1
    }
    this.clipTime += dt * (0.92 + 0.16 * seed)
    this.beforeTime += dt
    this.fade = min(1, this.fade + dt / 0.7)
    const ended = this.clipTime > this.clip.info.duration
    if (this.act === kind && !ended) return
    this.act = kind
    this.turnNo++
    const next = pick()
    if (next === this.clip) {
      if (ended) this.clipTime -= this.clip.info.duration
      return
    }
    this.before = this.clip
    this.beforeTime = this.clipTime
    this.clip = next
    this.clipTime = 0
    this.fade = 0
  }

  /** Blinking, looking about, and the jaw of someone talking. */
  private face(s: Readonly<Swimmer>, around: Surroundings, manner: Manner | undefined, seed: number, swim: number, low: number): void {
    const { posture, ease: e } = this
    const { dt, time } = around
    const settle = 1 - exp(-4 * dt)
    let goal = 0
    let yaw = 0
    let pitch = 0
    const gaze = manner?.gaze
    if (gaze && swim < 0.3) {
      const x = gaze.x - s.position.x
      const z = gaze.z - s.position.z
      const a = wrap(Math.atan2(-x, -z) - s.yaw)
      if (abs(a) < 1.9) {
        goal = low > 0.5 && (this.sandWay === 'supine' || this.sandWay === 'prone') ? 0.3 : 1
        yaw = max(-1.25, min(1.25, a))
        const eye = s.position.y + s.height * (low > 0.5 ? 0.45 : 0.93)
        pitch = max(-0.5, min(0.5, Math.atan2(gaze.y - eye, hypot(x, z))))
      }
    }
    e.look += (goal - e.look) * settle
    e.lookYaw += (yaw - e.lookYaw) * settle
    e.lookPitch += (pitch - e.lookPitch) * settle
    if (e.look > 0.01) {
      twist(posture, BONE.neck, e.lookYaw * e.look * 0.35)
      twist(posture, BONE.head, e.lookYaw * e.look * 0.45, e.lookPitch * e.look * 0.7)
    }
    const life = (this.life ??= new Expression(seed))
    life.update(dt, time, max(swim, between(0.5, 2, e.speed)), e.look)
    twist(posture, BONE.head, life.headYaw, life.headPitch)
    const side = max(-0.45, min(0.45, e.lookYaw * e.look * 0.25 + life.yaw))
    for (const bone of [BONE.eyeR, BONE.eyeL]) set(posture, bone, side, e.lookPitch * e.look * 0.2 + life.pitch)
    const shut = max(life.blink, this.ease.sand > 0.9 && this.sandWay === 'supine' ? 1 : 0, e.calm * 0.9)
    // Half closed against the sun when above water.
    set(posture, BONE.lids, 0, -0.62 * max(shut, 0.1 * (1 - e.under)))
    const speaking = this.act === 'talk' ? max(0, sin(time * 9 + seed * 9) * sin(time * 2.3 + seed * 5) + 0.15) : this.act === 'laugh' ? 0.7 : 0
    set(posture, BONE.jaw, 0, -0.1 * speaking)
  }

  private lazyPose(act: Act, time: number, moving: number): void {
    const { water, other } = this
    if (act === 'snorkel') {
      // Face down, arms loose, a slow kick from the hips.
      clips.glide(other)
      const kick = time * (2.4 + 2.2 * moving)
      for (const [limb, offset] of [[other.right, 0], [other.left, PI]] as const) {
        limb.footZ = 0.02 + (0.06 + 0.06 * moving) * sin(kick + offset)
        limb.footY = -0.815 + 0.012 * cos(kick + offset)
        limb.toe = 1.1 + 0.2 * cos(kick + offset)
        limb.footX = 0.02
        limb.handX = 0.13 + 0.03 * sin(time * 0.5 + offset)
        limb.handY = 0.33
        limb.handZ = -0.2
        limb.elbowX = 1
        limb.elbowZ = -0.1
      }
      other.trunk.nod = -0.3
      other.trunk.rise = 0.05
      other.trunk.turn = 0.25 * sin(time * 0.31)
      mixPose(water, other, 1)
    } else {
      onGround(other, 'supine', 0, time, 0)
      other.trunk.lean = 0
      // The chest and face ride above the water.
      other.trunk.rise = 0.11 + 0.02 * sin(time * 1.1)
      other.trunk.nod = -0.05
      for (const [limb, offset] of [[other.right, 0], [other.left, 2]] as const) {
        limb.handX = 0.42
        limb.handY = -0.18 + 0.05 * sin(time * 0.7 + offset)
        limb.handZ = 0.02
        limb.footX = 0.1
        limb.footZ = 0.05 * sin(time * 0.9 + offset)
        limb.toe = 0.9
      }
      mixPose(water, other, 1)
    }
  }

  private swimPose(s: Readonly<Swimmer>, time: number, speed: number): void {
    const e = this.ease
    const { water, stroke, other, feel } = this
    clips.tread(water, time)
    if (e.under > 0) {
      clips.hover(other, time)
      mixPose(water, other, e.under)
    }
    if (e.coast > 0) {
      clips.glide(other)
      mixPose(water, other, e.coast)
    }
    if (e.moving > 0 && e.under < 1) {
      clips.freestyle(stroke, s.phase, e.effort, feel)
      if (this.inside) {
        // A flatter, lower recovery keeps the arms from sweeping through the view.
        stroke.trunk.roll *= 0.5
        stroke.trunk.twist *= 0.5
        for (const limb of [stroke.right, stroke.left]) {
          limb.handZ = min(limb.handZ, 0.02)
          limb.elbowZ = min(limb.elbowZ, 0.15)
        }
      }
      clips.breaststroke(other, s.phase, feel)
      // The eye does not rise with the chest, which would come up into view.
      if (this.inside) Object.assign(other.trunk, { flex: -0.03, lean: 0, rise: 0 })
      mixPose(stroke, other, e.breast)
      mixPose(water, stroke, e.moving * (1 - e.under))
    }
    if (e.under > 0) {
      clips.glide(other)
      mixPose(water, other, e.under * between(0.25, 0.8, speed))
      clips.flutterKick(other, s.phase, e.effort, feel)
      if (this.inside) {
        // Arms held out ahead would hang motionless across the view.
        for (const limb of [other.right, other.left]) Object.assign(limb, { handX: 0.05, handY: -0.52, handZ: -0.03, elbowX: 0.5, elbowZ: 0.8 })
      }
      clips.underwaterBreaststroke(stroke, s.phase, feel)
      mixPose(other, stroke, e.breast)
      mixPose(water, other, e.under * e.moving)
      // On the way up to breathe the face looks for the light and the hands come down.
      const up = e.under * between(0.2, 0.7, s.pitch)
      water.trunk.nod -= 0.5 * up
      water.trunk.flex -= 0.12 * up
    }
    if (e.duck > 0) {
      const gone = 1 - e.duck
      clips.duck(other, between(0, 0.35, gone))
      const legs = { ...water.right }
      const left = { ...water.left }
      mixPose(water, other, between(0, 0.3, e.duck) * (1 - e.breast * 0.6))
      for (const [limb, kept] of [[water.right, legs], [water.left, left]] as const)
        for (const k of ['footX', 'footY', 'footZ', 'kneeX', 'kneeY', 'toe', 'level'] as const) limb[k] = kept[k]
    }
  }
}

const q = new Quaternion()
const r = new Quaternion()
/** Adds a turn to a bone: left by `yaw`, then up by `pitch`. */
function twist(posture: Posture, bone: number, yaw: number, pitch = 0): void {
  q.setFromAxisAngle(Y, yaw)
  if (pitch) q.multiply(r.setFromAxisAngle(X, pitch))
  q.multiply(r.fromArray(posture.local, bone * 4)).toArray(posture.local, bone * 4)
}
function set(posture: Posture, bone: number, yaw: number, pitch: number): void {
  q.setFromAxisAngle(Y, yaw).multiply(r.setFromAxisAngle(X, pitch)).toArray(posture.local, bone * 4)
}

/** Closes the fingers by as much as the pose says, and `more`. */
function hands(posture: Posture, pose: Pose, more: number): void {
  for (const [side, sign, limb] of [['R', 1, pose.right], ['L', -1, pose.left]] as const) {
    const curl = limb.curl + more
    // Fingers hang down and out in the model, so they close about an axis that runs front to back.
    q.setFromAxisAngle(CURL, -curl * sign * 0.8)
    q.toArray(posture.local, BONE[`fingers${side}`] * 4)
    q.setFromAxisAngle(CURL, -curl * sign * 1.1)
    q.toArray(posture.local, BONE[`tips${side}`] * 4)
    q.setFromAxisAngle(CURL, -curl * sign * 0.2).toArray(posture.local, BONE[`thumb${side}`] * 4)
  }
}
const CURL = new Vector3(0, 0, 1)
