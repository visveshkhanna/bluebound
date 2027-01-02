import { finKick, giantStride, gripScooter } from './gearPose'
import { boatPose } from './boat'
import type { Carried } from '../boards'
import { Mate, type Held } from './crew'
import { Surfer } from './surf'
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu'
import type { Swimmer, Vec3 } from '../../sim/types'
import { idle, styleOf, type Strokes } from '../../sim/strokes'
import { ON_SAND, type Act, type Gesture, type Ground, type Manner, type Sex } from '../../people/manner'
import type { Surroundings } from './character'
import * as clips from './clips'
import type { Feel } from './clips'
import type { Clip, Motions } from './motion'
import { gesture, type Asked } from './gestures'
import { createPose, mixPose, type Pose } from './pose'
import { Posture, type Build } from './posture'
import { Expression } from './expression'
import { mixGrounded, onGround } from './rest'
import type { Rig } from './rig'
import { BONE, BONE_COUNT } from './skeleton'
import { armsFor, atRest, dice, stance, type Arms } from './stance'

const { PI, min, max, hypot, sin, cos, exp, abs } = Math
/** Seconds to get down onto the sand or back up. */
const GETTING_UP = 2
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
/** No joint turns faster than this, in radians a second, even where a reach folds over on itself. */
const QUICKEST = 15
const ARMS: readonly [number, number] = [BONE.clavR, BONE.tipsL + 1]

const between = (lo: number, hi: number, v: number) => {
  const t = min(1, max(0, (v - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}
const wrap = (a: number) => Math.atan2(sin(a), cos(a))

/** Metres from the hip joint out to a hand that swings past it. */
const CLEAR = 0.15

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
    step: 0, heading: 0, sand: 0, chair: 0, look: 0, lookYaw: 0, lookPitch: 0, calm: 0, launch: 0, tuck: 0, trail: 0, wade: 0, load: 0,
    right: 0, left: 0, bow: 0, reach: 0, stance: 0,
  }
  private readonly written: Posture
  private readonly paced = new Float32Array(BONE_COUNT * 4)
  private readonly spare: Posture
  private readonly pose_: Pose = createPose()
  private readonly other: Pose = createPose()
  private readonly water: Pose = createPose()
  private readonly stroke: Pose = createPose()
  private readonly sand: Pose = createPose()
  private readonly ground: Pose = createPose()
  /** Movement on and off the boat, eased so that one step of it runs into the next. */
  private readonly deck: Pose = createPose()
  private boarded = false
  /** Whether `sand` holds a pose to ease from. */
  private settled = false
  private readonly turn = new Quaternion()
  private readonly facing = new Quaternion()
  private readonly offset = new Vector3()
  private readonly scale = new Vector3()
  private readonly last = { x: 0, z: 0, yaw: 0, phase: 0, prone: 0 }
  private readonly feel: Feel = { hard: 0, cycle: 0, seed: 0 }
  private fresh = true
  inside = false
  /** Extra flesh at the hips, in metres, that hanging arms have to clear. */
  girth = 0
  private life: Expression | undefined
  private surfer: Surfer | undefined
  private mate: Mate | undefined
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
  /** An easy run and a hard one. Without them every speed uses the one in between. */
  private readonly gears: { jog: Clip; run: Clip; sprint: Clip } | undefined
  private gesture_: Gesture | undefined
  private arms: Arms = 'hang'
  /** Seconds since they last walked, swam or used their hands. */
  private idle = 0
  private readonly asked: Asked = { right: 0, left: 0, bow: 0, rate: 6 }
  private readonly aim = new Vector3()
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
    /** One of the crowd, who has more ways to stand, talk and run. */
    varied = false,
  ) {
    this.posture = new Posture(build)
    this.written = new Posture(build)
    this.spare = new Posture(build)
    const s = sex === 'man' ? 'M' : 'F'
    const get = (...names: string[]) => names.map((n) => motions[n]!)
    this.walks = { slow: motions[`stroll${s}`]!, walk: motions[`walk${s}`]!, run: motions.runM! }
    if (varied) this.gears = { jog: motions[`jog${s}`]!, run: motions[`run${s}`]!, sprint: motions[`sprint${s}`]! }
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
    if (varied) {
      this.clipsFor.stand = get(`idle1${s}`, `idle3${s}`, `idle2${s}`, `look${s}`)
      this.clipsFor.talk = get(`talk1${s}`, `talk3${s}`, `talk2${s}`)
      this.clipsFor.listen = get(`listen1${s}`, `idle3${s}`, `listen2${s}`, `idle1${s}`)
    }
    this.clip = this.clipsFor.stand[0]!
  }

  /** How far the face smiles, 0 to 1. */
  get smile(): number {
    return this.life?.smile ?? 0
  }

  reset(): void {
    this.fresh = true
    this.surfer = undefined
    this.mate = undefined
  }

  /** The board that this body carries or rides, as last drawn. */
  get board(): Carried | undefined {
    return this.surfer?.carried
  }

  /** The paddle that this body holds and where its fists are, as last drawn, on a craft. */
  get held(): Held | undefined {
    return this.mate?.held
  }

  /** True for a moment when a foot comes down. */
  get stepPhase(): number {
    return this.gait
  }

  /** Something to turn the head to, even while swimming. */
  glance: Vec3 | undefined

  pose(s: Readonly<Swimmer>, around: Surroundings, manner?: Manner): void {
    const { dt } = around
    const e = this.ease
    if (this.fresh) {
      Object.assign(this.last, { x: s.position.x, z: s.position.z, yaw: s.yaw, phase: s.phase, prone: s.prone })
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
    // Carried by a river, nobody walks.
    towards('speed', s.tube ? 0 : hypot(s.velocity.x, s.velocity.z), 12)
    towards('ahead', ahead, 8)
    towards('effort', s.effort, 6)
    towards('breast', s.stroke === 'breaststroke' ? 1 : 0, 3.5)
    towards('under', s.mode === 'underwater' ? 1 : 0, 5)
    towards('yawRate', s.tube ? 0 : wrap(turned) * rate, 8)
    // The legs follow the chest into a turn up or down.
    towards('lag', s.pitch, 2.1)
    if (s.phase < this.last.phase - 0.5) this.feel.cycle++
    const beats = ((s.phase - this.last.phase + 1) % 1) * rate
    const easy = (s.stroke === 'breaststroke' ? (s.mode === 'underwater' ? 0.42 : 0.6) : 0.52) * max(0.2, s.effort)
    towards('hard', s.effort > 0.1 && beats < 3 ? between(1.1, 1.4, beats / easy) : 0, 2.5)
    const swim = between(0, 1, s.prone)
    // Only way along the body counts: someone resting who floats upwards is not gliding.
    const along = max(0, ahead * cos(s.pitch) + s.velocity.y * sin(s.pitch))
    const act = s.vitals?.holding ? 'snorkel' : manner?.act ?? 'stand'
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

    const stroking = (s.own ? 1 - between(1.8, 3, idle(s.own)) : between(0.06, 0.4, s.effort)) * between(-0.3, 0.15, e.ahead + e.under)
    towards('moving', stroking, stroking > e.moving ? 3.5 : 2.2)
    towards('calm', act === 'float' ? 1 : 0, 1.5)

    // The body hangs upright when it rests, if the water is deep enough to hang in.
    const room = between(0.35, 1.0, s.position.y - around.groundAt(s.position.x, s.position.z))
    // Way carried from the last stroke is ridden out flat before the legs sink.
    towards('coast', (1 - e.moving) * between(0.35, 1, e.ahead) * (1 - e.under), 3)
    const restful = (1 - e.moving) * (1 - between(0.3, 0.9, along) * e.under) * (1 - e.coast)
    towards('reach', s.own && s.own.pull.since < 2.4 ? 1 : 0, s.own && s.own.pull.since < 1 ? 9 : 2)
    const fins = !!s.gear?.scooter || s.activity === 'scuba' || s.activity === 'snorkel'
    const lazy = act === 'snorkel' || act === 'float'
    towards('upright', lazy || fins ? 0 : restful * room * (1 - 0.45 * e.under), 2.4)
    const flat = PI / 2 - s.pitch - 0.05 * (1 - e.under)
    const lay = flat + (0.14 - flat) * e.upright
    const turning = max(-3.5, min(3.5, e.yawRate))
    const bank = turning * -0.16 * swim * e.moving
    // Someone setting off reaches ahead and slides into the water before the first pull.
    const setting = !s.passage && s.prone > 0 && s.prone < 1 && s.prone >= this.last.prone ? between(0.2, 0.8, ahead) * (1 - e.under) : 0
    towards('launch', setting, setting > e.launch ? 12 : 1.7)
    // Coming to their feet, they draw the knees under them first.
    const rising = s.prone < this.last.prone ? sin(PI * s.prone) : 0
    towards('tuck', rising, rising > e.tuck ? 14 : 5)

    const trailing = s.activity === 'freedive' && e.under > 0.9 && e.moving > 0.6 && e.duck < 0.05 ? 1 : 0
    e.trail = max(0, min(1, e.trail + (trailing ? dt / 2.2 : -dt / 0.9)))
    clips.idle(p, time)
    const fold = max(-0.22, min(1.25, (e.lag - s.pitch) * 1.35)) * swim * (1 - e.upright)
    // The arms lead a dive: they reach ahead as the body folds.
    const ducking = between(0.25, 0.7, fold)
    e.duck = ducking > e.duck ? e.duck + (ducking - e.duck) * settle(9) : max(ducking, e.duck - dt / 0.9)
    if (swim > 0) {
      if (fins && !s.own) finKick(this.water, s, e.effort, time)
      else this.swimPose(s, time, along)
      if (lazy) this.lazyPose(act, time, e.moving)
      if (s.gear?.scooter) gripScooter(this.water)
      mixPose(p, this.water, swim)
    }
    if (e.tuck > 0.002 && !s.passage) {
      p.trunk.flex += 0.2 * e.tuck
      for (const [limb, lead] of [[p.right, 1], [p.left, 0.55]] as const) {
        limb.footY += (-0.5 - 0.1 * (1 - lead) - limb.footY) * 0.8 * e.tuck
        limb.footZ += (-0.3 * lead - limb.footZ) * 0.8 * e.tuck
        limb.toe += (0.1 - limb.toe) * e.tuck
        limb.handX += 0.12 * e.tuck
      }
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
    const aboard = s.passage ? boatPose(p, this.other, s.passage, time, build, size) : 0
    if (s.activity === 'scuba' && s.passage?.phase === 'flight') giantStride(p)
    if (aboard > 0) {
      mixPose(this.deck, p, this.boarded ? settle(16) : 1)
      mixPose(p, this.deck, 1)
    }
    this.boarded = aboard > 0
    const { ride } = s
    if (!ride) this.surfer = undefined
    else this.surfer ??= new Surfer(build)
    const { surfer } = this
    const { crew } = s
    if (!crew) this.mate = undefined
    else this.mate ??= new Mate(build)
    const rider = this.mate ?? surfer
    const rides = crew ? this.mate!.update(s, crew, around.time, dt, size) : surfer && ride && ride.phase !== 'carry' ? surfer.update(s, ride, around.time, dt, size) : 0
    if (rides > 0) mixPose(p, rider!.pose, rides)
    const dive = s.passage?.dive && (s.passage.phase === 'flight' || s.passage.phase === 'glide')
    const lean = lay + ((dive ? PI / 2 - s.pitch : 0.12) - lay) * aboard
    const gathering = manner?.gesture === 'gather' && manner.since !== undefined && manner.gaze
    const elapsed = around.time - (manner?.since ?? around.time)
    const grasp = gathering ? between(0, 0.62, elapsed) * (1 - between(0.82, 1.52, elapsed)) : 0
    const crouch = grasp * (1 - swim) * (1 - aboard) * (1 - rides)
    if (crouch > 0) {
      onGround(this.ground, 'fours', hips, time, seed)
      this.ground.trunk.flex += 0.36
      mixGrounded(p, this.ground, crouch, hips)
    }
    const ring = s.tube ? between(0, 1, e.chair) : 0
    const tilt = swim * (lean + (-PI / 2 + 0.05 - lay) * e.calm) + p.trunk.lean * (1 - swim * e.calm) - 0.42 * ring
    p.trunk.turn += turning * 0.14 * swim
    p.trunk.bend += turning * (0.07 * swim - 0.05 * (1 - swim))
    p.trunk.pike += fold

    // Recorded poses give way before the body starts to tilt.
    const dry = (1 - crouch) * (1 - aboard) * (1 - rides) * (1 - swim) * (1 - between(0, 0.22, e.sand))
    towards('wade', between(0.3, 0.52, s.immersion) * (1 - e.chair), 6)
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
    if (rides > 0) {
      this.offset.lerp(rider!.middle, rides)
      this.facing.slerp(rider!.turn, rides)
    }
    this.root.compose(this.offset, this.facing, this.scale)

    const high = s.immersion * build.height - build.at[BONE.armR * 3 + 1]! - build.pivot
    // Standing about in shallow water, arms simply hang.
    const wading = e.wade * dry * max(between(0.05, 0.5, e.speed), between(-0.45, -0.2, high))
    if (dry < 1) {
      this.rig.apply(p, written, this.root, around.groundAt, 0)
      if (rides > 0 && rider!.reach(p, written, this.root)) {
        this.rig.apply(p, written, this.root, around.groundAt, 0)
        written.solve(BONE.clavR)
        rider!.reach(p, written, this.root, true)
        this.rig.apply(p, written, this.root, around.groundAt, 0)
      }
      hands(written, p, 0)
      if (dry <= 0) posture.copy(written)
      else posture.mix(written, 1 - dry)
    }
    if (wading > 0) {
      clips.wadeArms(this.other, this.gait, between(0.1, 0.6, e.speed), high, time)
      this.rig.apply(this.other, spare, this.root, around.groundAt, 0)
      hands(spare, this.other, 0)
      posture.mix(spare, wading * 0.9, ...ARMS)
    }
    this.stand(s, around, manner, seed, act, dry * (1 - wading), settle)
    this.hands(around, manner, seed, settle, crouch)
    if (ride?.phase === 'carry' && surfer) surfer.carry(ride, this.rig, posture, spare, this.root, s.yaw, size, this.girth, around.groundAt, around.time)
    if (crew?.phase === 'haul') this.mate!.drag(crew, this.rig, posture, spare, this.root, around.groundAt, around.time)
    posture.pace(this.paced, this.fresh ? Infinity : QUICKEST * dt, BONE.clavR, dry < 1 ? BONE.toesL + 1 : ARMS[1])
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

    if (grasp > 0 && gathering) {
      const target = this.aim.copy(gathering)
      this.offset.fromArray(posture.at, BONE.fingersR * 3).applyMatrix4(this.root)
      target.sub(this.offset).multiplyScalar(grasp)
      this.root.elements[12]! += target.x
      this.root.elements[13]! += target.y
      this.root.elements[14]! += target.z
      this.offset.fromArray(posture.at, BONE.lids * 3).applyMatrix4(this.root)
      this.eye.lerp(this.offset, grasp)
      this.centre.lerp(this.aim.setFromMatrixPosition(this.root), grasp)
    }
    if (rides > 0) {
      rider!.tie(posture, this.root)
      this.offset.fromArray(posture.at, BONE.head * 3)
      this.offset.y += 0.08
      this.offset.z -= 0.1
      this.eye.lerp(this.offset.applyMatrix4(this.root), rides)
      this.centre.lerp(this.offset.setFromMatrixPosition(this.root), rides)
    }
    if (ring > 0) {
      this.offset.fromArray(posture.at, BONE.head * 3)
      this.offset.y += 0.08
      this.offset.z -= 0.1
      this.eye.lerp(this.offset.applyMatrix4(this.root), ring)
      this.centre.y -= 0.5 * size * ring
    }
    Object.assign(this.last, { x: s.position.x, z: s.position.z, yaw: s.yaw, phase: s.phase, prone: s.prone })
    this.fresh = false
  }

  /** Lets the arms of someone who just stands find a place to rest, and now and then another. */
  private stand(s: Readonly<Swimmer>, around: Surroundings, manner: Manner | undefined, seed: number, act: Act, free: number, settle: (rate: number) => number): void {
    const { ease: e, posture, spare, other } = this
    const quiet = free > 0.99 && e.speed < 0.05 && e.chair < 0.01 && abs(e.yawRate) < 0.3 && !manner?.gesture && !s.ride && !s.crew && atRest(act)
    this.idle = quiet ? (this.fresh && manner ? 9 : this.idle + around.dt) : 0
    const way = this.idle > (manner ? 1 : 5) ? armsFor(seed, Math.floor((around.time + seed * 90) / (13 + 9 * seed))) : 'hang'
    const goal = way === this.arms && way !== 'hang' ? 1 : 0
    e.stance += (goal - e.stance) * settle(goal ? 2.6 : 4)
    if (e.stance < 0.01) {
      this.arms = way
      return
    }
    posture.solve()
    stance(other, this.arms, seed < 0.5 ? 'right' : 'left', posture, this.build, this.girth, around.time)
    this.rig.apply(other, spare, this.root, nowhere, 0)
    hands(spare, other, 0)
    const lead = seed < 0.5
    if (this.arms !== 'hip' || lead) posture.mix(spare, between(0, 1, e.stance), BONE.armR, BONE.clavL)
    if (this.arms !== 'hip' || !lead) posture.mix(spare, between(0, 1, e.stance), BONE.armL, BONE.hipR)
  }

  /** Lays a gesture over whatever the arms are doing. */
  private hands(around: Surroundings, manner: Manner | undefined, seed: number, settle: (rate: number) => number, crouch: number): void {
    const { ease: e, asked, other, spare, posture, aim } = this
    const kind = manner?.gesture
    if (kind) this.gesture_ = kind
    const last = this.gesture_
    if (!last) return
    const gaze = manner?.gaze
    if (gaze) {
      const c = BONE.chest
      aim.set(gaze.x, gaze.y, gaze.z).applyMatrix4(back.copy(this.root).invert())
      aim.set(aim.x - posture.at[c * 3]!, aim.y - posture.at[c * 3 + 1]! - 0.12, aim.z - posture.at[c * 3 + 2]!)
      aim.applyQuaternion(this.turn.fromArray(posture.turn, c * 4).invert()).normalize()
    }
    gesture(other, last, { t: around.time - (manner?.since ?? 0), time: around.time, seed, aim, act: manner?.act ?? 'stand' }, asked)
    if (crouch > 0) {
      const arm = other.right
      arm.handX *= 1 - crouch
      arm.handY += (-0.105 - arm.handY) * crouch
      arm.handZ += (-0.54 - arm.handZ) * crouch
    }
    if (!kind) asked.right = asked.left = asked.bow = 0
    for (const k of ['right', 'left', 'bow'] as const) e[k] += (asked[k] - e[k]) * settle(asked.rate)
    if (e.right + e.left + abs(e.bow) < 0.01) {
      if (!kind) this.gesture_ = undefined
      return
    }
    this.rig.apply(other, spare, this.root, nowhere, 0)
    hands(spare, other, 0)
    posture.mix(spare, between(0, 1, e.right), BONE.clavR, BONE.clavL)
    posture.mix(spare, between(0, 1, e.left), BONE.clavL, BONE.hipR)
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
    const { gears } = this
    const gear = gears ? between(2.2, 3, e.speed) + between(3.4, 4.5, e.speed) : 0
    const [low, high] = gears ? (gear > 1 ? [gears.run, gears.sprint] : [gears.jog, gears.run]) : [walks.run, walks.run]
    const up = gear > 1 ? gear - 1 : gear
    const runs = (of: (c: Clip) => number) => of(low) + (of(high) - of(low)) * up
    const natural = (1 - running) * ((1 - brisk) * speedOf(walks.slow) + brisk * speedOf(walks.walk)) + running * runs(speedOf)
    const length = (1 - running) * ((1 - brisk) * walks.slow.info.length + brisk * walks.walk.info.length) + running * runs((c) => c.info.length)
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
        low.apply(mixed, this.gait)
        spare.mix(mixed, running)
        if (up > 0) {
          high.apply(mixed, this.gait)
          spare.mix(mixed, running * up)
        }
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
    this.carry(around.time, seed, walking, running)
    return -0.05 * max(0, this.stride - 1) * dry - this.sitDrop * between(0, 1, e.chair)
  }

  /**
   * Gives a recorded pose the ease of someone at home in their body: weight on one leg, shoulders
   * down, arms hanging by the thighs, a breath in the chest, and eyes that lead a turn.
   */
  private carry(time: number, seed: number, walking: number, running: number): void {
    const { posture, rig, ease: e } = this
    const upright = 1 - between(0, 0.5, e.chair)
    const still = (1 - walking) * upright
    const wade = e.wade * upright
    const breath = sin(time * 1.55 + seed * 30)
    // Rests on one leg, then after a while on the other.
    e.load = Math.tanh(2.6 * sin(time * 0.31 + seed * 40 + 0.9)) * still
    const { load } = e
    const pace = 2 * PI * this.gait
    const push = wade * walking

    posture.solve()
    rig.hold(posture)
    posture.shift[0]! += 0.05 * load
    posture.shift[2]! -= 0.035 * push + 0.02 * running
    posture.shift[1]! -= 0.014 * abs(load) + 0.02 * push
    lean(posture, BONE.hips, -0.07 * push - 0.03 * running, 0.085 * load)
    // Turned a little towards the free leg, with the shoulders level against the hips.
    twist(posture, BONE.hips, 0.1 * load)
    const sway = 0.5 * sin(time * 0.47 + seed * 11) * still
    const row = -0.13 * cos(pace) * push
    for (const bone of [BONE.spine, BONE.ribs, BONE.chest]) {
      lean(posture, bone, (-0.14 * push - 0.05 * running + 0.016 * breath) / 3, (-0.15 * load + 0.02 * sway) / 3)
      twist(posture, bone, (-0.09 * load + row) / 3)
    }
    // The eyes go first and the rest of the body catches up.
    const lead = max(-0.8, min(0.8, e.yawRate / 7)) * upright
    twist(posture, BONE.neck, 0.28 * lead - 0.3 * row)
    twist(posture, BONE.head, 0.36 * lead + 0.05 * sway - 0.4 * row, 0.07 * push)
    lean(posture, BONE.head, 0, 0.05 * load)
    posture.solve()
    if (upright > 0) rig.release(posture, [max(0, -load), max(0, load)], [0.02 + 0.05 * dice(seed, 1), -0.05 + 0.17 * dice(seed, 2), 0.12 + 0.25 * dice(seed, 3)])

    const room = (this.sex === 'man' ? 0.145 : 0.108) + this.girth + 0.05 * wade
    for (const [side, sign] of [['R', 1], ['L', -1]] as const) {
      const at = (bone: number, axis: number) => posture.at[bone * 3 + axis]!
      const arm = BONE[`arm${side}`]
      const hand = BONE[`hand${side}`]
      const drop = at(arm, 1) - at(hand, 1)
      const out = (at(hand, 0) - at(BONE[`thigh${side}`], 0)) * sign
      // Only an arm that hangs is brought in. One that gestures is left alone.
      const long = this.build.arm[0] + this.build.arm[1]
      const hangs = between(0.55, 0.85, drop / long) * upright
      const inward = max(-0.1, min(0.13 + 0.4 * still, Math.atan2(out - room, max(0.2, drop)))) * hangs
      const low = (0.075 - 0.012 * breath) * upright
      lean(posture, BONE[`clav${side}`], 0, -low * sign)
      lean(posture, arm, (0.02 + 0.05 * sin(time * 0.39 + seed * 7 + sign)) * still * hangs, (low - inward - 0.13 * running) * sign)
      // No arm hangs straight, nor both alike.
      const bent = (0.16 + 0.2 * dice(seed, sign, 4)) * still * hangs
      lean(posture, BONE[`fore${side}`], bent, 0)
      twist(posture, BONE[`fore${side}`], 0.25 * still * hangs * sign)
      for (const bone of [BONE[`fingers${side}`], BONE[`tips${side}`]]) lean(posture, bone, 0, -0.16 * still * hangs * sign)
      if (running <= 0) continue
      // The elbow is drawn in, while the hand swings clear of the hip.
      const fore = BONE[`fore${side}`]
      const gap = () => {
        for (let bone = BONE[`clav${side}`]; bone <= hand; bone++) posture.solveBone(bone)
        return (at(hand, 0) - at(BONE[`thigh${side}`], 0)) * sign
      }
      lean(posture, fore, 0, 0.1 * running * sign)
      const beside = between(0.28, 0.16, at(hand, 1) - at(BONE.hips, 1)) * between(-0.2, -0.1, at(hand, 2) - at(BONE.hips, 2))
      const short = CLEAR - gap()
      if (short > 0) lean(posture, arm, 0, (short / max(0.25, at(arm, 1) - at(hand, 1))) * beside * running * sign)
    }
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
    const gaze = this.glance ?? manner?.gaze
    // Someone treading water has their head up and free.
    const busy = manner ? swim * (1 - e.upright) : swim
    if (gaze && (busy < 0.3 || this.glance)) {
      const x = gaze.x - s.position.x
      const z = gaze.z - s.position.z
      const a = wrap(Math.atan2(-x, -z) - s.yaw)
      if (abs(a) < 1.9 || this.glance) {
        goal = low > 0.5 && (this.sandWay === 'supine' || this.sandWay === 'prone') ? 0.3 : 1
        yaw = max(-1.25, min(1.25, a))
        const eye = s.position.y + s.height * (swim > 0.5 ? 0.08 : low > 0.5 ? 0.45 : 0.93)
        pitch = max(-0.5, min(0.5, Math.atan2(gaze.y - eye, hypot(x, z))))
      }
    }
    if (!gaze && this.idle > 1.5 && !this.inside) {
      // Somebody with nothing to do looks along the beach, one way and then another.
      const turn = Math.floor(time / 3.7 + seed * 31)
      const far = dice(seed, turn, 5) - 0.5
      goal = 1
      yaw = dice(seed, turn, 6) < 0.45 ? 0.25 * far : 1.5 * far
      pitch = -0.02 - 0.16 * dice(seed, turn, 7)
    }
    e.look += (goal - e.look) * (!gaze && this.idle > 1.5 ? settle * 0.6 : settle)
    e.lookYaw += (yaw - e.lookYaw) * settle
    e.lookPitch += (pitch - e.lookPitch) * settle
    if (e.look > 0.01) {
      twist(posture, BONE.neck, e.lookYaw * e.look * 0.35)
      twist(posture, BONE.head, e.lookYaw * e.look * 0.45, e.lookPitch * e.look * 0.7)
      if (this.idle > 0) for (const bone of [BONE.ribs, BONE.chest]) twist(posture, bone, e.lookYaw * e.look * 0.09)
    }
    const life = (this.life ??= new Expression(seed))
    life.update(dt, time, max(busy, between(0.5, 2, e.speed)), e.look)
    twist(posture, BONE.neck, 0, -0.4 * e.bow)
    twist(posture, BONE.head, life.headYaw, life.headPitch - 0.6 * e.bow)
    const side = max(-0.45, min(0.45, e.lookYaw * e.look * 0.25 + life.yaw))
    for (const bone of [BONE.eyeR, BONE.eyeL]) set(posture, bone, side, e.lookPitch * e.look * 0.2 + life.pitch)
    const shut = max(life.blink, this.ease.sand > 0.9 && this.sandWay === 'supine' ? 1 : 0, e.calm * 0.9)
    // Half closed against the sun when above water.
    set(posture, BONE.lids, 0, -0.62 * max(shut, 0.1 * (1 - e.under)))
    const voice = manner?.gesture === 'shout' ? 'laugh' : (manner?.act ?? 'stand')
    const speaking = voice === 'talk' ? max(0, sin(time * 9 + seed * 9) * sin(time * 2.3 + seed * 5) + 0.15) : voice === 'laugh' ? 0.7 : 0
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
        limb.handX = 0.05 + 0.03 * sin(time * 0.5 + offset)
        limb.handY = 0.5
        limb.handZ = -0.14
        limb.elbowX = 1
        limb.elbowZ = -0.1
        limb.curl = -0.25
        clips.facing(limb, 0, -0.3, -1)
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
        limb.handX = 0.35 + 0.04 * sin(time * 0.7 + offset)
        limb.handY = -0.34
        limb.handZ = 0.07
        limb.curl = -0.1
        clips.facing(limb, -0.2, 0, -1)
        limb.footX = 0.05
        limb.kneeX = 0.3
        limb.footY = -0.815 - 0.015 * sin(time * 0.9 + offset)
        limb.footZ = 0.07 + 0.04 * sin(time * 0.9 + offset)
        limb.toe = 0.9
      }
      mixPose(water, other, 1)
    }
  }

  /** The stroke of somebody who times their own: the arms and the legs each where they were asked to be. */
  private ownPose(s: Readonly<Swimmer>, own: Strokes, pose: Pose, legs: Pose): void {
    const { feel, ease } = this
    const style = styleOf(s)
    const at = s.legs ?? 0
    if (style === 'crawl') {
      clips.freestyle(pose, s.phase, 1, feel)
      clips.kickOnce(pose, at, 0.1)
    } else if (style === 'breast') {
      clips.breaststroke(pose, s.phase, feel)
      clips.breaststroke(legs, at, feel)
      clips.legsOf(pose, legs)
    } else {
      clips.underwaterBreaststroke(pose, s.phase, feel)
      if (style === 'frog') {
        clips.underwaterBreaststroke(legs, at, feel)
        clips.legsOf(pose, legs)
      } else {
        // Arms that are not asked for lie back along the body.
        if (ease.reach < 0.998) {
          clips.glide(legs)
          clips.trail(legs, 1)
          legs.trunk.nod = pose.trunk.nod
          mixPose(pose, legs, 1 - between(0, 1, ease.reach))
        }
        clips.kickOnce(pose, at, own.kick.since < own.kick.lasts ? 0.14 : 0.05)
      }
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
    if (e.launch > 0.002) {
      clips.glide(other)
      mixPose(water, other, between(0, 1, e.launch))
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
      if (s.own) this.ownPose(s, s.own, stroke, other)
      mixPose(water, stroke, e.moving * (1 - e.under) * (1 - between(0.05, 0.6, e.launch)))
    }
    if (e.under > 0) {
      clips.glide(other)
      mixPose(water, other, e.under * between(0.25, 0.8, speed))
      clips.flutterKick(other, s.phase, e.effort, feel)
      if (this.inside) {
        // Arms held out ahead would hang motionless across the view.
        for (const limb of [other.right, other.left]) Object.assign(limb, { handX: 0.05, handY: -0.52, handZ: -0.03, elbowX: 0.5, elbowZ: 0.8 })
      }
      // Once well under way, a freediver lays the arms back along the body.
      if (e.trail > 0 && !this.inside) clips.trail(other, between(0, 1, e.trail))
      clips.underwaterBreaststroke(stroke, s.phase, feel)
      mixPose(other, stroke, e.breast)
      if (s.own) this.ownPose(s, s.own, other, stroke)
      mixPose(water, other, e.under * e.moving)
      // On the way up to breathe the face looks for the light and the hands come down.
      const up = e.under * between(0.2, 0.7, s.pitch)
      water.trunk.nod -= 0.5 * up
      water.trunk.flex -= 0.12 * up
    }
    if (e.duck > 0) {
      clips.glide(other)
      const legs = { ...water.right }
      const left = { ...water.left }
      mixPose(water, other, between(0, 0.7, e.duck) * (1 - e.breast * 0.6))
      for (const [limb, kept] of [[water.right, legs], [water.left, left]] as const)
        for (const k of ['footX', 'footY', 'footZ', 'kneeX', 'kneeY', 'toe', 'level'] as const) limb[k] = kept[k]
    }
  }
}

const nowhere = () => -1e3
const back = new Matrix4()
const q = new Quaternion()
const r = new Quaternion()
/** Adds a turn to a bone: left by `yaw`, then up by `pitch`. */
function twist(posture: Posture, bone: number, yaw: number, pitch = 0): void {
  q.setFromAxisAngle(Y, yaw)
  if (pitch) q.multiply(r.setFromAxisAngle(X, pitch))
  q.multiply(r.fromArray(posture.local, bone * 4)).toArray(posture.local, bone * 4)
}
/** Adds a tilt to a bone: back by `pitch`, and the right side up by `roll`. */
function lean(posture: Posture, bone: number, pitch: number, roll: number): void {
  q.setFromAxisAngle(CURL, roll)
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
    q.setFromAxisAngle(CURL, -max(0, curl) * sign * 0.2)
    // A flat hand lays the thumb beside the fingers.
    const flat = min(1, max(0, -curl) * 3)
    q.multiply(r.setFromAxisAngle(PALM[side], sign * 0.35 * flat)).multiply(r.setFromAxisAngle(ALONG[side], sign * 0.6 * flat))
    q.toArray(posture.local, BONE[`thumb${side}`] * 4)
  }
}
const CURL = new Vector3(0, 0, 1)
/** The way each palm faces as modelled. */
const PALM = { R: new Vector3(-0.76, -0.65, 0), L: new Vector3(0.76, -0.65, 0) }
/** The way the fingers point as modelled. */
const ALONG = { R: new Vector3(0.65, -0.76, 0), L: new Vector3(-0.65, -0.76, 0) }
