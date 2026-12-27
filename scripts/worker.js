// No API calls, imported files, or external requests are stored here.
const version = 'moyu-reader-__MOYU_VERSION__'
const shell = __MOYU_ASSETS__
const pdfFiles = __PDF_FILES__
const pdfPack = __PDF_PACK__
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(version)
      .then((cache) => cache.addAll(shell))
      .then(() => self.skipWaiting()),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // One previous shell supports lazy modules in tabs that were open during an update.
      const earlier = (await caches.keys()).filter(
        (name) => name.startsWith('moyu-reader-') && name !== version,
      )
      for (const name of earlier.slice(0, -1)) await caches.delete(name)
      await self.clients.claim()
    })(),
  )
})
async function navigate(req) {
  try {
    const response = await fetch(req)
    if (response.ok || response.status < 500) return response
    return (await (await caches.open(version)).match('/')) || response
  } catch {
    return (await (await caches.open(version)).match('/')) || Response.error()
  }
}
self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range')) return
  const path = url.pathname
  if ((path === '/' || path === '/index.html') && req.mode === 'navigate') {
    event.respondWith(navigate(req))
  } else if (
    (shell.includes(path) ||
      /^\/(?:fonts|pdfjs|books)\//.test(path) ||
      ['/lake.png', '/covers.png'].includes(path)) &&
    !url.search
  ) {
    event.respondWith(
      (async () => {
        const store = await caches.open(version)
        const cached = await store.match(path)
        if (cached) return cached
        if (pdfFiles[path]) {
          const packed = await store.match(pdfPack)
          if (packed) {
            const [start, size, type] = pdfFiles[path]
            const body = (await packed.blob()).slice(start, start + size, type)
            if (body.size === size) return new Response(body, { headers: { 'Content-Type': type } })
          }
        }
        const response = await fetch(req)
        if (response.ok && response.status === 200) await store.put(path, response.clone()).catch(() => {})
        return response
      })(),
    )
  } else if (/^\/assets\/[\w.-]+-[\w-]{8,}\.(?:m?js|css)$/.test(path) && !url.search) {
    event.respondWith(
      (async () => {
        for (const name of await caches.keys()) {
          if (!name.startsWith('moyu-reader-') || name === version) continue
          const previous = await (await caches.open(name)).match(path)
          if (previous) return previous
        }
        return fetch(req)
      })(),
    )
  }
})
