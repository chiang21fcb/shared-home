import { describe, expect, it } from 'vitest';
import cleanupSource from '../../public/sw-offline-cleanup.js?raw';

const SCOPE = 'https://example.test/shared-home/';
const PRECACHE = `workbox-precache-v2-${SCOPE}`;
const FLAG = 'casa-manana-sw-eviction-v221';

type Listener = (event: { waitUntil: (promise: Promise<unknown>) => void }) => void;

function loadCleanupWorker(initialCaches: Record<string, string[]>) {
  const cacheStore = new Map<string, Map<string, string>>();
  for (const [name, urls] of Object.entries(initialCaches)) {
    cacheStore.set(name, new Map(urls.map((url) => [url, 'cached'])));
  }

  const listeners = new Map<string, Listener[]>();
  const navigated: string[] = [];
  let skippedWaiting = 0;
  let claimed = 0;
  let unregistered = 0;

  const caches = {
    keys: async () => [...cacheStore.keys()],
    delete: async (name: string) => cacheStore.delete(name),
    open: async (name: string) => {
      if (!cacheStore.has(name)) cacheStore.set(name, new Map());
      const bucket = cacheStore.get(name)!;
      return {
        put: async (request: { url?: string } | string) => {
          const key = typeof request === 'string' ? request : request.url || String(request);
          bucket.set(key, '1');
        },
      };
    },
  };

  const selfObj = {
    registration: {
      scope: SCOPE,
      unregister: async () => {
        unregistered += 1;
        return true;
      },
    },
    skipWaiting: async () => {
      skippedWaiting += 1;
    },
    clients: {
      claim: async () => {
        claimed += 1;
      },
      matchAll: async () => [
        {
          url: `${SCOPE}?from=old-sw`,
          navigate: async (url: string) => {
            navigated.push(url);
          },
          postMessage: () => undefined,
        },
      ],
    },
    addEventListener: (type: string, listener: Listener) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
  };

  const runCleanup = new Function('self', 'caches', 'Request', 'Response', cleanupSource);
  runCleanup(selfObj, caches, Request, Response);

  async function dispatch(type: string) {
    const pending: Promise<unknown>[] = [];
    for (const listener of listeners.get(type) ?? []) {
      listener({
        waitUntil: (promise) => {
          pending.push(Promise.resolve(promise));
        },
      });
    }
    await Promise.all(pending);
  }

  return {
    cacheStore,
    navigated,
    dispatch,
    stats: () => ({ skippedWaiting, claimed, unregistered }),
  };
}

describe('sw-offline-cleanup.js V2.2.1 cache eviction', () => {
  it('does not unregister and documents a one-shot takeover instead of a permanent kill switch', () => {
    expect(cleanupSource).toContain('skipWaiting');
    expect(cleanupSource).toContain('clients.claim');
    expect(cleanupSource).toContain(FLAG);
    expect(cleanupSource).not.toMatch(/\.unregister\s*\(/);
  });

  it('forces activation, wipes old Cache Storage, claims clients, and reloads them', async () => {
    const worker = loadCleanupWorker({
      [PRECACHE]: [`${SCOPE}index.html`, `${SCOPE}assets/index-old.js`],
      'shared-home-webp-v1': [`${SCOPE}assets/legacy.webp`],
      'workbox-precache-v1-https://example.test/shared-home/': [`${SCOPE}old-precache`],
      'casa-manana-v221-cloud-webp-v1': [`${SCOPE}assets/runtime.webp`],
    });

    await worker.dispatch('install');
    expect(worker.stats().skippedWaiting).toBe(1);

    await worker.dispatch('activate');
    const remaining = [...worker.cacheStore.keys()].sort();
    expect(remaining).toEqual([FLAG, PRECACHE].sort());
    expect(worker.cacheStore.get(PRECACHE)?.has(`${SCOPE}index.html`)).toBe(true);
    expect(worker.stats().claimed).toBe(1);
    expect(worker.stats().unregistered).toBe(0);
    expect(worker.navigated).toEqual([`${SCOPE}?from=old-sw`]);
  });

  it('does not skipWaiting or reload again after the eviction flag is present', async () => {
    const worker = loadCleanupWorker({
      [FLAG]: [`${SCOPE}__casa_manana_sw_eviction_v221`],
      [PRECACHE]: [`${SCOPE}index.html`],
      'shared-home-webp-v1': [`${SCOPE}assets/legacy.webp`],
      'casa-manana-v221-cloud-webp-v1': [`${SCOPE}assets/runtime.webp`],
    });

    await worker.dispatch('install');
    expect(worker.stats().skippedWaiting).toBe(0);

    await worker.dispatch('activate');
    expect(worker.cacheStore.has('shared-home-webp-v1')).toBe(false);
    expect(worker.cacheStore.has('casa-manana-v221-cloud-webp-v1')).toBe(true);
    expect(worker.cacheStore.has(PRECACHE)).toBe(true);
    expect(worker.stats().claimed).toBe(0);
    expect(worker.navigated).toEqual([]);
    expect(worker.stats().unregistered).toBe(0);
  });
});
