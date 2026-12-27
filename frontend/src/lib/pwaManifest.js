/**
 * pwaManifest.js — Web App Manifest configuration.
 *
 * Extracted so it can be imported by vite.config.js (build-time)
 * and tested independently in vitest without importing the full Vite config.
 */

export const pwaManifest = {
  name: 'CollaborList',
  short_name: 'CollaborList',
  description: 'Shared lists that grow into projects, goals and dashboards when you need them.',
  theme_color: '#0e6b54',
  background_color: '#f3f6f3',
  display: 'standalone',
  start_url: '/',
  scope: '/',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}
