// Service Worker for «Winlog» PWA (v6 — Strict Network-Only for App/JS/HTML, Icons-Only Cache)
const CACHE_NAME = 'winlog-pwa-v6'
const PRECACHE_ASSETS = [
  '/manifest.json?v=winlog2',
  '/favicon.svg?v=winlog2',
  '/apple-icon.png?v=winlog2',
  '/icons/icon-192.png?v=winlog2',
  '/icons/icon-512.png?v=winlog2',
  '/icons/icon-maskable.png?v=winlog2',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key)
            }
            return Promise.resolve(false)
          })
        )
      )
      .then(() => self.clients.claim())
  )
})

function isStaticIconOrManifest(pathname) {
  return (
    pathname === '/manifest.json' ||
    pathname === '/favicon.svg' ||
    pathname === '/apple-icon.png' ||
    pathname.startsWith('/icons/')
  )
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.protocol === 'ws:' || url.protocol === 'wss:') return

  const pathname = url.pathname
  const hostname = url.hostname

  // 1. Строгий Network-Only для API, Supabase, внешних бэкендов и всех JS/CSS/Static-чанков Next.js
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/rest/v1/') ||
    pathname.startsWith('/auth/v1/') ||
    pathname.startsWith('/storage/v1/') ||
    pathname.startsWith('/realtime/v1/') ||
    pathname.endsWith('.js') ||
    pathname.endsWith('.mjs') ||
    pathname.endsWith('.css') ||
    hostname.includes('supabase.co') ||
    hostname.includes('metered.ca') ||
    hostname.includes('googleapis.com')
  ) {
    return
  }

  // 2. HTML / Навигация: строго Network-Only без кэширования старых страниц в CacheStorage
  const acceptHeader = request.headers.get('accept') || ''
  if (request.mode === 'navigate' || acceptHeader.includes('text/html')) {
    event.respondWith(fetch(request, { cache: 'no-store' }))
    return
  }

  // 3. Только статические PWA-иконки и manifest.json (для корректной установки PWA)
  if (url.origin === self.location.origin && isStaticIconOrManifest(pathname)) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        const networkPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const copy = networkResponse.clone()
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {})
            }
            return networkResponse
          })
          .catch(() => cachedResponse)

        return cachedResponse || networkPromise
      })
    )
  }
})
