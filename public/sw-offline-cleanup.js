/**
 * Offline local preview only (never imported by the normal production SW build).
 * Removes legacy V1/V2.1/V2.2 runtime image caches after the V2.2.1 SW activates; Workbox handles
 * outdated precache cleanup. The active V2.2.1 cache is casa-manana-v221-offline-webp-v1.
 * IndexedDB databases are NEVER touched here.
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter(
            (key) =>
              key === 'shared-home-webp-v1' ||
              key === 'shared-home-precache-v1' ||
              key === 'casa-manana-v21-offline-webp-v2' ||
              key === 'casa-manana-v22-offline-webp-v1'
          )
          .map((key) => caches.delete(key))
      )
    )
  );
});
