/* global self */
import { matchPrecache, precacheAndRoute } from 'workbox-precaching'
import { buildNotification, notificationTargetUrl } from './lib/swPush'

// Pages come from the network so a new release shows straight away, and from the cache when offline.
// This must be registered before the precache route, which would otherwise answer first.
self.addEventListener('fetch', (event) => {
  const { pathname } = new URL(event.request.url)
  if (event.request.mode !== 'navigate' || pathname.startsWith('/api')) return
  event.stopImmediatePropagation()
  event.respondWith(fetch(event.request).catch(() => matchPrecache('/index.html')))
})

// Injected at build by vite-plugin-pwa (injectManifest).
precacheAndRoute(self.__WB_MANIFEST || [])

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let payload = {}
  try { payload = event.data ? event.data.json() : {} } catch { payload = {} }
  const { title, options } = buildNotification(payload)
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = notificationTargetUrl(event.notification.data)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) { client.navigate(url); return client.focus() }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    })
  )
})
