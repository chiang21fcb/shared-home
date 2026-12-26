declare const __OFFLINE_APP__: boolean | undefined;

/** True for dev:local/test:local/build:local, baked at build time so cloud code is never selected first. */
export const IS_OFFLINE_APP =
  typeof __OFFLINE_APP__ !== 'undefined' ? __OFFLINE_APP__ : import.meta.env.MODE === 'offline';

/**
 * V2.2.1 local test entry uses its own isolated room, IndexedDB database, broadcast channel,
 * seat/locale/camera/deferred-naming storage and PWA cache namespace.
 * V2.2 (`casa-manana-v22-offline-db`), V2.1 (`casa-manana-v21-offline-db`), and
 * V1 (`shared-home-local-db`) are NEVER auto-read or modified.
 */
export const LOCAL_V221_NAMESPACE = 'casa-manana-v221-offline';
export const LOCAL_V22_NAMESPACE = LOCAL_V221_NAMESPACE;
export const LOCAL_V2_NAMESPACE = LOCAL_V221_NAMESPACE;
export const OFFLINE_ROOM_ID = 'casa-manana-v221-offline-room';

export const STORAGE_KEYS = IS_OFFLINE_APP
  ? {
      seat: `${LOCAL_V221_NAMESPACE}:seat`,
      tabSeat: `${LOCAL_V221_NAMESPACE}:tab-seat`,
      locale: `${LOCAL_V221_NAMESPACE}:locale`,
      camera: `${LOCAL_V221_NAMESPACE}:camera-1f`,
      guideCollapsed: `${LOCAL_V221_NAMESPACE}:daily-note-collapsed`,
      namingDeferred: `${LOCAL_V221_NAMESPACE}:naming-deferred`,
    }
  : {
      seat: 'shared-home:seat',
      tabSeat: 'shared-home:tab-seat',
      locale: 'shared-home:locale',
      camera: 'shared-home:camera-1f',
      guideCollapsed: 'shared-home:daily-note-collapsed',
      namingDeferred: 'shared-home:naming-deferred',
    };

export const LOCAL_DB = IS_OFFLINE_APP
  ? {
      name: `${LOCAL_V221_NAMESPACE}-db`,
      store: 'rooms',
      snapshotKey: 'v221-primary',
      channel: `${LOCAL_V221_NAMESPACE}-sync`,
    }
  : {
      name: 'shared-home-local-db',
      store: 'rooms',
      snapshotKey: 'primary-1f',
      channel: 'shared-home-local-sync-v1',
    };

export const PWA_CACHE_NAME = IS_OFFLINE_APP
  ? 'casa-manana-v221-offline-webp-v1'
  : 'shared-home-webp-v2';
