import { Mesh, Vector3, type Group, type MeshStandardNodeMaterial } from 'three/webgpu'
import type { Person } from '../people/crowd'
import { TICK } from '../sim/types'
import { rescueBoard } from '../view/boards'
import type { Game } from './game'

type Point = { x: number; y: number; z: number }

export class Response {
  private board?: Group
  private rider?: Person
  private readonly at = new Vector3()
  private readonly foot = new Vector3()
  private returning = false
  private parked = false
  private prone = 0

  constructor(private game: Game, readonly crowd = game.company?.crowd) {
    const tower = crowd?.props?.find(p => p.kind === 'tower')
    if (!tower || game.site.info.pool) return
    const x = tower.x + 2.1 * Math.sin(tower.yaw), z = tower.z + 2.1 * Math.cos(tower.yaw)
    this.foot.set(x, game.stage.groundAt(x, z), z)
    this.board = rescueBoard()
    this.board.position.copy(this.foot)
    this.board.position.y += 0.21
    this.board.rotation.y = tower.yaw + Math.PI / 2
    const { board } = this
    game.stage.join(board, () => this.board === board)
  }

  dispose() {
    if (!this.board) return
    this.board.removeFromParent()
    const materials = new Set<MeshStandardNodeMaterial>()
    this.board.traverse(part => {
      if (!(part instanceof Mesh)) return
      part.geometry.dispose()
      materials.add(part.material)
    })
    for (const material of materials) {
      material.map?.dispose()
      material.dispose()
    }
    this.board = undefined
  }

  launch(p: Person) {
    if (!this.board || this.rider || !p.member.guard) return
    this.rider = p
    this.prone = p.body.prone
    this.at.copy(p.body.position)
    this.returning = this.parked = false
  }

  recall() {
    this.returning = true
  }

  step() {
    const p = this.rider, board = this.board
    if (!p || !board) return
    const target = p.duty?.wildlife
    if (p.duty?.guest || !p.duty || p.away) {
      this.rider = undefined
      return
    }
    if (p.lifted || p.duty.stage === 'down') {
      this.at.copy(p.body.position)
      return
    }
    const { stage } = this.game
    const v = this.at
    const back = this.returning || !target
    const dest = back ? this.parked ? board.position : this.foot : target
    const dx = dest.x - v.x, dz = dest.z - v.z
    const distance = Math.hypot(dx, dz)
    if (back && distance < 0.55) {
      if (!this.parked) {
        this.rider = undefined
        board.position.copy(this.foot)
        board.position.y += 0.21
        board.rotation.z = 0
      }
      this.parked = false
      return
    }
    const ground = stage.groundAt(v.x, v.z), water = stage.waterAt(v.x, v.z)
    const wet = water - ground > 0.8
    const swimmer = this.game.swimmer.position
    if (!back && wet && (distance < 3 || distance < 14 && Math.hypot(swimmer.x - v.x, swimmer.z - v.z) < 3)) this.parked = true
    const speed = this.parked ? 1.8 : wet ? 4.3 : 3.1
    const step = Math.min(speed * TICK, Math.max(0, distance - (back ? 0 : 0.95)))
    const yaw = Math.atan2(-dx, -dz)
    v.x -= Math.sin(yaw) * step
    v.z -= Math.cos(yaw) * step
    const y = !wet ? ground : this.parked && !back ? dest.y : water + 0.12
    v.y += Math.min(2 * TICK, Math.max(-2 * TICK, y - v.y))
    Object.assign(p.body.position, v)
    if (wet && v.y < water - 0.4) p.body.mode = 'underwater'
    p.body.yaw = yaw
    this.prone += Math.min(3 * TICK, Math.max(-3 * TICK, Number(wet) - this.prone))
    p.body.prone = this.prone
    if (!this.parked) {
      board.position.set(v.x + 0.45 * Math.cos(yaw) * (1 - p.body.prone), wet ? water + 0.06 : ground + 0.85, v.z - 0.45 * Math.sin(yaw) * (1 - p.body.prone))
      board.rotation.set(0, yaw, (1 - p.body.prone) * 1.4, 'YXZ')
    } else {
      board.rotation.z = 0
      board.position.y = Math.max(stage.groundAt(board.position.x, board.position.z) + 0.19, stage.waterAt(board.position.x, board.position.z) + 0.06)
    }
  }
}

export function gatherLine(p: Person, at: Point, time: number, elapsed: number) {
  p.gesture = 'gather'
  p.gaze = at
  p.since = time - Math.min(elapsed, 0.75)
}
