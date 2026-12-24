import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { VitePWA } from 'vite-plugin-pwa'

// Served from https://nickwpalmer.github.io/Ariadne/
export default defineConfig({
  base: '/Ariadne/',
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'icon-maskable-512.png'],
      manifest: {
        name: 'Ariadne',
        short_name: 'Ariadne',
        description: 'Personal life & archive system',
        id: '/Ariadne/',
        theme_color: '#08101F',
        background_color: '#08101F',
        display: 'standalone',
        start_url: '/Ariadne/',
        scope: '/Ariadne/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['bedside.html', 'logos/*.png'],
        // Never cache API traffic or intercept standalone bedside.html.
        navigateFallbackDenylist: [/bedside\.html/],
        runtimeCaching: [],
        // A new version takes over at once; the page itself decides when to reload (src/lib/update.ts).
        skipWaiting: true,
        clientsClaim: true
      }
    })
  ]
})
