/**
 * V2.2.1 cache eviction + legacy cache cleanup.
 *
 * Why this exists:
 * V1 and V2.2.1 both register the PWA with registerType "prompt", so a newly
 * installed worker stays waiting while the old worker keeps serving the cached
 * app shell. Reloading or adding a query string does not bypass that worker
 * under the /shared-home/ scope.
 *
 * One-shot eviction (runs only while CACHE_EVICTION_FLAG is absent):
 * 1. skipWaiting() so this worker activates without the in-app refresh banner.
 * 2. Delete every Cache Storage entry except the current Workbox precache that
 *    this install just populated with the V2.2.1 shell.
 * 3. clients.claim() and reload open window clients so they leave the old
 *    cached document and load the current app.
 *
 * This script does NOT unregister the service worker. A permanent kill-switch
 * sw.js would be re-registered on every load, reload-loop, and leave offline /
 * PWA caching disabled. After the flag cache is written, later updates return
 * to the existing prompt flow.
 *
 * IndexedDB, localStorage, sessionStorage, and the Supabase auth session are
 * never touched here. Production room data stays on the server.
 */
(function casaMananaServiceWorkerCleanup() {
  const CACHE_EVICTION_FLAG = 'casa-manana-sw-eviction-v221';
  const OBSOLETE_CACHES = new Set([
    'shared-home-webp-v1',
    'shared-home-precache-v1',
    'shared-home-webp-v2',
    'casa-manana-v21-offline-webp-v2',
    'casa-manana-v22-offline-webp-v1',
  ]);

  function currentPrecacheName() {
    return 'workbox-precache-v2-' + self.registration.scope;
  }

  function isPreservedCache(cacheName) {
    return cacheName === currentPrecacheName() || cacheName === CACHE_EVICTION_FLAG;
  }

  async function hasEvictionFlag() {
    const keys = await caches.keys();
    return keys.includes(CACHE_EVICTION_FLAG);
  }

  async function markEvictionDone() {
    const flagCache = await caches.open(CACHE_EVICTION_FLAG);
    await flagCache.put(
      new Request(self.registration.scope + '__casa_manana_sw_eviction_v221'),
      new Response('1', { headers: { 'Content-Type': 'text/plain' } })
    );
  }

  async function deleteCaches(predicate) {
    const keys = await caches.keys();
    await Promise.all(keys.filter(predicate).map((key) => caches.delete(key)));
  }

  async function reloadWindowClients() {
    await self.clients.claim();
    const windowClients = await self.clients.matchAll({ type: 'window' });
    await Promise.all(
      windowClients.map(async (client) => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            if (typeof client.navigate === 'function') {
              await client.navigate(client.url);
              return;
            }
            break;
          } catch (_err) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
        }
        try {
          client.postMessage({ type: 'CASA_MANANA_FORCE_RELOAD' });
        } catch (_err) {
          // Ignore clients that cannot receive messages.
        }
      })
    );
  }

  self.addEventListener('install', (event) => {
    event.waitUntil(
      hasEvictionFlag().then((done) => {
        if (!done) {
          return self.skipWaiting();
        }
        return undefined;
      })
    );
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        const alreadyEvicted = await hasEvictionFlag();
        if (alreadyEvicted) {
          await deleteCaches((key) => OBSOLETE_CACHES.has(key));
          return;
        }

        await deleteCaches((key) => !isPreservedCache(key));
        await markEvictionDone();
        await reloadWindowClients();
      })()
    );
  });
})();
