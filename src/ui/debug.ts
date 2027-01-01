import type { Swimmer } from '../sim/types'
import { el } from './dom'

export interface FrameStats {
  fps: number
  /** Milliseconds between frames, and spent in our own code. */
  frame: number
  work: number
  drawCalls: number
  triangles: number
  backend: string
}

export class DebugOverlay {
  readonly root = el('pre', { className: 'debug', hidden: true })
  readonly stats: FrameStats = { fps: 0, frame: 0, work: 0, drawCalls: 0, triangles: 0, backend: '' }
  private frames = 0
  private elapsed = 0
  private worked = 0

  toggle(): void {
    this.root.hidden = !this.root.hidden
  }

  record(seconds: number, work: number, info: { drawCalls: number; triangles: number }): boolean {
    this.frames++
    this.elapsed += seconds
    this.worked += work
    if (this.elapsed < 0.5) return false
    Object.assign(this.stats, {
      fps: this.frames / this.elapsed,
      frame: (this.elapsed * 1000) / this.frames,
      work: this.worked / this.frames,
      drawCalls: info.drawCalls,
      triangles: info.triangles,
    })
    this.frames = this.elapsed = this.worked = 0
    return !this.root.hidden
  }

  print(s: Readonly<Swimmer>, depth: number): void {
    const { stats } = this
    const { x, y, z } = s.position
    const speed = Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z)
    this.root.textContent = [
      `${stats.fps.toFixed(0)} fps  ${stats.frame.toFixed(1)} ms  (script ${stats.work.toFixed(1)} ms)`,
      `${stats.drawCalls} draws  ${(stats.triangles / 1000).toFixed(0)}k triangles  ${stats.backend}`,
      `x ${x.toFixed(1)}  y ${y.toFixed(2)}  z ${z.toFixed(1)}  water ${depth.toFixed(2)} m`,
      `${s.mode}  ${s.activity}  ${s.stroke}  ${speed.toFixed(2)} m/s`,
      `phase ${s.phase.toFixed(2)}  effort ${s.effort.toFixed(2)}  prone ${s.prone.toFixed(2)}  immersion ${s.immersion.toFixed(2)}`,
    ].join('\n')
  }
}
