import type { Activity, Swimmer } from '../sim/types'
import type { Profile } from './profile'

export interface Run {
  activity: Activity
  seconds: number
  step: number
  path: number[]
}

const stride = 5
/** Heights are kept from still water, so that a run fits any tide. */
export function sample(run: Run, s: Swimmer, seconds: number, sea = 0) {
  if (seconds < run.path.length / stride * run.step - 0.001) return
  if (run.path.length >= 30000) {
    run.path = run.path.filter((_, i) => i % (2 * stride) < stride)
    run.step *= 2
  }
  const { x, y, z } = s.position
  for (const n of [x, y - sea, z, s.yaw, s.prone]) run.path.push(Math.round(n * 100))
}

export function replay(run: Run, seconds: number, pool = false) {
  if (seconds < 0 || seconds > run.seconds) return
  const t = Math.min(run.path.length / stride - 1, seconds / run.step)
  const i = Math.floor(t), f = t - i
  const read = (k: number) => {
    const a = run.path[i * stride + k]! / 100
    if (!f) return a
    const d = run.path[(i + 1) * stride + k]! / 100 - a
    return a + f * (k === 3 ? Math.atan2(Math.sin(d), Math.cos(d)) : d)
  }
  // Earlier pool races started at the shallow wall.
  const reverse = pool && run.path[2]! > 0
  return { x: read(0), y: read(1), z: reverse ? -read(2) : read(2), yaw: reverse ? Math.PI - read(3) : read(3), prone: read(4) }
}

export function keepRun(p: Profile, id: string, run: Run) {
  if (!run.path.length || (p.ghosts?.[id]?.seconds ?? Infinity) <= run.seconds) return
  ;(p.ghosts ??= {})[id] = run
}
