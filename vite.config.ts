import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

// Base path supports local dev ('./'), GitHub Pages subpath ('/shared-home/'), and custom domains ('/')
const rawBase = process.env.VITE_BASE_PATH?.trim() || './';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
const pwaScope = base === './' ? './' : base;

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: 'auto',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon-32.png'],
      manifest: {
        name: '我们的小家 · Nuestro Hogar',
        short_name: '我们的小家',
        description:
          '跨时差中智双人共享手绘小家与电子宠物 · Nuestra casita compartida entre Shanghái y Santiago',
        theme_color: '#FAF3E3',
        background_color: '#FAF3E3',
        display: 'standalone',
        orientation: 'any',
        start_url: pwaScope,
        scope: pwaScope,
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        // Precache ONLY the app shell + essential first-paint 1F art (codex & dishes lazy-cache at runtime!)
        globPatterns: [
          '**/*.{js,css,html,svg,png}',
          'assets/bg/*.webp',
          'assets/sky/*.webp',
          'assets/ui/**/*.webp',
          'assets/pets/pet_g01_*.webp',
          'assets/objects/obj_basket_*.webp',
          'assets/objects/obj_hook_*.webp',
          'assets/objects/obj_herb_*.webp',
          'assets/objects/obj_meal_cloche.webp',
          'assets/objects/obj_pot_cooking.webp',
        ],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/rest\//, /\/auth\//, /\/realtime\//],
        runtimeCaching: [
          {
            // STRICT SECURITY: NEVER cache Supabase Auth, REST, RPC, Realtime, or any authorized private requests!
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            // Lazy runtime cache for dishes, ingredients, newly unlocked pets & cabinet trinkets
            urlPattern: ({ request, url }) =>
              request.destination === 'image' && url.pathname.endsWith('.webp'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'shared-home-webp-v1',
              expiration: {
                maxEntries: 130,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    watch: {
      ignored: ['**/work/**', '**/.venv/**', '**/.tools/**', '**/previews/**'],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          state: ['zustand', 'idb', 'suncalc'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
});
