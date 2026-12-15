const CACHE = 'escuta-autoral-v4'
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/','/manifest.webmanifest','/api/icon?name=icon-192.png','/api/icon?name=icon-512.png'])))
  self.skipWaiting()
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))))
  self.clients.claim()
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/')))
    return
  }
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((res) => {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put(request, copy))
      return res
    })),
  )
})

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { body: event.data ? event.data.text() : '' } }
  const title = data.title || 'Escuta Autoral'
  event.waitUntil((async () => {
    await self.registration.showNotification(title, {
      body: data.body || 'Você tem uma novidade na Escuta Autoral.',
      icon: '/api/icon?name=icon-192.png',
      badge: '/api/icon?name=icon-192.png',
      data: { url: data.url || '/' },
    })
    if (self.navigator && self.navigator.setAppBadge) {
      try { await self.navigator.setAppBadge(data.badge || 1) } catch { /* sem badge */ }
    }
  })())
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const client of list) {
      if ('focus' in client) { client.navigate(url); return client.focus() }
    }
    return clients.openWindow(url)
  }))
})
