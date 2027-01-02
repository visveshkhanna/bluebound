import { Group, Mesh, MeshBasicNodeMaterial, SphereGeometry } from 'three/webgpu'
import { normalView, vec3 } from 'three/tsl'
import type { Game } from '../game/game'
import { replay, type Run } from '../game/ghost'
import { place } from '../people/materials'
import { Table } from '../people/table'
import type { Animator } from './character/animator'

import { HULLS, isCraft } from '../sim/craft'

export class Ghost {
  readonly object = new Group()
  private readonly table = new Table(1)
  private animator?: Animator
  private body?: Mesh
  private readonly figure = new Group()
  private readonly shape = new SphereGeometry(1, 16, 10)
  private readonly mist = new MeshBasicNodeMaterial({ color: 0xb4fff7, transparent: true, opacity: 0.49, depthWrite: false })
  private readonly arms: Group[] = []
  private readonly legs: Group[] = []
  private readonly hull = this.part(this.object, 0, 0, 0, 0.33, 0.08, 1.55)
  private readonly sail = this.part(this.object, 0, 3, -0.2, 0.03, 2.6, 0.95)

  private part(parent: Group, x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new Mesh(this.shape, this.mist)
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.renderOrder = 4
    parent.add(mesh)
    return mesh
  }

  constructor(private game: Game) {
    this.object.visible = false
    this.object.add(this.figure)
    this.part(this.figure, 0, 0.14, 0, 0.21, 0.39, 0.14)
    this.part(this.figure, 0, 0.65, -0.04, 0.11, 0.15, 0.12)
    for (const side of [-1, 1]) {
      const hip = new Group()
      hip.position.set(side * 0.095, -0.05, 0)
      this.part(hip, 0, -0.46, 0, 0.092, 0.47, 0.1)
      this.figure.add(hip)
      this.legs.push(hip)
      const shoulder = new Group()
      shoulder.position.set(side * 0.22, 0.4, 0)
      this.part(shoulder, 0, -0.32, 0, 0.067, 0.37, 0.07)
      this.figure.add(shoulder)
      this.arms.push(shoulder)
    }
  }

  private swimmer() {
    const { geometry, animator } = this.game.human.replayBody()
    const material = new MeshBasicNodeMaterial({ transparent: true, opacity: 0.55, depthWrite: false })
    material.positionNode = place(this.table)
    material.colorNode = vec3(0.32, 0.86, 0.94).add(normalView.z.abs().oneMinus().mul(0.5))
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 4
    this.object.add(mesh)
    this.body = mesh
    return animator
  }

  show(run?: Run, seconds = 0, dt = 0, sea = 0) {
    const p = run && replay(run, seconds, !!this.game.site.info.pool)
    this.object.visible = !!p
    if (!p || !run) { this.animator?.reset(); return }
    const { x, y, z, yaw, prone } = p
    const riding = !['swim', 'freedive', 'scuba', 'snorkel'].includes(run.activity)
    const craft = isCraft(run.activity) ? run.activity : undefined
    this.figure.visible = riding
    if (this.body) this.body.visible = !riding
    const sitting = craft === 'kayak' || craft === 'sail'
    const beside = craft ? 1 + HULLS[craft].beam : 0.9
    this.hull.visible = riding
    this.hull.scale.set(craft ? HULLS[craft].beam / 2 : 0.33, craft ? HULLS[craft].draft + 0.08 : 0.08, craft ? HULLS[craft].length / 2 : 1.55)
    this.sail.visible = craft === 'sail'
    if (!riding) {
      this.object.position.set(0, 0, 0)
      this.object.rotation.y = 0
      this.swim(run, seconds, dt, { ...p, y: p.y + sea })
      return
    }
    this.object.position.set(x + beside * Math.cos(yaw), y, z - beside * Math.sin(yaw))
    this.object.rotation.y = yaw
    const level = this.game.stage.waterAt(this.object.position.x, this.object.position.z)
    this.object.position.y = level
    this.figure.position.y = sitting ? HULLS[craft].seat.y + 0.2 : 1 - 0.78 * prone
    this.figure.rotation.x = -prone * Math.PI / 2
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i]!
      this.legs[i]!.rotation.x = sitting ? 1.35 : 0
      arm.rotation.x = prone * (seconds * 4.4 + i * Math.PI)
      arm.rotation.z = (i ? 1 : -1) * (1.2 - prone)
      if (craft) {
        arm.rotation.x = 1 + (craft === 'sail' ? 0 : 0.35 * Math.sin(seconds * 3.5 + i * Math.PI))
        arm.rotation.z = 0
      }
    }
  }

  private swim(run: Run, seconds: number, dt: number, p: NonNullable<ReturnType<typeof replay>>) {
    const { stage, swimmer } = this.game
    const animator = this.animator ??= this.swimmer()
    const { yaw, prone } = p
    const x = p.x + 1.35 * Math.cos(yaw), z = p.z - 1.35 * Math.sin(yaw)
    const water = stage.waterAt(x, z)
    const under = p.y < water - 0.85
    const ahead = replay(run, Math.min(seconds + 0.1, run.seconds), !!this.game.site.info.pool)!
    const velocity = { x: (ahead.x - p.x) * 10, y: 0, z: (ahead.z - p.z) * 10 }
    const effort = Math.min(1, Math.hypot(velocity.x, velocity.z) / 1.5)
    const y = under ? p.y : water - 0.14
    animator.pose({ ...swimmer, position: { x, y, z }, velocity, yaw, prone, effort, phase: seconds * 0.78 % 1,
      activity: run.activity, mode: under ? 'underwater' : 'surface', pitch: 0, height: animator.build.height },
      { dt, time: seconds, waterAt: stage.waterAt, groundAt: stage.groundAt })
    this.table.place(0, animator.root, 0, under ? 0 : 0.1)
    this.table.bones(0, animator.posture)
    this.table.commit()
  }
}
