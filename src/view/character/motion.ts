import { openPack, unzip } from '../../people/pack'
import { blend } from './posture'
import type { Posture } from './posture'

export interface ClipInfo {
  frames: number
  duration: number
  /** Ground covered by one stride, for walks and runs. */
  length: number
  data: [number, number]
}

/** Recorded movement, as turns of each bone at even steps. Every clip repeats. */
export class Clip {
  constructor(
    readonly info: ClipInfo,
    private readonly data: Int16Array,
    private readonly bones: readonly number[],
  ) {}

  /** Writes the pose at `phase`, where 1 is the whole clip, over the bones it knows. */
  apply(to: Posture, phase: number): void {
    const { info, data, bones } = this
    const width = 3 + bones.length * 4
    const f = (phase - Math.floor(phase)) * info.frames
    const i = Math.floor(f) % info.frames
    const t = f - Math.floor(f)
    const a = i * width
    const b = ((i + 1) % info.frames) * width
    for (let k = 0; k < 3; k++) to.shift[k] = (data[a + k]! + (data[b + k]! - data[a + k]!) * t) / 20000
    const { local } = to
    for (let n = 0; n < bones.length; n++) {
      const o = bones[n]! * 4
      const s = 3 + n * 4
      for (let k = 0; k < 4; k++) {
        local[o + k] = data[a + s + k]! / 32767
        next[k] = data[b + s + k]! / 32767
      }
      blend(local, o, next, 0, t)
    }
  }
}
const next = [0, 0, 0, 0]

export type Motions = Record<string, Clip>

export async function loadMotions(url: string): Promise<Motions> {
  const { head, bytes } = await openPack<{ bones: number[]; clips: Record<string, ClipInfo> }>(url)
  const clips = await Promise.all(
    Object.entries(head.clips).map(async ([name, info]) => {
      const data = new Int16Array(await unzip(bytes(info.data)))
      return [name, new Clip(info, data, head.bones)] as const
    }),
  )
  return Object.fromEntries(clips)
}
