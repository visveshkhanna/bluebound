import { Matrix4, Quaternion, Vector3 } from 'three/webgpu'
import type { Table } from '../../people/table'
import type { Surroundings } from './character'
import type { Posture } from './posture'
import { BONE } from './skeleton'
import { tankCentre } from './gearShapes'

const STEP = 1 / 90

interface Ball {
  a: Vector3
  b: Vector3
  r: number
}

/**
 * Long hair as a few chains of points that fall, float and drag behind the head. The strips of
 * strands are skinned to them.
 */
export class Hair {
  private readonly rest: Vector3[]
  private readonly now: Vector3[]
  private readonly was: Vector3[]
  private readonly goal: Vector3[]
  private readonly lengths: number[]
  private readonly along: Vector3[]
  private readonly head = new Matrix4()
  private readonly lastHead = new Vector3()
  private readonly drift = new Vector3()
  private readonly balls: Ball[] = Array.from({ length: 11 }, () => ({ a: new Vector3(), b: new Vector3(), r: 0 }))
  private fresh = true
  private owed = 0

  constructor(
    chains: readonly (readonly (readonly number[])[])[],
    private readonly links: number,
    private readonly pivot: number,
  ) {
    this.rest = chains.flat().map(([x, y, z]) => new Vector3(x, y! - pivot, z))
    const copies = () => this.rest.map((p) => p.clone())
    this.now = copies()
    this.was = copies()
    this.goal = copies()
    this.lengths = this.rest.map((p, i) => (i % links ? p.distanceTo(this.rest[i - 1]!) : 0))
    this.along = this.rest.map((_, i) => {
      const k = i % links
      return this.rest[k === links - 1 ? i : i + 1]!.clone().sub(this.rest[k === 0 ? i : i - 1]!).normalize()
    })
  }

  reset(): void {
    this.fresh = true
  }

  /** `wet` is 0 to 1. Heavy wet hair hangs; hair under water floats and trails. */
  update(posture: Posture, root: Matrix4, size: number, wet: number, around: Surroundings, tank = false): void {
    const { now, was, goal, rest, head, links, lengths, balls, drift, lastHead } = this
    boneMatrix(posture, BONE.head, head)
    head.premultiply(root)
    rest.forEach((p, i) => goal[i]!.copy(p).applyMatrix4(head))
    const centre = middle.copy(goal[0]!)
    const jumped = centre.distanceToSquared(lastHead) > 1
    lastHead.copy(centre)
    if (this.fresh || jumped) {
      goal.forEach((g, i) => (now[i]!.copy(g), was[i]!.copy(g)))
      this.fresh = false
      this.owed = 0
    }
    this.shapes(posture, root, size, tank)
    this.owed = Math.min(this.owed + around.dt, 5 * STEP)
    const level = around.waterAt(centre.x, centre.z)
    const bed = around.groundAt(centre.x, centre.z) + 0.02
    const t = around.time
    for (; this.owed >= STEP; this.owed -= STEP) {
      // Water and wind push each lock a little differently.
      drift.set(Math.sin(t * 1.1), Math.sin(t * 0.83 + 1), Math.cos(t * 0.97))
      for (let i = 0; i < now.length; i++) {
        const k = i % links
        const p = now[i]!
        const q = was[i]!
        if (k === 0) {
          // The roots travel with the head, spread over the steps of this frame.
          q.copy(p)
          p.lerp(goal[i]!, Math.min(1, STEP / Math.max(STEP, this.owed)))
          continue
        }
        const under = Math.min(1, Math.max(0, (level - p.y) / 0.06))
        const loose = k / (links - 1)
        const keep = (1 - under) * (0.985 - 0.02 * wet) + under * 0.9
        const vx = (p.x - q.x) * keep
        const vy = (p.y - q.y) * keep
        const vz = (p.z - q.z) * keep
        q.copy(p)
        const sway = Math.sin(t * 1.7 + i * 2.4)
        const g = (1 - under) * -9.81 + under * (1.7 + 0.7 * Math.sin(t * 0.7 + i * 0.19))
        const wind = (1 - under) * (1 - 0.8 * wet) * 0.5 + under * 0.98
        p.x += vx + (drift.x + sway) * wind * STEP * STEP
        p.y += vy + (g + drift.y * under * 0.5) * STEP * STEP
        p.z += vz + (drift.z - sway) * wind * STEP * STEP
        // A memory of its dressed shape, strongest at the top of the head.
        const hold = (1 - loose) ** 2 * 0.1 * (1 - 0.91 * under) + 0.012 * (1 - under) * (1 - 0.85 * wet)
        p.lerp(goal[i]!, hold)
        if (p.y < bed) p.y = bed
      }
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < now.length; i++) {
          if (i % links === 0) continue
          const p = now[i]!
          const up = now[i - 1]!
          const d = delta.copy(p).sub(up)
          const l = d.length() || 1e-6
          p.copy(up).addScaledVector(d, (lengths[i]! * size) / l)
          for (const ball of balls) pushOut(p, ball)
        }
      }
    }
  }

  private shapes(posture: Posture, root: Matrix4, size: number, tank: boolean): void {
    const end = (p: Vector3, bone: number, turned: number, x: number, y: number, z: number) => {
      turnBy.fromArray(posture.turn, turned * 4)
      p.fromArray(posture.at, bone * 3).add(delta.set(x, y, z).applyQuaternion(turnBy)).applyMatrix4(root)
    }
    const put = (i: number, a: number, b: number, r: number, lift = 0, back = 0) => {
      const ball = this.balls[i]!
      end(ball.a, a, a, 0, lift, back)
      end(ball.b, b, a, 0, lift, back)
      ball.r = r * size
    }
    put(0, BONE.head, BONE.head, 0.098, 0.1, -0.025)
    put(1, BONE.armR, BONE.armL, 0.07, -0.01, -0.02)
    put(2, BONE.chest, BONE.spine, 0.12, 0.02, -0.005)
    put(3, BONE.armR, BONE.foreR, 0.052)
    put(4, BONE.armL, BONE.foreL, 0.052)
    put(5, BONE.neck, BONE.head, 0.06, 0, -0.01)
    for (const side of [-1, 1]) {
      const shoulder = this.balls[side === -1 ? 8 : 9]!
      end(shoulder.a, BONE.chest, BONE.chest, side * 0.072, 0.09, 0.038)
      end(shoulder.b, BONE.chest, BONE.chest, side * 0.062, -0.088, 0.018)
      shoulder.r = 0.104 * size
    }
    const [, , , , , , bust, sight, , , worn] = this.balls
    end(bust!.a, BONE.chest, BONE.chest, 0.068, 0.002, -0.052)
    end(bust!.b, BONE.chest, BONE.chest, -0.068, 0.002, -0.052)
    bust!.r = 0.078 * size
    // Reaches out ahead of the eyes, so that floating hair parts around the face.
    end(sight!.a, BONE.head, BONE.head, 0, 0.075, -0.06)
    end(sight!.b, BONE.head, BONE.head, 0, 0.06, -0.24)
    sight!.r = 0.078 * size
    end(worn!.a, BONE.chest, BONE.chest, 0, -0.2, tankCentre(true))
    end(worn!.b, BONE.chest, BONE.chest, 0, 0.2, tankCentre(true))
    worn!.r = tank ? 0.088 * size : 0
  }

  /** Writes each point as a bone: how it has turned and moved from where it was modelled. */
  write(table: Table, row: number, root: Matrix4): void {
    const { now, rest, along, links, head, pivot } = this
    inverse.copy(root).invert()
    headTurn.setFromRotationMatrix(rotation.extractRotation(local.multiplyMatrices(inverse, head)))
    for (let i = 0; i < now.length; i++) {
      const k = i % links
      const a = middle.copy(now[k === links - 1 ? i : i + 1]!).applyMatrix4(inverse)
      const b = delta.copy(now[k === 0 ? i : i - 1]!).applyMatrix4(inverse)
      a.sub(b).normalize()
      const from = b.copy(along[i]!).applyQuaternion(headTurn)
      turnBy.setFromUnitVectors(from, a)
      // Near the scalp a lock slides more than it turns, since its neighbours hang from other roots.
      turnBy.slerp(none, 1 - (k / (links - 1)) ** 0.7).multiply(headTurn)
      const e = local.makeRotationFromQuaternion(turnBy).elements
      const p = a.copy(now[i]!).applyMatrix4(inverse)
      const r = rest[i]!
      const y = r.y + pivot
      for (let n = 0; n < 3; n++) {
        out[n * 4] = e[n]!
        out[n * 4 + 1] = e[4 + n]!
        out[n * 4 + 2] = e[8 + n]!
        out[n * 4 + 3] = p.getComponent(n) - e[n]! * r.x - e[4 + n]! * y - e[8 + n]! * r.z
      }
      table.strand(row, i, out)
    }
  }
}

const middle = new Vector3()
const delta = new Vector3()
const turnBy = new Quaternion()
const headTurn = new Quaternion()
const none = new Quaternion()
const inverse = new Matrix4()
const local = new Matrix4()
const rotation = new Matrix4()
const out = new Float32Array(12)
const axis = new Vector3()

/** Moves points modelled around the middle of the torso along with one bone. */
function boneMatrix(posture: Posture, bone: number, to: Matrix4): void {
  const { build, at, turn } = posture
  to.makeRotationFromQuaternion(turnBy.fromArray(turn, bone * 4))
  delta.fromArray(build.at, bone * 3).applyMatrix4(to)
  to.setPosition(at[bone * 3]! - delta.x, at[bone * 3 + 1]! - delta.y, at[bone * 3 + 2]! - delta.z)
}

function pushOut(p: Vector3, { a, b, r }: Ball): void {
  axis.copy(b).sub(a)
  const l = axis.lengthSq()
  const t = l > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * axis.x + (p.y - a.y) * axis.y + (p.z - a.z) * axis.z) / l)) : 0
  const x = p.x - a.x - axis.x * t
  const y = p.y - a.y - axis.y * t
  const z = p.z - a.z - axis.z * t
  const d = Math.hypot(x, y, z)
  if (d >= r || d === 0) return
  const s = (r - d) / d
  p.x += x * s
  p.y += y * s
  p.z += z * s
}
