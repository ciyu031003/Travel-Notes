// 甜途 Service Worker（Stage 3.0b PWA 壳缓存）
// 策略：
//  - 页面导航：网络优先，失败回退缓存（断网可开已缓存的首页）
//  - 静态资源（_next/ 与图片/字体）：缓存优先 + 后台更新
//  - API GET（排除 /api/admin/）：网络优先，失败回退缓存（stale-while-revalidate）
const SHELL_CACHE = 'tiantu-shell-v3'
const ASSET_CACHE = 'tiantu-assets-v3'
const API_CACHE = 'tiantu-api-v3'

// 首屏预缓存（安装时写入，断网冷启动可直接命中）
const PRECACHE_URLS = ['/', '/login', '/manifest.json']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            fetch(url)
              .then((res) => {
                if (res.ok) cache.put(url, res)
              })
              .catch(() => {})
          )
        )
      )
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => ![SHELL_CACHE, ASSET_CACHE, API_CACHE].includes(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  let url
  try {
    url = new URL(req.url)
  } catch {
    return
  }
  if (url.origin !== self.location.origin) return

  // 页面导航：网络优先，回退缓存
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(SHELL_CACHE).then((c) => c.put(req, copy))
          return res
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('/')))
    )
    return
  }

  // 静态资源：缓存优先 + 后台更新
  if (url.pathname.startsWith('/_next/') || /\.(js|css|png|jpg|jpeg|webp|gif|svg|woff2?|ttf|ico)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const network = fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone()
              caches.open(ASSET_CACHE).then((c) => c.put(req, copy))
            }
            return res
          })
          .catch(() => cached)
        return cached || network
      })
    )
    return
  }

  // API GET（排除后台）：网络优先，失败回退缓存
  if (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/admin/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(API_CACHE).then((c) => c.put(req, copy))
          }
          return res
        })
        .catch(() => caches.match(req))
    )
  }
})

// ===== 行程提醒 Web Push（V3 P2）=====
// 服务端 sendPushToUser 发 JSON：{ title, body, link, tag }
self.addEventListener('push', (event) => {
  let data = { title: '甜途', body: '你有新的行程提醒', link: '/me/notifications', tag: 'trip' }
  try {
    if (event.data) data = { ...data, ...event.data.json() }
  } catch {
    // 非 JSON 推送：用默认文案，不抛错
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/brand/logo-160.png',
      badge: '/brand/logo-96.png',
      tag: data.tag || 'trip',
      data: { link: data.link || '/me/notifications' },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const link = (event.notification.data && event.notification.data.link) || '/me/notifications'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(link)
          return client.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(link)
    })
  )
})
