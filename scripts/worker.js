const prefix = 'bluebound-offline-'
const name = prefix + version
const groups = new Map()
for (const path of Object.keys(files)) {
  const group = path.match(/^\/sites\/([^/]+)\//)?.[1] ?? ''
  if (!groups.has(group)) groups.set(group, [])
  groups.get(group).push(path)
}

async function verified(path) {
  const response = await fetch(path, { cache: 'no-store' })
  if (!response.ok) throw Error(path)
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer())
  const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  if (hash !== files[path].hash) throw Error('Build changed')
  return response
}

async function fill(cache, paths) {
  for (const path of paths) {
    if (!await cache.match(path)) await cache.put(path, await verified(path))
  }
}

async function install() {
  const cache = await caches.open(name)
  const old = (await caches.keys()).filter(k => k.startsWith(prefix) && k !== name)
  await fill(cache, groups.get(''))
  for (const key of old) {
    const previous = await caches.open(key)
    for (const [id, paths] of groups) {
      if (id && await previous.match('/sites/' + id + '/site.json')) await fill(cache, paths)
    }
  }
}

// Let the last tab using the old build close before switching all files together.
self.addEventListener('install', event => event.waitUntil(install().catch(async error => {
  await caches.delete(name)
  throw error
})))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== name) await caches.delete(key)
})()))

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  const path = url.pathname
  if (event.request.method !== 'GET' || url.origin !== location.origin || !Object.hasOwn(files, path)) return
  event.respondWith((async () => {
    const cache = await caches.open(name)
    const hit = await cache.match(path)
    if (hit) return hit
    try {
      return await verified(path)
    } catch {
      if (path === '/') return Response.redirect(new URL('/reset', location.origin))
      return Response.error()
    }
  })())
})

let pending = Promise.resolve()
self.addEventListener('message', event => {
  const { action, id } = event.data
  const port = event.ports[0]
  if (!port || !id || !groups.has(id)) return
  pending = pending.then(async () => {
    const cache = await caches.open(name)
    const paths = groups.get(id)
    if (action === 'download') await fill(cache, paths)
    if (action === 'remove') await Promise.all(paths.map(path => cache.delete(path)))
    const saved = (await Promise.all(paths.map(path => cache.match(path)))).every(Boolean)
    port.postMessage({ saved, size: paths.reduce((n, path) => n + files[path].size, 0) })
  }).catch(() => port.postMessage(null))
  event.waitUntil(pending)
})
