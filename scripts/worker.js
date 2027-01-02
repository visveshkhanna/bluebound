const prefix = 'bluebound-offline-'
const name = prefix + 'content'
const groups = new Map()
const key = path => path + '?digest=' + files[path].hash
for (const path of Object.keys(files)) {
  const group = path.match(/^\/sites\/([^/]+)\//)?.[1] ?? ''
  if (!groups.has(group)) groups.set(group, [])
  groups.get(group).push(path)
}

async function matches(path, response) {
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer())
  const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  return hash === files[path].hash
}

const fetching = new Map()
async function read(path) {
  // The page may already have fetched it. Only the build's exact bytes can go offline.
  const response = await fetch(path, { cache: 'force-cache' })
  if (response.ok && await matches(path, response)) return response
  const fresh = await fetch(path, { cache: 'reload' })
  if (!fresh.ok || !await matches(path, fresh)) throw Error('Missing or changed file: ' + path)
  return fresh
}

async function verified(path) {
  if (!fetching.has(path)) fetching.set(path, read(path).finally(() => fetching.delete(path)))
  return (await fetching.get(path)).clone()
}

// A build only reads its own digests. Failed installs leave the active build intact.
async function fill(cache, paths) {
  const added = []
  try {
    for (const path of paths) {
      if (await cache.match(key(path))) continue
      await cache.put(key(path), await verified(path))
      added.push(key(path))
    }
  } catch (error) {
    await Promise.all(added.map(k => cache.delete(k)))
    throw error
  }
}

async function install() {
  const cache = await caches.open(name)
  // Import verified entries from older, per-build caches without fetching them.
  for (const old of await caches.keys()) {
    if (!old.startsWith(prefix) || old === name) continue
    const previous = await caches.open(old)
    for (const request of await previous.keys()) {
      const path = new URL(request.url).pathname
      if (!Object.hasOwn(files, path) || await cache.match(key(path))) continue
      const hit = await previous.match(request)
      if (hit && await matches(path, hit)) await cache.put(key(path), hit)
    }
  }
  await fill(cache, groups.get(''))
}

self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  const cache = await caches.open(name)
  for (const request of await cache.keys()) {
    const url = new URL(request.url)
    if (files[url.pathname]?.hash !== url.searchParams.get('digest')) await cache.delete(request)
  }
  for (const old of await caches.keys()) if (old.startsWith(prefix) && old !== name) await caches.delete(old)
})()))

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  const path = url.pathname
  if (event.request.method !== 'GET' || url.origin !== location.origin || !Object.hasOwn(files, path)) return
  event.respondWith((async () => {
    try {
      const cache = await caches.open(name)
      const hit = await cache.match(key(path))
      return hit ?? await verified(path)
    } catch {
      if (path === '/') return Response.redirect(new URL('/reset', location.origin))
      return Response.error()
    }
  })())
})

let pending = Promise.resolve()
self.addEventListener('message', event => {
  const { action, id } = event.data
  const few = event.data.paths?.filter(path => Object.hasOwn(files, path))
  const port = event.ports[0]
  if (!port) return
  if (action === 'switch') {
    event.waitUntil((async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (tabs.some(tab => tab.id !== event.source.id)) return port.postMessage(false)
      await self.skipWaiting()
      port.postMessage(true)
    })())
    return
  }
  if (!few && (!id || !groups.has(id))) return port.postMessage(null)
  pending = pending.then(async () => {
    const cache = await caches.open(name)
    const paths = few ?? groups.get(id)
    if (action === 'download') await fill(cache, paths)
    if (action === 'remove') await Promise.all(paths.map(path => cache.delete(key(path))))
    const saved = (await Promise.all(paths.map(path => cache.match(key(path))))).every(Boolean)
    port.postMessage({ saved, size: paths.reduce((n, path) => n + files[path].size, 0) })
  }).catch(() => port.postMessage(null))
  event.waitUntil(pending)
})
