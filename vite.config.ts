import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {homeSharePlugin} from './scripts/home-share.mjs';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      homeSharePlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'icon.svg',
          'icon-192.png',
          'icon-512.png',
          'icon-maskable-512.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'manifest.json'
        ],
        manifest: {
          id: '/',
          name: 'MAXINEGO — Plataforma para Comercios y Negocios Locales',
          short_name: 'MAXINEGO',
          description: 'Plataforma para Comercios y Negocios Locales',
          theme_color: '#0f172a',
          background_color: '#0f172a',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['business', 'shopping', 'productivity'],
          icons: [
            {
              src: '/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/icon.svg',
              sizes: '512x512',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
        },
        workbox: {
          importScripts: ["/panel-push-sw.js"],
          // Demos y páginas legales se sirven como documentos, no como tiendas de la SPA.
          navigateFallbackDenylist: [/^\/demos(?:[/?]|$)/, /^\/(?:terminos-y-condiciones|privacidad)\/?(?:\?|$)/],
          // Solo el arranque y los iconos. Las pantallas diferidas se guardan al visitarlas.
          globPatterns: ['*.{js,html,ico,png,svg,webmanifest,json}', 'assets/bundles/*.{js,css,woff,woff2}'],
          // MapLibre y su tipografía se cargan únicamente al visitar el mapa de SushiBill.
          globIgnores: ['**/maplibre-gl-worker-*.*', '**/SushiBillMapCanvas-*.css', '**/inter-latin-400-normal-*.woff2'],
          runtimeCaching: [{
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/bundles/lazy/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'maxinego-routes-v1',
              expiration: { maxEntries: 48, maxAgeSeconds: 2592000 },
              cacheableResponse: { statuses: [200] },
            },
          }],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    build: {
      assetsDir: 'assets/bundles',
      rollupOptions: {
        output: {
          // Agrupar los iconos compartidos evita decenas de solicitudes pequeñas.
          manualChunks(id) {
            if (/\/node_modules\/(lucide-react|react)\//.test(id)) return 'ui';
          },
          chunkFileNames: chunk => chunk.isDynamicEntry
            ? 'assets/bundles/lazy/[name]-[hash].js'
            : 'assets/bundles/[name]-[hash].js',
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      },
    },
  };
});
