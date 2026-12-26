import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';
import fs from 'node:fs';

export default defineConfig(({ mode }) => {
  const isOffline = mode === 'offline';
  // Local V2.1 preview is intentionally exercised under /shared-home/ like the real sub-path.
  const rawBase = isOffline
    ? process.env.VITE_BASE_PATH?.trim() || '/shared-home/'
    : process.env.VITE_BASE_PATH?.trim() || './';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const pwaScope = base === './' ? './' : base;
  const webpCacheName = isOffline ? 'casa-manana-v221-offline-webp-v1' : 'shared-home-webp-v2';

  const outDir = isOffline ? 'dist-offline' : 'dist';

  return {
    base,
    // Offline mode uses an isolated empty envDir + restricted prefix so inherited VITE_SUPABASE_*
    // variables can never be injected into dev, tests or local builds.
    envDir: isOffline ? path.resolve(__dirname, 'config/offline-env') : undefined,
    envPrefix: isOffline ? 'OFFLINE_APP_' : 'VITE_',
    define: {
      __OFFLINE_APP__: JSON.stringify(isOffline),
    },
    plugins: [
      react(),
      // Remove retired V2.1 accessory/scarf/no-collar sprites from offline build output only
      // (never mutates read-only source assets in public/assets/).
      ...(isOffline
        ? [
            {
              name: 'exclude-retired-v21-accessories',
              closeBundle() {
                const absOut = path.resolve(__dirname, outDir);
                const accDir = path.join(absOut, 'assets', 'accessories');
                if (fs.existsSync(accDir)) {
                  fs.rmSync(accDir, { recursive: true, force: true });
                }
                const layersDir = path.join(absOut, 'assets', 'layers');
                if (fs.existsSync(layersDir)) {
                  for (const entry of fs.readdirSync(layersDir)) {
                    if (entry.startsWith('acc_') || entry.includes('_nocollar')) {
                      fs.rmSync(path.join(layersDir, entry), { force: true });
                    }
                  }
                }
              },
            },
          ]
        : []),
      VitePWA({
        registerType: 'prompt',
        injectRegister: 'auto',
        includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon-32.png'],
        manifest: {
          name: '晨暮小家 · Casa Mañana',
          short_name: '晨暮小家',
          description:
            '跨时差中智双人共享手绘小家与电子宠物 · Nuestra casita compartida entre Shanghái y Santiago',
          theme_color: '#FAF3E3',
          background_color: '#FAF3E3',
          lang: 'zh-CN',
          display: 'standalone',
          orientation: 'any',
          start_url: pwaScope,
          scope: pwaScope,
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          importScripts: isOffline ? ['sw-offline-cleanup.js'] : [],
          globPatterns: [
            '**/*.{js,css,html,svg,png}',
            'assets/bg/*.webp',
            'assets/sky/*.webp',
            'assets/ui/**/*.webp',
            'assets/pets/pet_g01_*.webp',
            'assets/objects/obj_basket_*.webp',
            'assets/objects/obj_hook_*.webp',
            'assets/objects/obj_herb_*.webp',
            // V2.1 first-paint derivatives (layered cloche, clean pot steam/sparkles, entry gift)
            'assets/layers/obj_meal_cloche_*.webp',
            'assets/layers/obj_pot_steam.webp',
            'assets/layers/obj_pot_sparkles.webp',
            'assets/v21/obj_parcel_gift.webp',
            // V2.2 offline home goods, festive essentials & catch game assets
            ...(isOffline
              ? [
                  'assets/v22/goods/*.webp',
                  'assets/v22/decor/*.webp',
                  'assets/v22/fest/winter_garland.webp',
                  'assets/v22/fest/winter_wreath.webp',
                  'assets/v22/fest/winter_tree_1.webp',
                  'assets/v22/fest/sock_*.webp',
                  'assets/v22/wrap/*.webp',
                  'assets/v22/catch/*.webp',
                ]
              : []),
          ],
          globIgnores: isOffline
            ? [
                'assets/accessories/**',
                'assets/layers/acc_*',
                'assets/layers/*_nocollar*',
              ]
            : [],
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/\/rest\//, /\/auth\//, /\/realtime\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              // Branch outside the function because Workbox serializes urlPattern.toString() into sw.js.
              urlPattern: isOffline
                ? ({ request, url }) =>
                    request.destination === 'image' &&
                    url.pathname.endsWith('.webp') &&
                    !url.pathname.includes('/assets/accessories/') &&
                    !url.pathname.includes('/assets/layers/acc_') &&
                    !url.pathname.includes('nocollar')
                : ({ request, url }) =>
                    request.destination === 'image' && url.pathname.endsWith('.webp'),
              handler: 'CacheFirst',
              options: {
                cacheName: webpCacheName,
                expiration: {
                  maxEntries: 220,
                  maxAgeSeconds: 30 * 24 * 60 * 60,
                },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        devOptions: { enabled: false },
      }),
    ],
    resolve: {
      alias: { '@': path.resolve(__dirname, 'src') },
    },
    server: {
      host: '127.0.0.1',
      port: isOffline ? 5180 : 5173,
      strictPort: true,
      watch: {
        ignored: ['**/work/**', '**/.venv/**', '**/.tools/**', '**/previews/**', '**/dist-offline/**'],
      },
    },
    preview: {
      host: '127.0.0.1',
      port: isOffline ? 4180 : 4174,
      strictPort: true,
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      outDir,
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
  };
});
