import { tileUrl } from './tiles'

/**
 * Tiles stay in the browser's own store, so that a place that was built once is there again at once, and without a
 * connection. Each scene has a list of its tiles beside them.
 */
const NAME = 'bluebound-tiles'
/** How many scenes that were only looked at are remembered. */
const PASSING = 8

interface List {
  tiles: string[]
  size: number
  at: number
  /** Saved for offline, and not thrown out by later ones. */
  kept?: boolean
}

const PREFIX = '/bluebound-scenes/'
const key = (id: string) => `${location.origin}${PREFIX}${id}`
const store = () => caches.open(NAME)
const read = async (cache: Cache, id: string) => (await cache.match(key(id)))?.json() as Promise<List | undefined>
const write = (cache: Cache, id: string, list: List) => cache.put(key(id), new Response(JSON.stringify(list)))

/** Hands out tiles from the store or the network, and notes down which were used. */
export async function tileStore() {
  // Some private windows have no store at all.
  const cache = await store().catch(() => undefined)
  const used = new Map<string, number>()
  const coming = new Map<string, Promise<ArrayBuffer>>()
  const fetchTile = async (url: string) => {
    const hit = await cache?.match(url)
    if (hit) return hit.arrayBuffer()
    let last: unknown
    for (let go = 0; go < 3; go++) {
      try {
        const stop = AbortSignal.timeout(15000)
        const response = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop })
        if (!response.ok) throw new Error(`The map server answered ${response.status}`)
        const copy = response.clone()
        const bytes = await response.arrayBuffer()
        await cache?.put(url, copy).catch(() => {})
        return bytes
      } catch (error) {
        last = error
        if (!navigator.onLine) break
      }
    }
    throw new Error('Map tiles could not be fetched', { cause: last })
  }
  return {
    get(zoom: number, x: number, y: number): Promise<ArrayBuffer> {
      const url = tileUrl(zoom, x, y)
      let bytes = coming.get(url)
      if (!bytes) coming.set(url, (bytes = fetchTile(url)))
      return bytes.then((b) => (used.set(url, b.byteLength), b))
    },
    async note(id: string) {
      if (!cache) return
      const before = await read(cache, id)
      await write(cache, id, { tiles: [...used.keys()], size: [...used.values()].reduce((a, b) => a + b, 0), at: Date.now(), ...(before?.kept && { kept: true }) })
      await prune(cache)
    },
  }
}

async function prune(cache: Cache): Promise<void> {
  const keys = await cache.keys()
  const lists: { id: string; list: List }[] = []
  for (const { url } of keys) {
    const at = url.indexOf(PREFIX)
    const id = at > 0 ? decodeURIComponent(url.slice(at + PREFIX.length)) : ''
    const list = id && await read(cache, id)
    if (list) lists.push({ id, list })
  }
  const passing = lists.filter((l) => !l.list.kept).sort((a, b) => b.list.at - a.list.at)
  for (const { id } of passing.slice(PASSING)) await cache.delete(key(id))
  const gone = new Set(passing.slice(PASSING).map((l) => l.id))
  const wanted = new Set(lists.filter((l) => !gone.has(l.id)).flatMap((l) => l.list.tiles))
  for (const { url } of keys) if (!url.includes(PREFIX) && !wanted.has(url)) await cache.delete(url)
}

/** Whether a scene is saved for offline, and what that takes. Nothing is known of one that was never built. */
export async function kept(id: string, action: 'status' | 'download' | 'remove' = 'status'): Promise<{ saved: boolean; size: number } | undefined> {
  try {
    const cache = await store()
    const list = await read(cache, id)
    if (!list) return action === 'remove' ? { saved: false, size: 0 } : undefined
    if (action !== 'status') {
      list.kept = action === 'download'
      await write(cache, id, list)
      if (action === 'remove') {
        await cache.delete(key(id))
        await prune(cache)
      }
    }
    const all = list.kept && (await Promise.all(list.tiles.map((url) => cache.match(url)))).every(Boolean)
    return { saved: !!all, size: list.size }
  } catch {
    return
  }
}
