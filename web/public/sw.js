const CACHE = 'bft-v2'
const ASSETS = ['/', '/index.html', '/manifest.webmanifest', '/logo.svg']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).catch(() => {}))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))))
  self.clients.claim()
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.pathname.startsWith('/api')) return

  const isNav = req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html'
  if (isNav) {
    // 导航/HTML：网络优先，保证每次拿到最新入口
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy))
        return res
      }).catch(() => caches.match(req))
    )
    return
  }
  // 静态资源（含哈希文件名）：缓存优先 + 后台更新
  e.respondWith(
    caches.match(req).then((cached) => {
      const fetched = fetch(req).then((res) => {
        if (res.ok && url.origin === location.origin) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      }).catch(() => cached)
      return cached || fetched
    })
  )
})
