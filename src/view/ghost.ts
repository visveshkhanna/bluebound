import { Group, Mesh, MeshBasicNodeMaterial, SphereGeometry } from 'three/webgpu'
import { normalView, vec3 } from 'three/tsl'
import type { Game } from '../game/game'
import { replay, type Run } from '../game/ghost'
import { place } from '../people/materials'
import { Table } from '../people/table'
import type { Animator } from './character/animator'

export class Ghost {
  readonly object = new Group()
  private readonly table = new Table(1)
  private animator?: Animator
  private readonly hull = new Mesh(new SphereGeometry(1, 16, 10), new MeshBasicNodeMaterial({ color: 0xb4fff7, transparent: true, opacity: 0.4, depthWrite: false }))

  constructor(private game: Game) {
    this.object.visible = false
    this.hull.scale.set(0.33, 0.08, 1.55)
    this.object.add(this.hull)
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
    return animator
  }

  show(run?: Run, seconds = 0, dt = 0) {
    const p = run && replay(run, seconds)
    this.object.visible = !!p
    if (!p || !run) { this.animator?.reset(); return }
    const { stage, swimmer } = this.game
    const animator = this.animator ??= this.swimmer()
    const { yaw, prone } = p
    const x = p.x + 1.35 * Math.cos(yaw), z = p.z - 1.35 * Math.sin(yaw)
    const water = stage.waterAt(x, z)
    const riding = !['swim', 'freedive', 'scuba', 'snorkel'].includes(run.activity)
    this.hull.visible = riding
    this.hull.position.set(x, water, z)
    this.hull.rotation.y = yaw
    const under = !riding && p.y < water - 0.85
    const ahead = replay(run, Math.min(seconds + 0.1, run.seconds))!
    const velocity = { x: (ahead.x - p.x) * 10, y: 0, z: (ahead.z - p.z) * 10 }
    const effort = Math.min(1, Math.hypot(velocity.x, velocity.z) / 1.5)
    const y = riding ? water + 0.1 : under ? p.y : water - 0.14
    animator.pose({ ...swimmer, position: { x, y, z }, velocity, yaw, prone, effort, phase: seconds * 0.78 % 1,
      activity: run.activity, mode: under ? 'underwater' : 'surface', pitch: 0, height: animator.build.height },
      { dt, time: seconds, waterAt: stage.waterAt, groundAt: stage.groundAt })
    this.table.place(0, animator.root, 0, under || riding ? 0 : 0.1)
    this.table.bones(0, animator.posture)
    this.table.commit()
  }
}
