import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// На GitHub Pages сайт живёт по адресу https://<логин>.github.io/nash-dom/
const PAGES_BASE = '/nash-dom/'

export default defineConfig(({ command }) => {
  const base = command === 'build' ? PAGES_BASE : '/'
  return {
    base,
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['apple-touch-icon.png', 'favicon.png'],
        manifest: {
          name: 'Наш дом',
          short_name: 'Наш дом',
          description: 'Списки покупок и ежемесячные траты',
          lang: 'ru',
          start_url: base,
          scope: base,
          display: 'standalone',
          background_color: '#f2f2f7',
          theme_color: '#f2f2f7',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          ]
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,png,svg}'],
          navigateFallback: `${base}index.html`,
          importScripts: ['push-sw.js']
        }
      })
    ]
  }
})
