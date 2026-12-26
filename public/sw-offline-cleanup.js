/**
 * Removes obsolete legacy V1/V2.1/V2.2 runtime image caches after the V2.2.1 SW activates.
 * Workbox cleanupOutdatedCaches handles outdated precaches.
 * Active caches preserved: casa-manana-v221-offline-webp-v1, casa-manana-v221-cloud-webp-v1.
 * IndexedDB databases and auth/device storage are NEVER touched here.
 */
self.addEventListener('activate', (event) => {
  const OBSOLETE_CACHES = new Set([
    'shared-home-webp-v1',
    'shared-home-precache-v1',
    'shared-home-webp-v2',
    'casa-manana-v21-offline-webp-v2',
    'casa-manana-v22-offline-webp-v1',
  ]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => OBSOLETE_CACHES.has(key))
          .map((key) => caches.delete(key))
      )
    )
  );
});
