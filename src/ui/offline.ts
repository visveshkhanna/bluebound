import { PLACES } from '../site/places'

export const supported = import.meta.env.PROD && 'serviceWorker' in navigator

async function register() {
  const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
  if (!reg.active && reg.installing) {
    const worker = reg.installing
    await new Promise<void>(resolve => {
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated' || worker.state === 'redundant') resolve()
      })
    })
  }
  return reg
}

const registration = supported ? register().catch(() => undefined) : undefined

export async function updateReady() {
  return !!(await registration)?.waiting
}

export async function offline(id: string, action: 'status' | 'download' | 'remove' = 'status') {
  const worker = navigator.serviceWorker.controller ?? (await registration)?.active
  if (!worker) return
  return new Promise<{ saved: boolean; size: number } | undefined>(resolve => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => {
      channel.port1.close()
      resolve(undefined)
    }, 90000)
    channel.port1.onmessage = e => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(e.data ?? undefined)
    }
    worker.postMessage({ id, action }, [channel.port2])
  })
}

export async function fallback(id: string) {
  if (!supported || navigator.onLine || !navigator.serviceWorker.controller) return
  const places = await Promise.all(PLACES.map(p => offline(p.id)))
  if (places[PLACES.findIndex(p => p.id === id)]?.saved) return
  return PLACES.find((_, i) => places[i]?.saved)
}
