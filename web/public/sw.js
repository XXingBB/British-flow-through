// Vite replaces this marker with a content-derived build ID. Each installation
// writes a separate cache, so a failed new install cannot corrupt the active one.
const CACHE = 'bft-__BFT_BUILD_ID__'
const ASSETS = ['/', '/index.html', '/manifest.webmanifest', '/logo.svg']

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(ASSETS)
    // Cache this build's hashed entry assets before advertising offline support.
    const html = await (await cache.match('/index.html')).text()
    const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/g)]
      .map(match => new URL(match[1], self.location.origin))
      .filter(url => url.origin === self.location.origin)
    await cache.addAll(assets.map(url => url.href))
    if (!self.registration.active) await self.skipWaiting()
  })())
})

self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(k => k.startsWith('bft-') && k !== CACHE).map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return

  const isNav = req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html'
  if (isNav) {
    // 导航/HTML：网络优先，保证每次拿到最新入口
    e.respondWith((async () => {
      const cache = await caches.open(CACHE)
      try {
        const res = await fetch(req)
        if (res.ok) await cache.put(req, res.clone())
        return res
      } catch {
        return await cache.match(req) || await cache.match('/index.html') || Response.error()
      }
    })())
    return
  }
  // 静态资源（含哈希文件名）：缓存优先 + 后台更新
  const fetched = (async () => {
    const cache = await caches.open(CACHE)
    const res = await fetch(req)
    if (res.ok) await cache.put(req, res.clone())
    return res
  })()
  e.waitUntil(fetched.then(() => undefined).catch(() => {}))
  e.respondWith((async () => {
    const cached = await caches.match(req)
    return cached || await fetched.catch(() => Response.error())
  })())
})
