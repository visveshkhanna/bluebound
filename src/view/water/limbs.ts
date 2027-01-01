import type { Matrix4 } from 'three/webgpu'
import { point, type Boat } from '../../sim/boat'
import type { Swimmer } from '../../sim/types'
import { BONE, type BoneName } from '../character/skeleton'

const { min, max, hypot, exp, round, sin, cos, PI } = Math

/** What is needed of anyone in the water. Every `Swimmer` fits. */
export type Bather = Pick<Swimmer, 'id' | 'position' | 'velocity' | 'yaw' | 'mode' | 'prone' | 'passage'>

/** A body as it was last drawn: joints in its own space, and where that is. */
export interface Figure {
  readonly posture: { readonly at: Float32Array }
  readonly root: Matrix4
}

/** What a moving body can do to the sea. */
export interface Water {
  /** Pushes the surface down at `push` metres per second over `radius`, and turns it white by `foam`, of which 0.5 is plenty. */
  touch(x: number, z: number, radius: number, push: number, foam: number): void
  drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number): void
  mist(x: number, y: number, z: number, count: number, power: number, size: number): void
  bubble(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, surface: number): void
  sand(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, surface: number): void
  levelAt(x: number, z: number): number
  groundAt(x: number, z: number): number
  /** 0 on clean sand, 1 on broken reef. */
  brokenAt(x: number, z: number): number
}

interface Part {
  bone: number
  /** The joint nearer the trunk, to which the limb runs, as an index into the parts. */
  from: number
  radius: number
  /** How much water it moves, against a flat hand as 1. */
  size: number
  hand?: boolean
  foot?: boolean
}

const part = (bone: BoneName, from: number, radius: number, size: number, more: Partial<Part> = {}): Part => ({ bone: BONE[bone], from, radius, size, ...more })
const PARTS: readonly Part[] = [
  part('hips', 1, 0.16, 1.7),
  part('chest', 0, 0.16, 1.5),
  part('head', 1, 0.11, 1.3),
  ...(['R', 'L'] as const).flatMap((s, n) => {
    const arm = 3 + n * 6
    return [
      part(`arm${s}`, 1, 0.08, 0.7),
      part(`fore${s}`, arm, 0.05, 0.6),
      part(`fingers${s}`, arm + 1, 0.045, 1, { hand: true }),
      part(`thigh${s}`, 0, 0.1, 0.6),
      part(`shin${s}`, arm + 3, 0.07, 0.7),
      part(`toes${s}`, arm + 4, 0.055, 1.15, { foot: true }),
    ]
  }),
]
const HEAD = 2
const HIPS = 0
/** Metres from the base of the skull to the middle of the head. */
const CROWN = 0.1

interface Joint {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** Below the surface. Negative in the air. */
  depth: number
  /** Water still to run off, and air still to be shed. */
  wet: number
  air: number
  /** Fastest it has lately moved under water. */
  rush: number
}

interface Track {
  joints: Joint[]
  age: number
  owed: number
  seen: number
  held: number
  breath: number
  puff: number
  quiet: number
  /** In the air on the way from a boat, until the first limb meets the water. */
  falling: boolean
  ride: string | undefined
}

interface Swirl {
  x: number
  z: number
  vx: number
  vz: number
  age: number
  strength: number
}

interface Jet {
  x: number
  z: number
  in: number
  speed: number
  size: number
}

const joint = (): Joint => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, depth: 0, wet: 0, air: 0, rush: 0 })

/** Turns what each limb really does into rings, foam, drops, bubbles and lifted sand. */
export class Limbs {
  private readonly tracks = new Map<string, Track>()
  private readonly swirls: Swirl[] = []
  private readonly jets: Jet[] = []
  private frame = 0
  /** Metres from the eye within which bodies disturb the water. */
  range = 45
  private state = 7
  private eye = { x: 0, z: 0 }
  /** Hands and feet moving under water close to the eye, nearest swimmer only. */
  readonly stirring: Joint[] = []

  constructor(private readonly water: Water) {}

  private random = (): number => {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0
    return this.state / 2 ** 32
  }
  /** A whole number that is `n` on average. */
  private some(n: number): number {
    return Math.floor(n + this.random())
  }

  /** Call once per frame with everyone who might touch the water. */
  follow(people: Iterable<Readonly<Bather>>, figure: (id: string) => Figure | undefined, dt: number, eye: { x: number; z: number }): void {
    this.frame++
    this.eye = eye
    this.stirring.length = 0
    if (dt <= 0) return
    for (const s of people) {
      const away = hypot(s.position.x - eye.x, s.position.z - eye.z)
      if (away > this.range) continue
      const ride = s.passage?.phase
      // On a boat, feet are below the level of the sea but dry.
      if (ride && ride !== 'flight' && ride !== 'glide') continue
      const body = figure(s.id)
      if (body) this.body(s, body, dt, away)
    }
    for (const [id, t] of this.tracks) if (t.seen < this.frame - 30) this.tracks.delete(id)
    this.settle(dt)
  }

  /** The wash of a boat under way. */
  wash(b: Boat, dt: number): void {
    const { water, random } = this
    if (dt <= 0 || hypot(b.x - this.eye.x, b.z - this.eye.z) > 35) return
    const speed = Math.abs(b.speed)
    if (speed < 0.15) return
    const stern = point(b, 0, 3.14)
    water.touch(stern.x, stern.z, 0.46, dt * speed * 3, dt * speed * 0.92)
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const { x, z } = point(b, side * (0.86 + i * 0.22), -1.84 + i * 1.24)
        water.touch(x, z, 0.38, dt * speed * (4 - i), dt * speed * (0.32 - i * 0.072))
        if (i || speed < 2) continue
        const out = point(b, side * speed * 0.25, -speed * 0.4)
        const level = water.levelAt(x, z)
        for (let n = this.some(dt * speed * 58); n > 0; n--)
          this.fling(x + (random() - 0.5) * 0.2, level, z + (random() - 0.5) * 0.2, out.x - b.x, out.z - b.z, speed * 0.18 + min(b.slap, 1), 0.0042)
      }
    }
  }

  private body(s: Readonly<Bather>, { posture, root }: Figure, frame: number, away: number): void {
    const { water } = this
    const { at } = posture
    const m = root.elements
    let t = this.tracks.get(s.id)
    if (!t) {
      t = { joints: PARTS.map(joint), age: 0, owed: 0, seen: -9, held: 0, breath: 0, puff: this.random() * 3, quiet: 0, falling: false, ride: undefined }
      this.tracks.set(s.id, t)
    }
    const { joints } = t
    const place = (bone: number, k: 0 | 1 | 2) => m[k]! * at[bone * 3]! + m[4 + k]! * at[bone * 3 + 1]! + m[8 + k]! * at[bone * 3 + 2]! + m[12 + k]!
    t.owed += frame
    // People far off are posed only every few frames.
    const hx = place(BONE.hips, 0)
    const hy = place(BONE.hips, 1)
    const hz = place(BONE.hips, 2)
    const lost = t.seen < this.frame - 2 || t.owed > 0.3
    const jump = hypot(hx - joints[HIPS]!.x, hy - joints[HIPS]!.y, hz - joints[HIPS]!.z)
    t.seen = this.frame
    if (jump === 0 && !lost) return
    const dt = max(1e-3, t.owed)
    t.owed = 0
    t.age = lost || jump > 1 ? 0 : t.age + dt
    const ride = s.passage?.phase
    if (ride !== t.ride) t.falling = ride === 'flight' || (ride === 'glide' && t.falling)
    t.ride = ride
    // A diver follows the hands in through one hole, while the hips of a jumper make the larger splash.
    t.quiet = s.passage?.dive ? 0.3 : max(0, t.quiet - dt)

    // The sea is close to flat over the length of a body.
    const level = water.levelAt(hx, hz)
    const sx = water.levelAt(hx + 0.5, hz) - level
    const sz = water.levelAt(hx, hz + 0.5) - level
    if (hy > level + 1.6) t.age = 0
    const fresh = t.age < 0.06
    // Steadies the speeds of very short frames.
    const keep = exp(-dt * 60)

    PARTS.forEach((p, i) => {
      const j = joints[i]!
      let x = place(p.bone, 0)
      let y = place(p.bone, 1)
      let z = place(p.bone, 2)
      if (i === HEAD) {
        const neck = joints[1]!
        const d = max(0.05, hypot(x - neck.x, y - neck.y, z - neck.z))
        x += ((x - neck.x) / d) * CROWN
        y += ((y - neck.y) / d) * CROWN
        z += ((z - neck.z) / d) * CROWN
      }
      const surface = level + ((x - hx) * sx + (z - hz) * sz) * 2
      const before = j.depth
      const was = { x: j.x, y: j.y, z: j.z }
      j.depth = surface - y
      if (fresh) {
        Object.assign(j, { x, y, z, vx: s.velocity.x, vy: 0, vz: s.velocity.z, wet: 0, air: 0, rush: 0 })
        return
      }
      const blend = (old: number, now: number) => now + (old - now) * keep
      j.vx = blend(j.vx, (x - was.x) / dt)
      j.vy = blend(j.vy, (y - was.y) / dt)
      j.vz = blend(j.vz, (z - was.z) / dt)
      j.x = x
      j.y = y
      j.z = z
      // Against the surface, which itself moves up and down with the waves.
      this.meet(t!, p, j, was, before, (j.depth - before) / dt, surface, dt, away)
    })
    if (fresh) return
    PARTS.forEach((p, i) => this.cross(joints, p, i, dt))
    this.breathe(t, s, dt, away)
    if (away < 1.5 && s.mode !== 'walk') for (const i of [5, 11, 8, 14]) if (joints[i]!.depth > 0) this.stirring.push(joints[i]!)
  }

  private meet(t: Track, p: Part, j: Joint, was: { x: number; y: number; z: number }, before: number, down: number, surface: number, dt: number, away: number): void {
    const { water, random } = this
    const { x, y, z, vx, vy, vz, depth } = j
    const speed = hypot(vx, vy, vz)
    const along = hypot(vx, vz)
    const trunk = p.from < 2 && !p.hand
    const near = away < 16

    if (before <= 0 && depth > 0 && down > 0.15) {
      if (t.falling) this.plunge(x, z, down, 0.6, surface)
      t.falling = false
      if (p === PARTS[HIPS] && down > 1.7 && t.quiet === 0) {
        t.quiet = 0.5
        this.plunge(x, z, down, 1, surface)
      }
      const hit = t.quiet > 0 ? 0 : min(1.6, down / 2)
      // Foam right at the eye would hide everything.
      const white = hit > 0.12 && hypot(x - this.eye.x, z - this.eye.z) > 0.6 ? (p === PARTS[HEAD] ? 0.35 : 0.75) * hit * p.size : 0
      water.touch(x, z, p.radius * 1.9, 0.75 * hit * p.size, white)
      if (!trunk) {
        for (let n = this.some(85 * (hit - 0.1) * p.size); n > 0; n--) this.fling(x, surface, z, vx * 0.35, vz * 0.35, 0.4 + min(1.1, down * 0.5), 0.002)
        j.air = min(1, 0.45 + hit)
      } else j.air = min(1, hit)
      j.wet = 0
    } else if (before > 0 && depth <= 0) {
      j.wet = 1
      const lift = min(1.5, -down)
      water.touch(x, z, p.radius * 1.4, -0.4 * lift * p.size, 0)
      if (!trunk) for (let n = this.some(28 * lift * p.size); n > 0; n--) this.fling(x, surface, z, vx * 0.5, vz * 0.5, 0.25 + lift * 0.55, 0.0019)
    }

    if (depth <= 0) {
      // Water runs down the limb and falls from it in strings.
      if (j.wet > 0.05 && !trunk && near) {
        const from = this.near(p, t)
        for (let n = this.some(90 * j.wet * j.wet * dt); n > 0; n--) {
          const u = random() ** 2 * 0.8
          const px = x + (from.x - x) * u
          const py = y + (from.y - y) * u
          const pz = z + (from.z - z) * u
          if (py > surface) water.drop(px, py - p.radius * 0.7, pz, vx * 0.75 + (random() - 0.5) * 0.2, vy * 0.5, vz * 0.75 + (random() - 0.5) * 0.2, 0.0008 + 0.0013 * random())
        }
      }
      j.wet *= exp(-dt * 1.9)
      j.rush = 0
      return
    }

    const close = exp(-max(0, depth - p.radius * 0.5) / (p.radius * 1.6))
    if (close > 0.03) {
      // What moves just below drags the surface with it and leaves it dimpled behind.
      const push = (down * 2.6 + along * (trunk ? 0.45 : 1)) * p.size * close * dt
      const beat = (p.foot ? max(0, hypot(down, 0.3 * along) - 0.42) : max(0, speed - 1.5)) * close
      water.touch(x, z, p.radius * 1.5, push, p.foot || p.hand ? min(11, beat * (p.foot ? 9 : 3.4)) * dt : 0)
      if (p.foot && vy > 0.35 && near) for (let n = this.some(beat * 240 * dt); n > 0; n--) this.fling(x, surface, z, vx * 0.3, vz * 0.3, 0.5 + 0.75 * vy, 0.0026)
    }

    if (j.air > 0.02) {
      const track = hypot(x - was.x, y - was.y, z - was.z)
      for (let n = this.some(j.air * (track * 190 + dt * 25) * p.size); n > 0; n--) {
        const u = random()
        const r = () => (random() - 0.5) * p.radius * 1.3
        water.bubble(was.x + (x - was.x) * u + r(), was.y + (y - was.y) * u + r() * 0.6, was.z + (z - was.z) * u + r(), vx * 0.3 + r() * 3, min(0, vy * 0.35), vz * 0.3 + r() * 3, 0.0013 + 0.0052 * random() ** 2.6, surface)
      }
      j.air *= exp(-dt * 3.4)
    }

    // A limb that has pushed hard and stops sheds a whirl, which lingers as a dimple.
    j.rush = max(j.rush * exp(-dt * 1.5), speed)
    if ((p.hand || p.foot) && near && depth < 0.42 && j.rush > 1.25 && speed < j.rush * 0.55) {
      this.swirls.push({ x, z, vx: vx * 0.12, vz: vz * 0.12, age: 0, strength: min(1, j.rush / 2.6) * exp(-depth * 3) })
      if (this.swirls.length > 7) this.swirls.shift()
      j.rush = 0
    }

    if ((p.foot || p.hand) && near && along > 0.35) {
      const ground = water.groundAt(x, z)
      const over = y - ground
      if (over < 0.24) {
        const loose = max(0, 1 - 1.6 * water.brokenAt(x, z))
        for (let n = this.some(loose * min(2.2, along) * (1 - over / 0.24) * 34 * dt); n > 0; n--) {
          const r = () => (random() - 0.5) * 0.12
          water.sand(x + r(), ground + 0.02 + random() * 0.04, z + r(), vx * 0.35 + r(), 0.06 + 0.14 * random(), vz * 0.35 + r(), 0.035 + 0.05 * random(), surface)
        }
      }
    }
  }

  private near(p: Part, t: Track): Joint {
    return t.joints[p.from]!
  }

  /** Where a limb stands through the surface it parts the water and trails a wake of its own. */
  private cross(joints: Joint[], p: Part, i: number, dt: number): void {
    if (i < 2) return
    const a = joints[i]!
    const b = joints[p.from]!
    if (a.depth > 0 === b.depth > 0) return
    const u = a.depth / (a.depth - b.depth)
    const at = (k: 'x' | 'y' | 'z' | 'vx' | 'vz') => a[k] + (b[k] - a[k]) * u
    const vx = at('vx')
    const vz = at('vz')
    const along = hypot(vx, vz)
    if (along < 0.12) return
    const radius = max(0.06, p.radius) * 1.3
    const x = at('x')
    const z = at('z')
    const { water, random } = this
    // Piled up in front, drawn down behind.
    water.touch(x + (vx / along) * radius, z + (vz / along) * radius, radius, -1.9 * min(2, along) * dt, 0)
    water.touch(x - (vx / along) * radius * 0.8, z - (vz / along) * radius * 0.8, radius, 2.4 * min(2, along) * dt, max(0, along - 0.95) * 1.9 * dt)
    for (let n = this.some(max(0, along - 0.9) * 70 * dt); n > 0; n--) {
      const side = random() < 0.5 ? -1 : 1
      this.fling(x + (vx / along) * radius, water.levelAt(x, z), z + (vz / along) * radius, vx * 0.7 + vz * 0.45 * side * random(), vz * 0.7 - vx * 0.45 * side * random(), 0.25 + 0.45 * along, 0.002)
    }
  }

  /** Air let go below: a thin stream between strokes, and now and then a mouthful from a diver. */
  private breathe(t: Track, s: Readonly<Bather>, dt: number, away: number): void {
    const head = t.joints[HEAD]!
    const sunk = head.depth
    if (sunk < 0.04) {
      t.held = 0
      return
    }
    t.held += dt
    if (away > 14 || s.prone < 0.5) return
    const { water, random } = this
    const surface = head.y + sunk
    const diver = s.mode === 'underwater'
    t.puff -= dt
    if (t.puff < -0.7) t.puff = diver ? 2.6 + 2.6 * random() : 0.5 + 0.5 * random()
    const rate = t.puff < 0 ? (diver ? 30 : 22) : 0
    const f = { x: -sin(s.yaw) * 0.09, z: -cos(s.yaw) * 0.09 }
    for (let n = this.some(rate * dt); n > 0; n--) {
      const r = () => (random() - 0.5) * 0.05
      const size = 0.0016 + (diver ? 0.0095 : 0.005) * random() ** 2
      water.bubble(head.x + f.x + r(), head.y - 0.05 + r(), head.z + f.z + r(), head.vx * 0.55 + r() * 5, r() * 4 - 0.1, head.vz * 0.55 + r() * 5, size, surface)
    }
  }

  private fling(x: number, y: number, z: number, vx: number, vz: number, power: number, size: number): void {
    const { random } = this
    const a = random() * 2 * PI
    const out = (0.15 + 0.5 * random()) * power
    const r = random() * 0.06
    this.water.drop(x + cos(a) * r, y, z + sin(a) * r, vx + cos(a) * out, power * (0.25 + 1.2 * random() ** 1.6), vz + sin(a) * out, size * (0.35 + 1.1 * random() ** 2))
  }

  /**
   * A whole body going in at `speed` metres per second. `size` is 1 for a grown person who lands
   * feet first, more for a flat or tucked landing, less for a clean dive.
   */
  plunge(x: number, z: number, speed: number, size: number, surface = this.water.levelAt(x, z)): void {
    const { water, random } = this
    const hard = min(3.2, speed / 2.2)
    const wide = 0.26 * size ** 0.6
    water.touch(x, z, wide, 0.5 * min(2, hard) * size, 0.25)
    for (let n = 0; n < 7; n++) {
      const a = n * 2.4 + random()
      const out = wide * (0.5 + 0.28 * n * min(1.4, hard))
      water.touch(x + cos(a) * out, z + sin(a) * out, 0.09 + 0.12 * random() * size, (1.3 - 1.9 * random()) * min(2, hard) * size, (0.27 + 0.16 * hard) * (1 - n * 0.09))
    }
    // The crown leaves outwards all round, in clumps rather than an even ring.
    const drops = round(min(520, 130 * size * hard ** 1.3))
    for (let n = 0; n < drops; n++) {
      const a = (Math.floor(random() * 11) / 11) * 2 * PI + (random() - 0.5) * 0.5
      const power = speed * (0.25 + 0.5 * random())
      const lean = 0.25 + 0.45 * random()
      water.drop(x + cos(a) * wide, surface, z + sin(a) * wide, cos(a) * power * lean, power, sin(a) * power * lean, 0.0012 + 0.0038 * random() ** 2)
    }
    // Ragged lumps of water that have not broken up yet, and the white haze around them.
    for (let n = round(min(120, 32 * size * hard)); n > 0; n--) {
      const a = random() * 2 * PI
      const power = speed * (0.2 + 0.42 * random())
      const lean = 0.1 + 0.4 * random()
      water.drop(x + cos(a) * wide * 0.8, surface, z + sin(a) * wide * 0.8, cos(a) * power * lean, power, sin(a) * power * lean, 0.004 + 0.005 * random() ** 2)
    }
    if (hard > 1) water.mist(x, surface, z, round(9 * hard * size), speed * 0.42, 0.1)
    const cloud = round(min(640, 260 * size * hard))
    for (let n = 0; n < cloud; n++) {
      const a = random() * 2 * PI
      const r = wide * random() ** 0.5
      water.bubble(x + cos(a) * r, surface - 0.03 - 0.25 * random(), z + sin(a) * r, cos(a) * 0.4, -speed * (0.15 + 1.9 * random() ** 1.8), sin(a) * 0.4, 0.0016 + 0.0095 * random() ** 2.4, surface)
    }
    // The hole closes and throws a column up the middle.
    if (hard > 0.9) this.jets.push({ x, z, in: 0.16 + 0.05 * hard, speed: speed * 0.5, size })
  }

  private settle(dt: number): void {
    const { water, random } = this
    for (let i = this.swirls.length - 1; i >= 0; i--) {
      const s = this.swirls[i]!
      s.age += dt
      s.x += s.vx * dt
      s.z += s.vz * dt
      if (s.age > 1.3) this.swirls.splice(i, 1)
      else water.touch(s.x, s.z, 0.06 + 0.05 * s.age, 7 * s.strength * (1 - s.age / 1.3) * dt, 0)
    }
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i]!
      j.in -= dt
      if (j.in > 0) continue
      this.jets.splice(i, 1)
      const surface = water.levelAt(j.x, j.z)
      water.touch(j.x, j.z, 0.2 * j.size ** 0.5, -1.6 * min(2, j.speed / 2), 0.2)
      for (let n = round(min(260, 70 * j.speed * j.size)); n > 0; n--) {
        const a = random() * 2 * PI
        const out = 0.3 * random()
        water.drop(j.x + cos(a) * 0.06, surface, j.z + sin(a) * 0.06, cos(a) * out, j.speed * (0.4 + 0.8 * random()), sin(a) * out, 0.0012 + 0.0036 * random() ** 2)
      }
    }
  }
}
