import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import type { Boat } from '../sim/boat'
import type { Swimmer } from '../sim/types'
import type { Character, Surroundings } from './character/character'

export type View = 'third' | 'first'

const { sin, cos, asin, exp, max, min } = Math
/** The eye is kept at least this far from the ground. */
const CLEARANCE = 0.3
/** In third person, distance kept from the water line so waves do not lap across the view. */
const WATERLINE = 0.32
/** Radians the swimmer may sit above or below the middle of the picture. */
const FRAME = 0.4

/** How far the camera stands back from each small craft, as a share of that for the boat. */
const BACK = { kayak: 0.28, paddleboard: 0.34, sail: 0.85 } as const

const smooth = (t: number) => t * t * (3 - 2 * t)

export class CameraRig {
  readonly camera = new PerspectiveCamera(60, 1, 0.08, 9000)
  view: View = 'third'
  reducedMotion = false
  /** Degrees from the bottom of the picture to its top in third person. First person shows a little more. */
  fov = 58
  /** Metres from the swimmer in third person. */
  private reach = 3.4
  boats: readonly Boat[] = []
  /** A better place than behind the swimmer, the point to look at from there, and how much it counts. Third person only. */
  readonly follow = { at: new Vector3(), look: new Vector3(), weight: 0 }
  /** Radians to the left that the view from the eyes turns by itself, towards something the player has not seen. */
  aside = 0
  gathering?: { target: Vector3; weight: number }
  private wildlife?: Readonly<{ x: number; y: number; z: number }>
  private watching = 0
  private closeUp = Infinity
  private flank: number | undefined
  private attention = 0
  private glance = 0
  private readonly target = new Vector3()
  private readonly third = new Vector3()
  private readonly first = new Vector3()
  private readonly back = new Vector3()
  /** 0 is third person, 1 is first. */
  private blend = 0
  /** 0 keeps the camera under water, 1 above. */
  private side = 1
  private submerged = false
  private clear = 1
  private fresh = true
  private speed = 0
  private deck = 0
  /** 1 while swimming along, when the view rises off the line of the legs. */
  private trail = 0
  /** No room behind the swimmer, in a passage hardly wider than they are. */
  private tight = false

  watch(at: { x: number; y: number; z: number }, seconds: number, closeUp = Infinity, flank?: number) {
    if (flank !== undefined && !this.reducedMotion) this.attention = 1
    this.flank = flank
    this.closeUp = closeUp
    this.wildlife = at
    this.watching = seconds
  }

  reset(): void {
    this.watching = this.attention = 0
    this.fresh = true
  }

  zoom(steps: number): void {
    this.reach = min(6, max(2, this.reach * 1.1 ** steps))
  }

  /** True once the view is close enough to the eyes that the head would block it. */
  get insideHead(): boolean {
    return this.blend > 0.75
  }

  update(s: Readonly<Swimmer>, body: Character, yaw: number, pitch: number, around: Surroundings): void {
    const { dt } = around
    const { camera, target, third, first, back } = this
    const settle = (rate: number) => (this.fresh ? 1 : 1 - exp(-rate * dt))

    const goal = !s.vitals?.resting && (this.view === 'first' || this.tight) ? 1 : 0
    if (this.fresh || this.reducedMotion) this.blend = goal
    else this.blend += max(-dt / 0.45, min(dt / 0.45, goal - this.blend))

    const { roofAt = () => Infinity } = around
    // Third person: behind the look direction, eased vertically so steps and waves do not shake it.
    const swim = s.prone
    const along = s.passage ? 0 : swim * min(1, Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z) / 0.5)
    this.trail += (along * (s.mode === 'underwater' ? 1 : 0.35) - this.trail) * settle(2)
    const { trail } = this
    // Someone lying along the water is watched at the shoulders, where the arms work.
    const lead = 0.45 * min(1, 2.5 * trail) * cos(s.pitch)
    target.x = body.centre.x - sin(s.yaw) * lead
    target.z = body.centre.z - cos(s.yaw) * lead
    const height = body.centre.y + 0.42 + (s.mode === 'underwater' ? -0.1 : 0.3) * swim
    target.y = this.fresh ? height : target.y + (height - target.y) * settle(s.mode === 'underwater' ? 14 : 8)
    target.y = min(target.y, roofAt(target.x, target.z) - 0.3)
    const deck = s.crew ? BACK[s.crew.kind] : Number(!!s.passage && s.passage.phase !== 'glide')
    this.deck += (deck - this.deck) * settle(3)
    pitch -= this.deck * (1 - this.blend) * 0.2
    const beside = 0.34 * trail * max(0, 2 * trail - 1)
    const reach = (trail * 1.3 + this.reach + this.deck * 3.7) * (1 - 0.2 * (1 - this.side))
    // Looking up stops lowering the camera at the ground or the surface, or it would close in on the swimmer.
    const ground = around.groundAt(target.x, target.z) + CLEARANCE
    const surface = around.waterAt(target.x, target.z) + WATERLINE
    const lowest = ground + max(0, surface - ground) * this.side
    const orbit = min(max(-1.5, pitch - 0.55 * trail), asin(max(-1, min(1, (target.y - lowest) / reach))))
    const round = yaw + beside
    back.set(sin(round) * cos(orbit), -sin(orbit), cos(round) * cos(orbit))
    third.copy(target).addScaledVector(back, reach)

    const bed = around.groundAt(third.x, third.z)
    const water = around.waterAt(third.x, third.z)
    const room = s.mode === 'underwater' && water - bed > 2 * CLEARANCE + WATERLINE
    // Stays on its own side of the surface until the view has clearly moved to the other.
    const down = around.waterAt(target.x, target.z) - body.centre.y
    if (!room) this.submerged = false
    // Goes under together with a diver, so that the reef is in view and not the top of the sea.
    else if (down > 0.65) this.submerged = true
    else if (Math.abs(third.y - water) > 0.12 || this.fresh) this.submerged = third.y < water
    this.side += (Number(!this.submerged) - this.side) * settle(9)
    const above = max(third.y, water + WATERLINE)
    const below = min(third.y, water - WATERLINE)
    third.y = below + (above - below) * this.side
    // In a cave the line to the camera stops at a wall. Going over it would lead through the roof.
    const caved = min(roofAt(target.x, target.z), roofAt(third.x, third.z)) < Infinity
    if (!caved || bed < target.y) third.y = max(third.y, bed + CLEARANCE)
    // Under a level roof, such as sea ice, it keeps its distance just beneath it.
    const lid = roofAt(third.x, third.z) - 0.35
    if (lid < third.y && lid > target.y - 0.5 && lid > bed + CLEARANCE) third.y = lid
    let pushed = 0
    for (const boat of this.boats) pushed = max(pushed, this.avoid(boat, third, bed))

    const walled = around.topAt !== undefined && around.topAt(third.x, third.z, 0.2) > target.y
    const open = this.sight(target, third, around)
    this.clear += (open - this.clear) * (open < this.clear ? (caved || walled ? 1 : settle(30)) : settle(4))
    if (caved) {
      // Small steps, since a cave can be little wider than the swimmer.
      const far = back.copy(third)
      const fits = () => third.y > around.groundAt(third.x, third.z) + 0.15 && third.y < roofAt(third.x, third.z) - 0.15
      do third.lerpVectors(target, far, this.clear)
      while (!fits() && (this.clear -= 0.03) > 0)
      this.clear = max(0, this.clear)
    } else third.lerpVectors(target, third, this.clear)
    const space = target.distanceTo(third)
    this.tight = caved && s.mode === 'underwater' && space < (this.tight ? 2.4 : 1.5)
    if (!caved) third.y = max(third.y, around.groundAt(third.x, third.z) + CLEARANCE * 0.7)

    // First person: at the eyes, held off the water line while swimming at the surface.
    first.copy(body.eye)
    const over = around.waterAt(first.x, first.z)
    if (s.mode === 'surface' && s.activity === 'snorkel') first.y += (over - 0.14 - first.y) * smooth(swim)
    else if (s.mode === 'surface') {
      // Swimming on while looking down is a dive. Left above the water, the view would look down on the swimmer's own shoulders.
      const { eye, centre } = body
      const lying = smooth(min(1, max(0, 1.5 - (eye.y - centre.y) / max(0.01, Math.hypot(eye.x - centre.x, eye.z - centre.z)))))
      const down = smooth(min(1, max(0, (-0.6 - pitch) / 0.2)))
      first.y += (max(first.y, over + 0.14) - first.y) * smooth(min(1, swim * 1.5)) * (1 - lying * down)
    }
    first.y = max(min(first.y, roofAt(first.x, first.z) - 0.1), around.groundAt(first.x, first.z) + 0.16)

    const t = smooth(this.blend)
    const { follow } = this
    const led = smooth(min(1, follow.weight))
    if (led > 0) third.lerp(follow.at, led)
    camera.position.lerpVectors(third, first, t)
    // Where the ground or the surface pushed the camera off its line, tilt to keep the swimmer in view.
    const away = Math.hypot(body.centre.x - third.x, body.centre.z - third.z)
    const swimmer = Math.atan2(body.centre.y - third.y, max(0.2, away))
    const frame = FRAME - 0.22 * pushed - 0.2 * min(1, 2 * trail)
    const held = min(swimmer + frame, max(swimmer - frame, pitch))
    let tilt = s.vitals?.resting ? Math.atan2(s.position.y + 0.24 - third.y, max(0.2, away)) : held
    this.glance = this.reducedMotion ? 0 : this.glance + (this.aside - this.glance) * settle(2.2)
    let way = yaw + beside * 0.75 * (1 - t) + this.glance * t
    if (led > 0) {
      const dx = follow.look.x - third.x, dz = follow.look.z - third.z
      const turn = Math.atan2(-dx, -dz) - way
      way += Math.atan2(sin(turn), cos(turn)) * led * (1 - t)
      tilt += (Math.atan2(follow.look.y - third.y, Math.hypot(dx, dz)) - tilt) * led
    }
    if (this.gathering && !this.reducedMotion && t > 0) {
      const { target, weight } = this.gathering
      const dx = first.x - target.x, dz = first.z - target.z
      const shift = Math.atan2(dx, dz) - way
      way += Math.atan2(sin(shift), cos(shift)) * weight * t
      pitch += (Math.atan2(target.y - first.y, Math.hypot(dx, dz)) - pitch) * weight
    }
    let elevation = tilt + (pitch - tilt) * t
    this.watching -= dt
    this.attention += (Number(this.watching > 0) - this.attention) * settle(6)
    if (this.reducedMotion || s.passage || s.crew || s.ride) this.watching = this.attention = 0
    if (this.wildlife && this.attention > 0.01) {
      const at = this.wildlife, eye = camera.position
      const focus = this.attention
      const side = (1 - t) * 1.9 * focus
      eye.x += cos(yaw) * side
      eye.z -= sin(yaw) * side
      const water = around.waterAt(eye.x, eye.z)
      if (s.mode === 'surface' && at.y < water) eye.y += (water - 1 - eye.y) * focus
      if (this.flank !== undefined) {
        eye.x += (at.x + cos(this.flank) * this.closeUp - eye.x) * focus
        eye.z += (at.z - sin(this.flank) * this.closeUp - eye.z) * focus
        eye.y += (Math.min(at.y + 0.75, water - 0.4) - eye.y) * focus
      }
      const gap = eye.distanceTo(at)
      if (gap > this.closeUp) eye.lerp(at, focus * (1 - this.closeUp / gap))
      eye.y = max(around.groundAt(eye.x, eye.z) + CLEARANCE, min(eye.y, roofAt(eye.x, eye.z) - CLEARANCE))
      const dx = eye.x - at.x, dz = eye.z - at.z
      const turn = Math.atan2(dx, dz) - way
      way += Math.atan2(sin(turn), cos(turn)) * focus
      elevation += (Math.atan2(at.y - eye.y, Math.hypot(dx, dz)) - elevation) * focus
    }
    camera.rotation.set(elevation, way, 0, 'YXZ')
    this.speed += (Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z) - this.speed) * settle(3)
    const rush = this.reducedMotion ? 0 : 5 * smooth(min(1, max(0, (this.speed - 1.5) / 2.5)))
    camera.fov = this.fov + 14 * t + rush
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    this.fresh = false
  }

  /** Goes over a boat in the way, or under its hull when there is room. Returns how near it is, 0 to 1. */
  private avoid(boat: Boat, at: Vector3, bed: number): number {
    const dx = at.x - boat.x
    const dz = at.z - boat.z
    const across = Math.abs(dx * cos(boat.yaw) - dz * sin(boat.yaw)) - 1.3
    const along = Math.abs(dx * sin(boat.yaw) + dz * cos(boat.yaw)) - 3.5
    const gap = Math.hypot(max(0, across), max(0, along))
    if (gap > 1.2) return 0
    const near = smooth(min(1, (1.2 - gap) / 0.9))
    const under = boat.y - 1.2
    if (this.side < 0.5 && under > bed + CLEARANCE) at.y += (min(at.y, under) - at.y) * near
    else at.y += (max(at.y, boat.y + 2.3) - at.y) * near
    return near
  }

  /** How much of the line from the swimmer to the camera is free of ground. */
  private sight(from: Vector3, to: Vector3, around: Surroundings): number {
    const { roofAt = () => Infinity, topAt = () => -Infinity } = around
    const steps = 14
    for (let i = 2; i <= steps; i++) {
      const t = i / steps
      const x = from.x + (to.x - from.x) * t
      const y = from.y + (to.y - from.y) * t
      const z = from.z + (to.z - from.z) * t
      if (y < topAt(x, z, 0.2) + 0.2) return max(0.05, (i - 1.5) / steps)
      if (y < around.groundAt(x, z) + 0.12 || y > roofAt(x, z) - 0.2) return max(0.12, (i - 1.5) / steps)
    }
    return 1
  }

  /** Behind the start screen: the chosen swimmer on the sand, with the bay beyond them. */
  portrait(time: number, body: Character, seaward: number, around: Surroundings, close = false): void {
    const { camera, target, back } = this
    const sway = this.reducedMotion ? 0 : 0.1 * sin(time * 0.13)
    const wide = camera.aspect > 1.1
    const yaw = seaward - 0.5 + sway
    const away = wide ? (close ? 4.3 : 3.5) : close ? 5.2 : 4.6
    target.copy(body.centre)
    // For a close look all of the body shows, down to the fins.
    target.y += close ? 0.1 : 0.22
    back.set(sin(yaw), 0.06, cos(yaw))
    camera.position.copy(target).addScaledVector(back, away)
    camera.position.y = max(camera.position.y, around.groundAt(camera.position.x, camera.position.z) + 1)
    // The panel covers the left of the picture, so the swimmer stands right of the middle.
    camera.rotation.set(-0.05, yaw + (wide ? (close ? 0.27 : 0.3) * Math.min(1.1, camera.aspect / 1.78) : 0), 0, 'YXZ')
    camera.fov = 40
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    this.fresh = true
  }

  /** A fixed view, for automated checks. */
  place(x: number, y: number, z: number, yaw: number, pitch: number): void {
    this.camera.position.set(x, y, z)
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ')
    this.camera.updateMatrixWorld()
    this.fresh = true
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }
}
