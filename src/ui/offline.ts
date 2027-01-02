import { kept } from '../site/coast/keep'
import { everywhere, isScene } from '../site/coast/scenes'
import { el } from './dom'

export const supported = import.meta.env.PROD && 'serviceWorker' in navigator && !!document.querySelector('meta[name="bluebound-offline"]')
const registration = supported ? navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => undefined) : undefined

function request<T>(worker: ServiceWorker, data: object, timeout = 90000) {
  return new Promise<T | undefined>(resolve => {
    const channel = new MessageChannel()
    const finish = (value?: T) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(value)
    }
    const timer = setTimeout(() => finish(), timeout)
    channel.port1.onmessage = e => finish(e.data ?? undefined)
    try {
      worker.postMessage(data, [channel.port2])
    } catch {
      finish()
    }
  })
}

function settled(worker: ServiceWorker, timeout: number, activating = false) {
  return new Promise<void>(resolve => {
    const check = () => {
      if (worker.state === 'activated' || worker.state === 'redundant' || (!activating && worker.state === 'installed')) finish()
    }
    const finish = () => {
      clearTimeout(timer)
      worker.removeEventListener('statechange', check)
      resolve()
    }
    const timer = setTimeout(finish, timeout)
    worker.addEventListener('statechange', check)
    check()
  })
}

const guard = 'bluebound.switched'

// Only startup and an explicit main-menu action may request a switch.
async function switchBuild(reg: ServiceWorkerRegistration) {
  const waiting = reg.waiting
  if (!waiting) return false
  if (!await request<boolean>(waiting, { action: 'switch' }, 3000)) return false
  await settled(waiting, 5000, true)
  if (waiting.state !== 'activated' && reg.active !== waiting) return false
  try { sessionStorage.setItem(guard, '1') } catch {}
  location.reload()
  return true
}

export async function upgrade() {
  if (!supported || !navigator.serviceWorker.controller) return false
  try {
    if (sessionStorage.getItem(guard)) {
      sessionStorage.removeItem(guard)
      return false
    }
  } catch { return false }
  const reg = await registration
  if (!reg) return false
  if (!reg.waiting && !reg.installing && navigator.onLine) {
    await Promise.race([reg.update().catch(() => {}), new Promise(resolve => setTimeout(resolve, 2000))])
  }
  if (reg.installing) await settled(reg.installing, 3500)
  return switchBuild(reg)
}

export async function updateNotice(heading: HTMLElement) {
  const reg = await registration
  if (!reg) return
  const text = el('p', { className: 'small', role: 'status' })
  const button = el('button', { type: 'button' }, 'Apply update')
  button.dataset.item = ''
  const show = () => {
    if (!reg.waiting || !reg.active) return
    text.textContent = 'Update ready. Close other Bluebound tabs first.'
    heading.append(text, button)
  }
  button.onclick = async () => {
    button.disabled = true
    if (await switchBuild(reg)) return
    button.disabled = false
    text.textContent = 'Close other Bluebound tabs, then try again.'
    button.focus()
  }
  const watch = () => reg.installing?.addEventListener('statechange', show)
  reg.addEventListener('updatefound', watch)
  watch()
  show()
}

export async function offline(id: string, action: 'status' | 'download' | 'remove' = 'status') {
  if (isScene(id)) {
    const tiles = await kept(id, action)
    // The rest of what it may need comes with the game, but for one animal that belongs to another place.
    if (action === 'download' && tiles?.saved) await ask({ action, paths: ['/sites/trunk-bay/hawksbill.glb'] })
    return tiles ?? { saved: false, size: 0 }
  }
  return ask({ id, action })
}

async function ask(message: object) {
  const reg = await registration
  if (!reg) return
  if (!reg.active && reg.installing) await settled(reg.installing, 90000)
  const worker = navigator.serviceWorker.controller ?? reg.active ?? reg.waiting
  if (worker) return request<{ saved: boolean; size: number }>(worker, message)
}

export async function fallback(id: string) {
  if (!supported || navigator.onLine || !navigator.serviceWorker.controller) return
  const all = everywhere()
  const places = await Promise.all(all.map(p => offline(p.id)))
  if (places[all.findIndex(p => p.id === id)]?.saved) return
  return all.find((_, i) => places[i]?.saved)
}
