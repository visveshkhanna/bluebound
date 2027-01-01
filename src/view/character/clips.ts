import { rest, sample, type Limb, type Pose, type Track } from './pose'

const { sin, cos, max, PI } = Math
const TAU = 2 * PI
const scratch: number[] = []

function hand(limb: Limb, track: Track, phase: number): void {
  const [x, y, z, ex, ey, ez, wrist] = sample(track, phase, scratch)
  limb.handX = x!
  limb.handY = y!
  limb.handZ = z!
  limb.elbowX = ex!
  limb.elbowY = ey!
  limb.elbowZ = ez!
  limb.wrist = wrist!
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

/** Arms held clear of the water and swung wide for balance. */
export function wadeArms(pose: Pose, phase: number, moving: number): void {
  const swing = cos(TAU * phase) * moving
  pose.trunk.twist = -0.16 * swing
  pose.trunk.lean += 0.06 * moving
  const arms: [Limb, number][] = [
    [pose.right, 1],
    [pose.left, -1],
  ]
  for (const [limb, side] of arms) {
    limb.handX = 0.25
    limb.handY = -0.3
    limb.handZ = -0.24 + 0.14 * side * swing
    limb.elbowX = 0.8
    limb.elbowY = -0.9
    limb.elbowZ = 0.6
  }
}

export function tread(pose: Pose, time: number): void {
  rest(pose)
  const scull = time * TAU * 0.55
  pose.trunk.flex = 0.06
  pose.trunk.rise = 0.02 * sin(scull * 2)
  const legs: [Limb, number][] = [
    [pose.right, 0],
    [pose.left, PI],
  ]
  for (const [limb, offset] of legs) {
    const a = scull * 1.25 + offset
    limb.handX = 0.2 + 0.15 * sin(scull)
    limb.handY = -0.2 + 0.025 * cos(scull)
    limb.handZ = -0.34 + 0.05 * sin(scull)
    limb.elbowX = 1
    limb.elbowY = -0.5
    limb.elbowZ = 0.4
    limb.palm = 0.45 * cos(scull) - 1.35
    limb.footX = 0.13 + 0.09 * cos(a)
    limb.footY = -0.62 + 0.07 * sin(a)
    limb.footZ = 0.02 + 0.15 * sin(a)
    limb.kneeX = 0.55
    limb.toe = 0.35 + 0.3 * sin(a)
    limb.level = 0
  }
}

// phase, hand x y z, elbow x y z, wrist
const CRAWL: Track = [
  [0.0, 0.02, 0.49, -0.1, 1, 0.1, 0.35, 0.15],
  [0.1, -0.01, 0.56, -0.05, 1, 0, 0.2, 0],
  [0.22, 0.02, 0.5, -0.2, 1, 0.35, 0.1, 0.2],
  [0.33, 0.06, 0.28, -0.38, 1, 0.5, 0, 0.1],
  [0.43, -0.05, 0.0, -0.41, 1, 0.25, 0.1, 0],
  [0.52, 0.01, -0.28, -0.32, 0.9, 0, 0.5, -0.25],
  [0.6, 0.07, -0.49, -0.08, 0.6, 0, 1, -0.35],
  [0.68, 0.17, -0.36, 0.13, 0.6, 0.1, 1, 0.1],
  [0.77, 0.25, -0.05, 0.2, 0.7, 0.2, 1, 0.35],
  [0.87, 0.19, 0.27, 0.14, 0.9, 0.3, 0.9, 0.3],
]

/** Each pull lines up with a surge in the simulation at phase 1/8 and 5/8. */
export function freestyle(pose: Pose, phase: number, effort: number): void {
  rest(pose)
  const p = phase + 0.28
  hand(pose.right, CRAWL, p)
  hand(pose.left, CRAWL, p + 0.5)
  const roll = 0.58 * sin(TAU * (p - 0.02))
  pose.trunk.roll = roll
  pose.trunk.twist = 0.12 * sin(TAU * (p + 0.05))
  // The face turns to the right to breathe as the right arm recovers.
  const breathe = max(0, sin(TAU * (p - 0.47))) ** 1.5
  pose.trunk.turn = -roll * 0.95 - 0.95 * breathe
  pose.trunk.nod = -0.32 + 0.12 * breathe
  pose.trunk.flex = -0.05
  const kick = TAU * 3 * p
  const size = 0.06 + 0.07 * effort
  const legs: [Limb, number][] = [
    [pose.right, 0],
    [pose.left, PI],
  ]
  for (const [limb, offset] of legs) {
    flutter(limb, kick + offset, size)
  }
}

function flutter(limb: Limb, angle: number, size: number): void {
  limb.footX = -0.03
  limb.footZ = size * sin(angle)
  // The knee gives on the way down and straightens at the end of the beat.
  limb.footY = -0.838 + size * 0.13 * (1 + cos(angle + 0.5))
  limb.toe = 1.15 + 0.25 * cos(angle)
  limb.level = 0
}

const BREAST_ARMS: Track = [
  [0.0, -0.115, 0.555, -0.04, 1, 0.1, 0.2, 0],
  [0.12, 0.02, 0.55, -0.07, 1, 0.1, 0.2, 0],
  [0.26, 0.27, 0.43, -0.14, 1, 0.3, 0.2, 0.15],
  [0.38, 0.27, 0.16, -0.27, 1, 0.5, 0.1, 0.2],
  [0.48, 0.0, 0.03, -0.3, 1, -0.2, 0.1, 0.1],
  [0.57, -0.11, 0.16, -0.24, 0.8, -0.5, -0.1, 0],
  [0.68, -0.115, 0.44, -0.12, 1, -0.1, 0.1, 0],
  [0.8, -0.115, 0.56, -0.04, 1, 0.1, 0.2, 0],
]

// phase, foot x y z, knee out, toe
const BREAST_LEGS: Track = [
  [0.0, -0.05, -0.835, 0.0, 0, 1.35],
  [0.38, -0.04, -0.832, 0.01, 0.05, 1.3],
  [0.5, 0.02, -0.6, 0.13, 0.45, 0.9],
  [0.59, 0.1, -0.43, 0.14, 0.75, -0.25],
  [0.67, 0.3, -0.5, 0.08, 0.7, -0.35],
  [0.75, 0.25, -0.74, 0.03, 0.35, 0.3],
  [0.83, -0.02, -0.83, -0.02, 0.05, 1.1],
]

/** The glide falls in the slow half of the simulation's cycle. */
export function breaststroke(pose: Pose, phase: number): void {
  rest(pose)
  const p = phase + 0.36
  for (const limb of [pose.right, pose.left]) {
    hand(limb, BREAST_ARMS, p)
    foot(limb, BREAST_LEGS, p)
  }
  const rise = max(0, sin(TAU * (p - 0.27))) ** 2
  pose.trunk.flex = -0.08 - 0.16 * rise
  pose.trunk.lean = -0.1 - 0.04 * rise
  pose.trunk.nod = -0.38 - 0.2 * rise + 0.2 * max(0, cos(TAU * (p - 0.9)))
  pose.trunk.rise = 0.05
}

/** Arms stretched ahead, body a single line. */
export function glide(pose: Pose): void {
  rest(pose)
  for (const limb of [pose.right, pose.left]) {
    limb.handX = -0.115
    limb.handY = 0.56
    limb.handZ = -0.02
    limb.elbowX = 1
    limb.elbowY = 0
    limb.elbowZ = 0.2
    limb.footX = -0.055
    limb.toe = 1.4
    limb.level = 0
  }
  pose.trunk.nod = -0.12
}

/** Long, loose, alternating kicks from the hips behind a streamlined body. */
export function flutterKick(pose: Pose, phase: number, effort: number): void {
  glide(pose)
  const a = TAU * 2 * phase
  const size = 0.08 + 0.05 * effort
  flutter(pose.right, a, size)
  flutter(pose.left, a + PI, size)
  // The hips give a little to each leg while the hands stay on line.
  pose.trunk.roll = 0.05 * sin(a)
  pose.trunk.twist = -0.04 * sin(a)
}

// phase, hand x y z, elbow x y z, wrist
const PULL: Track = [
  [0.0, -0.115, 0.56, -0.03, 1, 0.1, 0.2, 0],
  [0.1, 0.03, 0.55, -0.06, 1, 0.1, 0.2, 0],
  [0.22, 0.31, 0.35, -0.14, 1, 0.4, 0.2, 0.15],
  [0.32, 0.3, -0.06, -0.24, 1, 0.4, 0.3, 0.1],
  [0.42, 0.08, -0.45, -0.07, 1, 0, 0.6, 0],
  [0.51, 0.02, -0.5, -0.06, 0.9, 0, 0.7, 0],
  [0.6, -0.03, -0.2, -0.2, 1, -0.3, 0.3, 0],
  [0.69, -0.09, 0.2, -0.2, 0.9, -0.5, 0.1, 0],
  [0.79, -0.115, 0.5, -0.07, 1, 0, 0.2, 0],
  [0.9, -0.115, 0.56, -0.03, 1, 0.1, 0.2, 0],
]

/** Breaststroke below the surface: a pull right down to the thighs, and no lift to breathe. */
export function underwaterBreaststroke(pose: Pose, phase: number): void {
  rest(pose)
  const p = phase + 0.36
  for (const limb of [pose.right, pose.left]) {
    hand(limb, PULL, p)
    foot(limb, BREAST_LEGS, p)
  }
  pose.trunk.nod = -0.16
  pose.trunk.flex = -0.03
}

/** Hanging in mid-water. */
export function hover(pose: Pose, time: number): void {
  tread(pose, time * 0.6)
  for (const limb of [pose.right, pose.left]) {
    limb.handX += 0.04
    limb.handZ += 0.06
    limb.footZ = limb.footZ * 0.6 + 0.06
    limb.footY = -0.76 + 0.3 * (limb.footY + 0.62)
    limb.kneeX = 0.25
    limb.toe = 1
  }
}
