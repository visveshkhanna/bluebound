import { Quaternion, Vector3 } from 'three/webgpu'
import { rest, sample, type Limb, type Pose, type Track } from './pose'
import { reach } from './rig'

const { sin, cos, min, max, floor, PI } = Math
const TAU = 2 * PI
const scratch: number[] = []
/** Curl of a hand held flat to press on water. The fingers were modelled at rest, a little closed. */
const PADDLE = -0.33
/** Curl of a hand with nothing to press on. */
const LOOSE = -0.12

/** How a swimmer is swimming just now, so that no two strokes are quite the same. */
export interface Feel {
  /** 0 for easy swimming, 1 for a hard effort. */
  hard: number
  /** Strokes taken so far. */
  cycle: number
  /** Sets one swimmer apart from the next, 0 to 1. */
  seed: number
}
const STEADY: Feel = { hard: 0.3, cycle: 0, seed: 0 }

const between = (lo: number, hi: number, v: number) => {
  const t = min(1, max(0, (v - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}
const chance = (n: number, seed: number) => {
  const v = sin(n * 127.1 + seed * 311.7 + 1.3) * 43758.5453
  return v - floor(v)
}
/** Drifts between -1 and 1 from one cycle to the next. */
const wander = (at: number, feel: Feel, kind: number) => {
  const n = floor(at)
  return 2 * (chance(n, feel.seed + kind) + (chance(n + 1, feel.seed + kind) - chance(n, feel.seed + kind)) * between(0, 1, at - n)) - 1
}

/**
 * Rows of [phase, hand x y z, elbow x y z, wrist, palm x y z, curl], where `palm` is the way the palm
 * faces. Turns those last three into the angle of the forearm.
 */
function aim(rows: Track): Track {
  const solved = { upper: new Quaternion(), lower: new Quaternion() }
  const faces = new Vector3()
  let last = 0
  return rows.map(([phase, x, y, z, ex, ey, ez, wrist, px, py, pz, curl]) => {
    reach(new Vector3(x, y, z), new Vector3(ex, ey, ez), [0.29, 0.255], false, solved)
    faces.set(px!, py!, pz!).applyQuaternion(solved.lower.invert())
    let palm = Math.atan2(faces.z, -faces.x)
    palm += TAU * Math.round((last - palm) / TAU)
    last = palm
    return [phase!, x!, y!, z!, ex!, ey!, ez!, wrist!, palm, curl!]
  })
}

const way = { solved: { upper: new Quaternion(), lower: new Quaternion() }, hand: new Vector3(), elbow: new Vector3(), palm: new Vector3() }
/** Turns the palm of a placed hand towards x, y, z. */
export function facing(limb: Limb, x: number, y: number, z: number): void {
  const { solved, hand, elbow, palm } = way
  reach(hand.set(limb.handX, limb.handY, limb.handZ), elbow.set(limb.elbowX, limb.elbowY, limb.elbowZ), [0.29, 0.255], false, solved)
  palm.set(x, y, z).applyQuaternion(solved.lower.invert())
  limb.palm = Math.atan2(palm.z, -palm.x)
}

function hand(limb: Limb, track: Track, phase: number): void {
  const [x, y, z, ex, ey, ez, wrist, palm, curl] = sample(track, phase, scratch)
  limb.handX = x!
  limb.handY = y!
  limb.handZ = z!
  limb.elbowX = ex!
  limb.elbowY = ey!
  limb.elbowZ = ez!
  limb.wrist = wrist!
  limb.palm = palm!
  limb.curl = curl!
}

function foot(limb: Limb, track: Track, phase: number): void {
  const [x, y, z, knee, toe] = sample(track, phase, scratch)
  limb.footX = x!
  limb.footY = y!
  limb.footZ = z!
  limb.kneeX = knee!
  limb.toe = toe!
  limb.level = 0
}

export function idle(pose: Pose, time: number): void {
  rest(pose)
  const breath = sin(time * 1.5)
  pose.trunk.flex = -0.02 - 0.015 * breath
  pose.trunk.twist = 0.03 * sin(time * 0.37)
  pose.trunk.turn = 0.12 * sin(time * 0.23)
  pose.trunk.rise = -0.012
  for (const limb of [pose.right, pose.left]) {
    limb.handX = 0.06 + 0.004 * breath
    limb.footX = 0.025
  }
}

/** One leg through a stride of length `reach`, planted for the first `stance` of the cycle. */
function stride(limb: Limb, phase: number, reach: number, stance: number, lift: number, hip: number): void {
  const p = phase - Math.floor(phase)
  limb.footY = -0.84 + hip
  limb.level = 1
  if (p < stance) {
    const t = p / stance
    limb.footZ = reach * (t - 0.5)
    limb.toe = t < 0.15 ? -0.25 * (1 - t / 0.15) : max(0, (t - 0.65) / 0.35) * 0.55
    limb.footY += max(0, (t - 0.65) / 0.35) * 0.05
  } else {
    const t = (p - stance) / (1 - stance)
    const s = t * t * (3 - 2 * t)
    limb.footZ = reach * (0.5 - s)
    limb.footY += 0.05 * (1 - t) + lift * sin(PI * t) * (1.25 - 0.5 * t)
    limb.toe = 0.55 * (1 - t) * (1 - t) + 0.5 * sin(PI * t) * (1 - t) - 0.25 * t * t
  }
}

/** `length` is the ground covered by one whole cycle, so planted feet stay put. */
export function walk(pose: Pose, phase: number, length: number): void {
  rest(pose)
  const stance = 0.6
  const reach = length * stance
  const sag = -0.02 - 0.07 * reach * reach
  stride(pose.right, phase, reach, stance, 0.07, -sag)
  stride(pose.left, phase + 0.5, reach, stance, 0.07, -sag)
  const swing = cos(TAU * (phase - 0.02))
  pose.trunk.rise = sag + 0.018 * cos(TAU * 2 * (phase - 0.3))
  pose.trunk.lean = 0.04
  pose.trunk.twist = -0.1 * swing
  pose.trunk.bend = 0.03 * sin(TAU * phase)
  const arms: [Limb, number][] = [
    [pose.right, 1],
    [pose.left, -1],
  ]
  for (const [limb, side] of arms) {
    const s = side * swing * Math.min(1, length)
    limb.handX = 0.04
    limb.handY = -0.515 + 0.03 * Math.abs(s)
    limb.handZ = -0.07 + 0.2 * s
    limb.footX = -0.02
  }
}

export function run(pose: Pose, phase: number, length: number): void {
  rest(pose)
  const stance = 0.34
  const reach = Math.min(1, length * stance)
  const sag = -0.07
  stride(pose.right, phase, reach, stance, 0.26, -sag)
  stride(pose.left, phase + 0.5, reach, stance, 0.26, -sag)
  const swing = cos(TAU * (phase - 0.02))
  pose.trunk.rise = sag + 0.045 * cos(TAU * 2 * (phase - 0.42))
  pose.trunk.lean = 0.14
  pose.trunk.twist = -0.22 * swing
  pose.trunk.nod = -0.1
  const arms: [Limb, number][] = [
    [pose.right, 1],
    [pose.left, -1],
  ]
  for (const [limb, side] of arms) {
    const s = side * swing
    limb.handX = 0.02 + 0.03 * s
    limb.handY = -0.2 - 0.1 * s
    limb.handZ = -0.2 + 0.24 * s
    limb.elbowX = 0.35
    limb.footX = -0.045
  }
}

/**
 * Arms of someone on their feet in water whose surface is `surface` metres above the shoulders. Hands
 * ride near the top of the water: they swing wide for balance while walking, and rest on it otherwise.
 */
export function wadeArms(pose: Pose, phase: number, moving: number, surface: number, time: number): void {
  rest(pose)
  const deep = between(-0.45, -0.1, surface)
  const level = min(-0.24, max(-0.42, surface + 0.08 - 0.13 * deep))
  const arms: [Limb, number][] = [
    [pose.right, 1],
    [pose.left, -1],
  ]
  for (const [limb, side] of arms) {
    const swing = side * cos(TAU * phase)
    const lap = sin(time * 1.15 + side * 0.7)
    // The arm going forward slices in close to the body, and the one going back presses wide.
    const press = side * sin(TAU * phase)
    limb.handX = 0.08 + 0.08 * deep + 0.02 * lap + moving * (0.03 + 0.04 * deep + 0.04 * press + 0.07 * max(0, swing))
    limb.handY = level + 0.008 * lap + moving * (0.03 - 0.1 * swing)
    limb.handZ = -0.2 - 0.06 * deep + 0.02 * sin(time * 0.8 + side) + moving * (0.21 - 0.07 * deep) * swing
    limb.elbowX = 0.25 + 0.45 * deep
    limb.elbowY = -0.5
    limb.elbowZ = 1
    limb.wrist = -0.1 - 0.12 * moving * swing
    limb.curl = 0.1 - 0.35 * deep
    facing(limb, -0.55 + 0.35 * deep, -0.45 - 0.5 * deep, 0.55 * moving * (1 - 0.5 * deep))
  }
}

/** Upright with the chin at the surface: hands scull flat, legs circle one after the other. */
export function tread(pose: Pose, time: number): void {
  rest(pose)
  const scull = time * TAU * 0.52
  const slow = sin(time * 0.43)
  pose.trunk.flex = 0.05
  pose.trunk.rise = 0.012 * sin(scull * 2)
  pose.trunk.twist = 0.05 * sin(scull) + 0.04 * slow
  const legs: [Limb, number][] = [
    [pose.right, 0],
    [pose.left, PI],
  ]
  for (const [limb, offset] of legs) {
    const a = scull * 1.3 + offset
    // The hands are never quite together.
    const h = scull + 0.3 * slow + 0.12 * offset
    // Upper arms stay down and the forearms sweep in and out, level and just under the surface.
    limb.handX = 0.1 + 0.13 * sin(h)
    limb.handY = -0.235 + 0.015 * cos(2 * h)
    limb.handZ = -0.25 - 0.03 * cos(h)
    limb.elbowX = 0.3
    limb.elbowY = -1
    limb.elbowZ = 0.35
    limb.curl = PADDLE
    // The palm leans into the way it is going.
    facing(limb, 0.3 * cos(h), -1, -0.1)
    limb.footX = 0.08 + 0.08 * cos(a)
    limb.footY = -0.65 + 0.08 * sin(a)
    limb.footZ = 0.02 + 0.14 * sin(a + 0.9)
    limb.kneeX = 0.42
    limb.kneeY = 0.25
    limb.toe = 0.6 + 0.35 * sin(a - 0.6)
    limb.level = 0
  }
}

/** Written as a watcher at the surface sees it, with Z up, and turned with the shoulders afterwards. */
const CRAWL = aim([
  [0.0, 0.03, 0.52, 0.09, 1, 0.1, 0.9, -0.05, 0.1, -0.15, -1, PADDLE],
  [0.07, 0.01, 0.64, 0.04, 1, 0, 0.7, 0, 0.1, -0.1, -1, PADDLE],
  [0.18, 0.0, 0.7, 0.0, 1, 0, 0.7, 0, 0.1, -0.1, -1, PADDLE],
  [0.28, 0.03, 0.6, -0.12, 1, 0.3, 0.8, -0.08, 0.1, -0.5, -0.9, PADDLE],
  [0.38, 0.07, 0.38, -0.29, 1, 0.5, 0.7, -0.08, 0, -1, -0.3, PADDLE],
  [0.46, 0.06, 0.12, -0.4, 1, 0.3, 0.5, 0, -0.1, -1, 0, PADDLE],
  [0.53, 0.04, -0.16, -0.36, 1, 0, 0.6, 0.1, 0, -1, 0.1, PADDLE],
  [0.6, 0.06, -0.41, -0.2, 0.9, 0, 0.9, 0.16, -0.2, -1, 0.2, PADDLE],
  [0.66, 0.11, -0.47, 0.01, 0.7, 0.1, 1, 0.06, -0.9, -0.4, 0.2, -0.25],
  [0.73, 0.19, -0.3, 0.08, 0.55, 0.2, 1, -0.06, -0.8, -0.6, 0, LOOSE],
  [0.81, 0.24, -0.02, 0.08, 0.5, 0.2, 1, -0.08, -0.6, -0.8, 0, LOOSE],
  [0.89, 0.21, 0.26, 0.1, 0.6, 0.2, 1, -0.08, -0.3, -0.7, -0.6, -0.2],
  [0.95, 0.12, 0.41, 0.12, 0.8, 0.15, 1, -0.06, 0, -0.35, -1, PADDLE],
])

/** Each arm presses hardest as the simulation surges, at phase 1/8 and 5/8. */
export function freestyle(pose: Pose, phase: number, effort: number, feel: Feel = STEADY): void {
  rest(pose)
  const { hard } = feel
  const p = phase + 0.385
  const at = feel.cycle + p
  const size = 1 + 0.07 * wander(at, feel, 1)
  // The hips lead the shoulders round.
  const roll = (0.44 + 0.06 * hard) * size * sin(TAU * (p + 0.025))
  const shoulders = (0.68 + 0.06 * hard) * size * sin(TAU * (p - 0.005))
  pose.trunk.roll = roll
  pose.trunk.twist = shoulders - roll
  pose.trunk.flex = -0.07
  pose.trunk.rise = 0.045

  const arms: [Limb, number, number][] = [
    [pose.right, 0, 1],
    [pose.left, 0.5, -1],
  ]
  for (const [limb, offset, side] of arms) {
    hand(limb, CRAWL, p + offset + 0.012 * wander(at + offset, feel, 2 + offset))
    // Over the water a tired arm swings wide and low, and a working one lifts.
    const over = between(0.05, 0.15, limb.handZ + 0.05) * between(0.35, 0, limb.handY)
    limb.handX += over * (0.05 - 0.05 * hard + 0.03 * wander(at + offset, feel, 4 + offset))
    limb.handZ += over * 0.03 * (hard + wander(at + offset, feel, 6 + offset))
    const a = shoulders * side
    const c = cos(a)
    const s = sin(a)
    for (const [x, z] of [['handX', 'handZ'], ['elbowX', 'elbowZ']] as const) {
      const out = limb[x]
      const up = limb[z]
      limb[x] = out * c - up * s
      limb[z] = out * s + up * c
    }
  }

  // The face turns to the air while the arm on that side comes over. Now and then it is the other side.
  const turnOf = (along: number) => {
    const t = along - floor(along)
    return between(0.56, 0.7, t) * (1 - between(0.77, 0.93, t))
  }
  const right = chance(floor(at), feel.seed) > 0.25 ? turnOf(at) : 0
  const left = chance(floor(at + 0.5), feel.seed) <= 0.25 ? turnOf(at + 0.5) : 0
  const breath = right + left
  const facing = 0.1 * shoulders * (1 - breath) + 1.28 * (left - right)
  pose.trunk.turn = facing - shoulders
  pose.trunk.nod = -0.3 + 0.16 * breath

  // Six beats to the cycle when working. Taking it easy, one beat in three does most of the job.
  const kick = TAU * 3 * p + 0.5
  const legs: [Limb, number, number][] = [
    [pose.right, 0, 0.62],
    [pose.left, PI, 0.12],
  ]
  for (const [limb, offset, strong] of legs) {
    const accent = 0.5 + 0.5 * cos(TAU * (p - strong))
    const beat = (0.045 + 0.055 * hard) * effort * (1 + (0.9 - 0.6 * hard) * accent)
    flutter(limb, kick + offset, beat)
  }
}

/** One leg of a kick from the hip, where `angle` runs up through 0 and down through PI. */
function flutter(limb: Limb, angle: number, size: number): void {
  limb.footX = -0.025
  limb.footZ = size * sin(angle) - 0.03 - 0.25 * size
  // The knee gives as the leg turns to press down, then snaps straight.
  const bent = (0.5 + 0.5 * cos(angle - 2.05)) ** 1.5
  limb.footY = -0.838 + size * 0.34 * bent
  limb.kneeX = 0.08
  // Water bends the loose ankle back on the way down.
  limb.toe = 1.24 - 0.24 * cos(angle)
  limb.level = 0
}

const AHEAD = [-0.175, 0.72, -0.06, 1, 0.1, 0.4, 0, 0.1, -0.1, -1, PADDLE] as const

/** Out, round and in, then forward out of sight of the water: the palms always face what they press. */
const BREAST_ARMS = aim([
  [0.0, ...AHEAD],
  [0.07, 0.03, 0.57, -0.08, 1, 0.2, 0.5, 0, 0.6, -0.4, -0.7, PADDLE],
  [0.15, 0.22, 0.49, -0.1, 1, 0.1, 0.4, -0.03, 0.3, -0.7, -0.8, PADDLE],
  [0.22, 0.27, 0.35, -0.16, 1, -0.1, 0.2, -0.03, -0.2, -0.9, -0.5, PADDLE],
  [0.29, 0.12, 0.2, -0.25, 1, -0.6, 0.2, 0, -0.7, -0.6, -0.2, PADDLE],
  [0.35, -0.04, 0.2, -0.25, 0.5, -1, 0.2, 0, -0.6, -0.3, -0.6, -0.28],
  [0.43, -0.1, 0.42, -0.15, 0.5, -0.5, 0.2, 0, -0.3, -0.1, -0.9, PADDLE],
  [0.52, ...AHEAD],
  [0.9, ...AHEAD],
])

// phase, foot x y z, knee out, toe
const BREAST_LEGS: Track = [
  [0.0, -0.055, -0.835, 0.0, 0, 1.35],
  [0.18, -0.045, -0.825, -0.005, 0.05, 1.25],
  [0.28, 0.0, -0.62, -0.03, 0.35, 0.95],
  [0.37, 0.08, -0.45, -0.03, 0.6, -0.1],
  [0.43, 0.29, -0.53, 0.0, 0.6, -0.4],
  [0.49, 0.27, -0.74, -0.04, 0.35, 0.1],
  [0.56, 0.02, -0.825, -0.045, 0.05, 0.95],
  [0.66, -0.05, -0.835, 0.01, 0, 1.35],
  [0.85, -0.055, -0.835, 0.0, 0, 1.35],
]

/** Pull and kick fill the half of the cycle in which the simulation speeds up, and the glide the rest. */
export function breaststroke(pose: Pose, phase: number, feel: Feel = STEADY): void {
  rest(pose)
  const p = phase + 0.05
  const at = feel.cycle + p
  const wide = 0.03 * wander(at, feel, 1)
  for (const limb of [pose.right, pose.left]) {
    hand(limb, BREAST_ARMS, p)
    foot(limb, BREAST_LEGS, p)
    limb.handX += wide * max(0, limb.handX)
  }
  const t = p - floor(p)
  // The chest comes up on the inward sweep and the face follows, then both lie down on the glide.
  const rise = between(0.1, 0.3, t) * (1 - between(0.36, 0.52, t))
  pose.trunk.flex = -0.05 - 0.1 * rise
  pose.trunk.lean = -0.02 - 0.12 * rise
  pose.trunk.nod = -0.12 - (0.42 + 0.06 * wander(at, feel, 2)) * rise
  pose.trunk.rise = 0.035 + 0.03 * rise
}

/** Arms stretched ahead, body a single line. */
export function glide(pose: Pose): void {
  rest(pose)
  for (const limb of [pose.right, pose.left]) {
    limb.handX = -0.175
    limb.handY = 0.72
    limb.handZ = -0.03
    limb.elbowX = 1
    limb.elbowY = 0
    limb.elbowZ = 0.3
    limb.palm = PALMS_DOWN
    limb.curl = PADDLE
    limb.footX = -0.055
    limb.toe = 1.4
    limb.level = 0
  }
  pose.trunk.nod = -0.12
}
const PALMS_DOWN = BREAST_ARMS[0]![8]!

/** Arms laid back along the thighs, as a freediver holds them once under way. */
export function trail(pose: Pose, t: number): void {
  for (const limb of [pose.right, pose.left]) {
    // Brought round wide of the head, not through the chest.
    const wide = sin(PI * t)
    limb.handX += (0.03 - limb.handX) * t + 0.34 * wide
    limb.handY += (-0.525 - limb.handY) * t
    limb.handZ += (-0.04 - limb.handZ) * t - 0.12 * wide
    limb.elbowX = 1
    limb.elbowZ = 0.3 + 0.6 * t
    limb.curl += (-0.2 - limb.curl) * t
    facing(limb, -t, -wide, t * t - 1)
  }
}

/** Long, loose, alternating kicks from the hips behind a streamlined body. */
export function flutterKick(pose: Pose, phase: number, effort: number, feel: Feel = STEADY): void {
  glide(pose)
  const a = TAU * 2 * phase
  const size = (0.085 + 0.05 * feel.hard) * effort * (1 + 0.1 * wander(feel.cycle + phase, feel, 1))
  flutter(pose.right, a, size)
  flutter(pose.left, a + PI, size)
  // The hips give a little to each leg while the hands stay on line.
  pose.trunk.roll = 0.05 * sin(a)
  pose.trunk.twist = -0.04 * sin(a)
}

const LEGS = ['footX', 'footY', 'footZ', 'kneeX', 'kneeY', 'toe', 'level'] as const

/** Takes the legs of another pose. */
export function legsOf(pose: Pose, other: Pose): void {
  for (const k of LEGS) {
    pose.right[k] = other.right[k]
    pose.left[k] = other.left[k]
  }
}

/** Each leg down once from a straight line and back to it, as `phase` goes from 0 to 1. */
export function kickOnce(pose: Pose, phase: number, size: number): void {
  flutter(pose.right, TAU * phase, size)
  flutter(pose.left, TAU * phase + PI, size)
}

/** Kick, a pull right down to the thighs, a long glide, and hands slipped forward close to the body. */
const PULL = aim([
  [0.0, ...AHEAD],
  [0.13, ...AHEAD],
  [0.2, 0.08, 0.53, -0.09, 1, 0.2, 0.5, 0, 0.7, -0.4, -0.6, PADDLE],
  [0.28, 0.27, 0.34, -0.17, 1, 0.5, 0.5, -0.1, 0.2, -1, -0.3, PADDLE],
  [0.35, 0.22, 0.02, -0.3, 1, 0.3, 0.5, 0, -0.2, -1, 0, PADDLE],
  [0.43, 0.05, -0.33, -0.2, 1, 0, 0.7, 0.15, -0.2, -1, 0.1, PADDLE],
  [0.5, 0.02, -0.51, -0.05, 0.9, 0, 0.8, 0.05, -0.8, -0.4, 0.1, PADDLE],
  [0.7, 0.015, -0.515, -0.04, 0.9, 0, 0.8, 0, -1, 0, 0, PADDLE],
  [0.8, -0.01, -0.2, -0.17, 0.9, -0.4, 0.5, 0, -0.8, 0, 0.6, PADDLE],
  [0.88, -0.05, 0.18, -0.19, 0.4, -0.9, 0.2, 0, -0.6, 0.1, 0.2, PADDLE],
  [0.95, -0.1, 0.47, -0.1, 0.6, -0.3, 0.3, 0, -0.1, -0.1, -1, PADDLE],
])
const LONG_LEGS: Track = [
  [0.0, 0.1, -0.44, 0.03, 0.6, -0.15],
  [0.06, 0.29, -0.53, 0.0, 0.6, -0.4],
  [0.12, 0.25, -0.75, -0.04, 0.35, 0.15],
  [0.19, 0.0, -0.83, -0.035, 0.05, 1.0],
  [0.3, -0.055, -0.835, 0.01, 0, 1.38],
  [0.6, -0.055, -0.835, 0.0, 0, 1.38],
  [0.78, -0.04, -0.82, 0.0, 0.05, 1.25],
  [0.9, 0.0, -0.6, 0.03, 0.35, 0.85],
]

/** Breaststroke below the surface, where nobody lifts to breathe. */
export function underwaterBreaststroke(pose: Pose, phase: number, feel: Feel = STEADY): void {
  rest(pose)
  const p = phase + 0.03
  const wide = 0.05 * wander(feel.cycle + p, feel, 1)
  for (const limb of [pose.right, pose.left]) {
    hand(limb, PULL, p)
    foot(limb, LONG_LEGS, p)
    limb.handX += wide * max(0, limb.handX)
  }
  pose.trunk.nod = -0.16
  pose.trunk.flex = -0.03
}

/** Hanging in mid-water. */
export function hover(pose: Pose, time: number): void {
  tread(pose, time * 0.6)
  pose.trunk.nod = -0.15
  const scull = time * TAU * 0.4
  for (const [limb, side] of [[pose.right, 0], [pose.left, 0.35]] as const) {
    limb.handX = 0.2 + 0.05 * sin(scull + side)
    limb.handY = -0.46 + 0.01 * cos(scull)
    limb.handZ = -0.13 + 0.02 * cos(scull + side)
    limb.elbowX = 1
    limb.elbowY = -0.3
    limb.elbowZ = 0.3
    limb.curl = -0.25
    facing(limb, -1, -0.15, 0.25 + 0.3 * cos(scull + side))
    limb.footX *= 0.6
    limb.footZ = limb.footZ * 0.6 + 0.06
    limb.footY = -0.76 + 0.3 * (limb.footY + 0.62)
    limb.kneeX = 0.25
    limb.toe = 1
  }
}
