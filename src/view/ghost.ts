import { Group, Mesh, MeshBasicNodeMaterial, SphereGeometry } from 'three/webgpu'
import { replay, type Run } from '../game/ghost'

export class Ghost {
  readonly object = new Group()
  private readonly figure = new Group()
  private readonly shape = new SphereGeometry(1, 16, 10)
  private readonly mist = new MeshBasicNodeMaterial({ color: 0xb4fff7, transparent: true, opacity: 0.49, depthWrite: false })
  private readonly arms: Group[] = []
  private readonly hull = this.part(this.object, 0, 0, 0, 0.33, 0.08, 1.55)

  private part(parent: Group, x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new Mesh(this.shape, this.mist)
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.renderOrder = 4
    parent.add(mesh)
    return mesh
  }

  constructor(private water: (x: number, z: number) => number) {
    this.object.visible = false
    this.object.add(this.figure)
    this.part(this.figure, 0, 0.14, 0, 0.21, 0.39, 0.14)
    this.part(this.figure, 0, 0.65, -0.04, 0.11, 0.15, 0.12)
    for (const side of [-1, 1]) {
      this.part(this.figure, side * 0.095, -0.51, 0, 0.092, 0.47, 0.1)
      const shoulder = new Group()
      shoulder.position.set(side * 0.22, 0.4, 0)
      this.part(shoulder, 0, -0.32, 0, 0.067, 0.37, 0.07)
      this.figure.add(shoulder)
      this.arms.push(shoulder)
    }
  }

  show(run?: Run, seconds = 0, sea = 0) {
    const p = run && replay(run, seconds)
    this.object.visible = !!p
    if (!p || !run) return
    const { x, y, z, yaw, prone } = p
    const riding = !['swim', 'freedive', 'scuba', 'snorkel'].includes(run.activity)
    this.hull.visible = riding
    this.object.position.set(x + 0.9 * Math.cos(yaw), y + sea, z - 0.9 * Math.sin(yaw))
    this.object.rotation.y = yaw
    const level = this.water(this.object.position.x, this.object.position.z)
    if (riding || Math.abs(y + sea - level) < 0.85) this.object.position.y = level
    this.figure.position.y = riding ? 1 - 0.78 * prone : 0.03
    this.figure.rotation.x = -prone * Math.PI / 2
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i]!
      arm.rotation.x = prone * (seconds * 4.4 + i * Math.PI)
      arm.rotation.z = (i ? 1 : -1) * (1.2 - prone)
    }
  }
}
