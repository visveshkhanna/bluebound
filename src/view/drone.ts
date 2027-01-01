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
    private readonly groundAt: (x: number, z: number) => number,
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
    const p = camera.position.addScaledVector(velocity, dt)
    p.x = MathUtils.clamp(p.x, -CEILING, CEILING)
    p.z = MathUtils.clamp(p.z, -CEILING, CEILING)
    p.y = min(CEILING, max(p.y, this.groundAt(p.x, p.z) + 0.3))
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    camera.fov = this.fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}
