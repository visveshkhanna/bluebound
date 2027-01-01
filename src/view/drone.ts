import { MathUtils, Vector3, type PerspectiveCamera } from 'three/webgpu'
import type { Intent } from '../sim/types'

const { sin, cos, min, max, exp } = Math
const SLOWEST = 1
const FASTEST = 120
const CEILING = 1500

/** A camera that flies anywhere, above the water or below it. */
export class Drone {
  /** Metres per second. */
  speed = 12
  /** Height of the picture in degrees. */
  fov = 60
  private readonly velocity = new Vector3()
  private readonly wish = new Vector3()
  private yaw = 0
  private pitch = 0

  constructor(
    readonly camera: PerspectiveCamera,
    private readonly land: { heightAt(x: number, z: number): number; landAt(x: number, z: number): number; roofAt(x: number, z: number): number; walls?: { topAt(x: number, z: number, room?: number): number } },
  ) {}

  zoom(steps: number): void {
    this.speed = MathUtils.clamp(this.speed * 0.8 ** steps, SLOWEST, FASTEST)
  }

  stop(): void {
    this.velocity.set(0, 0, 0)
  }

  update(dt: number, intent: Readonly<Intent>): void {
    const { camera, velocity, wish } = this
    this.yaw = intent.yaw
    this.pitch = intent.pitch
    const { forward, strafe, vertical } = intent
    const level = forward * cos(this.pitch)
    wish.set(
      strafe * cos(this.yaw) - level * sin(this.yaw),
      vertical + forward * sin(this.pitch),
      -strafe * sin(this.yaw) - level * cos(this.yaw),
    )
    wish.clampLength(0, 1).multiplyScalar(this.speed * (intent.fast ? 4 : 1))
    velocity.lerp(wish, 1 - exp(-6 * dt))
    const p = camera.position
    const { x, z } = p
    const cave = p.y < this.land.roofAt(x, z) && this.land.roofAt(x, z) < Infinity
    p.addScaledVector(velocity, dt)
    p.x = MathUtils.clamp(p.x, -CEILING, CEILING)
    p.z = MathUtils.clamp(p.z, -CEILING, CEILING)
    const ground = this.land.heightAt(p.x, p.z) + 0.3
    const roof = this.land.roofAt(p.x, p.z) - 0.3
    const top = (this.land.walls?.topAt(p.x, p.z, 0.3) ?? -Infinity) + 0.3
    if ((cave && (ground > p.y + 2 || roof < ground)) || (top > p.y + 1.5 && !(this.land.walls!.topAt(x, z, 0.3) > p.y))) {
      p.x = x
      p.z = z
    } else if (roof < Infinity && (cave || p.y < roof)) p.y = max(ground, min(roof, p.y))
    else p.y = min(CEILING, max(p.y, this.land.landAt(p.x, p.z) + 0.3, top))
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    camera.fov = this.fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}
