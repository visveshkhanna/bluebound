import { unpack } from '../site'
import { buildScene, type Built } from './build'
import { tileStore } from './keep'
import { Names, type NameFile } from './names'
import type { Scene } from './scenes'
import { NoShore } from './shore'
import { decodeTile } from './tiles'
import { World, type Point } from './world'

export type Answer =
  | { at: 'progress'; share: number; text: string }
  | { at: 'done'; built: Built; body: 'sea' | 'lake' }
  | { at: 'none'; nearest?: Point & { away: number; name: string; region: string } }
  | { at: 'failed'; offline: boolean; text: string }

const say = (answer: Answer, hand: Transferable[] = []) => (self as unknown as { postMessage(data: Answer, hand: Transferable[]): void }).postMessage(answer, hand)

async function load(name: string): Promise<Response> {
  const response = await fetch(`${import.meta.env.BASE_URL}world/${name}`)
  if (!response.ok) throw new Error(`Could not load ${name} (${response.status})`)
  return response
}
const bytes = async (name: string) => new Uint8Array(await unpack(await (await load(name)).arrayBuffer()))

let known: Promise<[World, Names]> | undefined
const lists = () => (known ??= Promise.all([bytes('shores.bin'), bytes('climate.bin'), load('names.json').then((r) => r.json() as Promise<NameFile>)])
  .then(([shores, climate, names]): [World, Names] => [new World(shores, climate), new Names(names)]))

self.onmessage = async ({ data }: MessageEvent<Scene>) => {
  try {
    const [[world, names], tiles] = await Promise.all([lists(), tileStore()])
    try {
      const built = await buildScene(data, world, names, async (zoom, x, y) => decodeTile(await tiles.get(zoom, x, y)), (share, text) => say({ at: 'progress', share, text }))
      await tiles.note(data.id).catch(() => {})
      say({ at: 'done', built, body: built.info.waters?.body === 'lake' ? 'lake' : 'sea' }, [built.heights.buffer, built.far.buffer, built.skyline.buffer] as Transferable[])
    } catch (error) {
      if (!(error instanceof NoShore)) throw error
      const near = error.nearest
      const town = near && names.near(near)
      say({ at: 'none', ...(near && { nearest: { ...near, name: town?.name ?? 'the coast', region: town?.country ?? '' } }) })
    }
  } catch (error) {
    known = undefined
    say({ at: 'failed', offline: !navigator.onLine, text: error instanceof Error ? error.message : String(error) })
  }
}
