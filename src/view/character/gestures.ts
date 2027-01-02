import type { Act, Gesture } from '../../people/manner'
import { facing } from './clips'
import { rest, type Limb, type Pose } from './pose'

const { sin, cos, PI, max, min, hypot } = Math
/** From one shoulder to the other, in metres. */
const ACROSS = 0.38
/** Curl of an open, flat hand. */
const OPEN = -0.2

const between = (lo: number, hi: number, v: number) => {
  const t = min(1, max(0, (v - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

/** What a gesture asks of each arm, 0 to 1, and how far the head bows, in radians. */
export interface Asked {
  right: number
  left: number
  bow: number
  /** How quickly the arms get there, per second. */
  rate: number
}

interface Spec {
  /** Seconds since it began. */
  t: number
  time: number
  seed: number
  /** Unit direction to what is pointed at, in the axes of the chest: right, up and back. */
  aim: Readonly<{ x: number; y: number; z: number }>
  act: Act
}

function place(limb: Limb, hand: readonly [number, number, number], elbow: readonly [number, number, number], palm: readonly [number, number, number], curl: number, wrist = 0): void {
  ;[limb.handX, limb.handY, limb.handZ] = hand
  ;[limb.elbowX, limb.elbowY, limb.elbowZ] = elbow
  limb.curl = curl
  limb.wrist = wrist
  facing(limb, ...palm)
}

/** Writes the arms of a gesture, measured from each shoulder, and says how much of the body it takes. */
export function gesture(pose: Pose, kind: Gesture, { t, time, seed, aim, act }: Spec, out: Asked): void {
  rest(pose)
  const { right, left } = pose
  out.right = out.left = out.bow = 0
  out.rate = 6
  // Nobody holds quite still.
  const drift = (k: number) => 0.012 * sin(time * (0.9 + 0.23 * k) + seed * 31 + k * 2)
  const own = seed - 0.5
  switch (kind) {
    case 'ok':
      place(right, [0.08, 0.11 + drift(1), -0.32], [1, -1, 0.1], [0, 0, -1], 0.36)
      out.right = 1
      return
    case 'up':
      place(right, [0.01, 0.24 + 0.08 * sin(t * 5), -0.25], [1, -1, 0], [-1, 0, 0], 1)
      out.right = 1
      return
    case 'low':
      place(right, [-0.18, -0.1, -0.22 + 0.035 * sin(6 * t)], [1, -1, 0], [0, 0, 1], 1)
      out.right = 1
      return
    case 'problem':
      place(right, [0, 0.03, -0.42], [1, -1, 0], [sin(t * 8), -1, 0], OPEN, 0.5 * sin(t * 8))
      out.right = 1
      return
    case 'nod':
      out.bow = 0.24 * sin(PI * min(1, t / 0.55)) + 0.14 * sin(PI * min(1, max(0, t - 0.6) / 0.45))
      return
    case 'hail': {
      const wave = sin(t * (8 + 2 * own))
      place(right, [0.15 + 0.06 * wave, 0.24 + 0.05 * own, -0.2], [0.6, -1, 0.2], [0, 0.1, -1], OPEN, 0.18 * wave)
      out.right = 1
      return
    }
    case 'gather': {
      const reach = between(0, 0.48, t) * (1 - between(0.83, 1.44, t))
      place(right, [aim.x * 0.36 * reach, -0.22 + (aim.y * 0.5 + 0.22) * reach, -0.3 + (aim.z * 0.52 + 0.3) * reach],
        [0.7, -1, 0.3], [0, -1, 0], between(0.58, 0.78, t) * 1.25)
      out.right = 1
      out.bow = 0.48 * reach
      out.rate = 12
      return
    }
    case 'point': {
      const side = aim.x >= 0 ? 'right' : 'left'
      const limb = pose[side]
      const sign = side === 'right' ? 1 : -1
      const reach = 0.53
      const z = min(-0.12, aim.z)
      const l = hypot(aim.x, aim.y, z)
      const jab = 1 + 0.03 * sin(t * 5) * between(1.6, 0.4, t)
      place(limb, [(aim.x * sign * reach * jab) / l, ((aim.y * reach * jab) / l) + drift(1), (z * reach * jab) / l], [0.8, -1, 0.3], [-0.5, -1, 0], 0.12)
      out[side] = 1
      return
    }
    case 'shade':
      place(right, [-0.08 + drift(1), 0.262 + drift(2), -0.185], [1, -0.35, -0.25], [0.1, -1, 0.25], -0.3)
      out.right = 1
      return
    case 'shout':
      for (const limb of [right, left]) place(limb, [-0.075, 0.11 + drift(1), -0.2], [0.6, -1, -0.3], [-1, 0, 0.5], 0.1)
      out.right = out.left = 1
      return
    case 'whistle':
      place(right, [-0.12, 0.085, -0.2], [0.7, -1, -0.1], [-0.6, 0, 0.8], 0.75)
      out.right = 1
      return
    case 'beckon':
      // Both arms cross and open overhead, as lifeguards signal to come in.
      ;[right, left].forEach((limb, i) => {
        const sweep = sin(time * 5.2 + 0.35 * i)
        place(limb, [0.13 + 0.2 * sweep, 0.47 - 0.07 * Math.abs(sweep), -0.08], [1, 0.1, 0.1], [0, 0, -1], OPEN)
      })
      out.right = out.left = 1
      return
    case 'film':
      place(right, [-0.115 + drift(1), 0.1 + drift(2), -0.34], [0.45, -1, 0.05], [-0.75, 0, 0.6], 0.5)
      place(left, [-0.125 + drift(1), 0.085 + drift(2), -0.33], [0.4, -1, 0.05], [-0.75, 0, 0.6], 0.5)
      out.right = out.left = 1
      return
    case 'read': {
      const turn = between(0.75, 1, sin(time * 0.21 + seed * 40))
      if (act === 'prone') {
        out.bow = 0.28
        return
      }
      if (act === 'supine') {
        for (const limb of [right, left]) place(limb, [-0.07, 0.1 + drift(1), -0.43], [0.7, -0.8, 0.2], [-0.6, 0.35, 0.7], 0.5)
      } else {
        place(right, [-0.08 - 0.05 * turn, -0.2 + 0.05 * turn + drift(1), -0.31], [0.5, -1, 0.35], [-0.55, 0.45, 0.7], 0.5)
        place(left, [-0.08, -0.2 + drift(1), -0.31], [0.5, -1, 0.35], [-0.55, 0.45, 0.7], 0.5)
        out.bow = 0.42
      }
      out.right = out.left = 1
      return
    }
    case 'lotion': {
      // One hand runs up and down the other arm, then they change over.
      const swap = Math.floor(t / 5.5 + seed) % 2 === 1
      const [rub, held] = swap ? [left, right] : [right, left]
      place(held, [-0.02, -0.27, -0.33], [0.9, -0.9, 0.35], [0, -1, 0], 0.15)
      const u = 0.5 + 0.5 * sin(t * (3 + own))
      // From the wrist of that arm up past its elbow, as seen from the shoulder of this one.
      const x = -(ACROSS + (-0.01 + 0.12 * u))
      place(rub, [x, -0.225 + 0.02 * u, -0.27 + 0.23 * u], [0.25, -1, -0.5], [-0.3, -1, 0.2], 0.3)
      out.right = out.left = 1
      out.bow = 0.3
      return
    }
    case 'ready':
      for (const limb of [right, left]) place(limb, [-0.05, -0.06 + drift(1), -0.34], [0.8, -1, 0.3], [-0.3, 0.5, -0.9], 0.05)
      out.right = out.left = 1
      out.rate = 9
      return
    case 'throw': {
      const back = between(0, 0.34, t)
      const go = between(0.34, 0.56, t)
      place(right, [0.16 - 0.14 * go, 0.16 * back + 0.1 * go - 0.2 * between(0.56, 0.95, t), 0.16 * back - 0.62 * go], [1, -0.2 - 0.6 * go, 0.5 * (1 - go)], [0, 0.2, -1], 0.2 * (1 - go))
      place(left, [0.02, -0.1 - 0.15 * go, -0.36 + 0.3 * go], [0.7, -1, 0.3], [-0.4, -1, 0], 0.1)
      out.right = 1
      out.left = 0.7
      out.rate = 14
      return
    }
    case 'cover':
      place(right, [-0.12, 0.34, -0.1 + drift(1)], [1, 0.1, -0.35], [0, -1, 0], -0.1)
      out.right = 1
      out.bow = 0.16
      return
    case 'climb':
      ;[right, left].forEach((limb, i) => {
        const a = time * 5 + i * PI
        place(limb, [-0.03, 0.12 + 0.16 * sin(a), -0.33 - 0.05 * max(0, cos(a))], [0.7, -1, 0.3], [0, 0, -1], 0.7)
      })
      out.right = out.left = 1
      out.rate = 9
  }
}
