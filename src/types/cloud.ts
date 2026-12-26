import type {
  CatchActionResult,
  CatchChallenge,
  CatchChallengeResponse,
  CatchRunInput,
  CatchRunRecord,
  MigrationReport,
  PlayerId,
  RoomSnapshot,
  SeriesCardId,
  V22ErrorKey,
} from '@/types/game';

/**
 * Authoritative runtime connection state for cloud (Supabase) mode.
 * Local offline mode runs strictly against LocalGameRepository and exposes `connected`
 * once initialized (or `offline` only if navigator explicitly reports offline).
 */
export type CloudState =
  | 'connecting'
  | 'unbound'
  | 'bound'
  | 'connected'
  | 'syncing'
  | 'offline'
  | 'reconnecting'
  | 'auth_expired'
  | 'backend_outdated'
  | 'service_unavailable';

export type CloudErrorCode =
  | 'MISSING_CONFIG'
  | 'INVALID_CONFIG'
  | 'OFFLINE'
  | 'UNAUTHORIZED'
  | 'AUTH_EXPIRED'
  | 'BACKEND_OUTDATED'
  | 'SERVICE_UNAVAILABLE'
  | 'CONFLICT'
  | 'RPC_ERROR';

export type CloudDomainGroup =
  | 'auth'
  | 'core'
  | 'v21'
  | 'v22_goods'
  | 'v22_christmas'
  | 'v22_catch'
  | 'v221_pet_pacing';

export interface BackendCapabilities {
  schemaVersion: number;
  rpcContractVersion: string;
  supportsV2: boolean;
  supportsV22: boolean;
  supportsV221: boolean;
  catchVerifierEnabled: boolean;
  requiredTablesPresent: boolean;
  missingCapabilities: string[];
  roomGeneration: number;
  serverNowMs: number;
}

export interface CloudCapabilityGateResult {
  compatible: boolean;
  cloudState: 'connected' | 'backend_outdated' | 'service_unavailable';
  reasons: string[];
  capabilities: BackendCapabilities | null;
}

export interface CloudStatusSnapshot {
  cloudState: CloudState;
  cloudConfigMissing: boolean;
  cloudCapabilities: BackendCapabilities | null;
  cloudError: string | null;
  cloudErrorCode: CloudErrorCode | null;
  cloudLastSyncedAt: number | null;
  cloudPendingWrites: number;
  cloudCanWrite: boolean;
  cloudRoomGeneration: number | null;
}

/**
 * Backward-compatible catch run input allowing Stream C's compact relative-time
 * input stream to flow through repository/store APIs to the Edge Function verifier.
 */
export interface CatchRunSubmission extends CatchRunInput {
  initialSockX?: number;
  inputEvents?: readonly unknown[];
  inputLog?: readonly unknown[];
  compactReplay?: unknown;
  authorityStatus?: 'unverified' | 'verified' | 'rejected';
}

export interface VerifyCatchRunHttpResponse {
  ok: boolean;
  runId?: string;
  authorityStatus?: 'verified' | 'rejected';
  starAwarded?: boolean;
  familyUnlocked?: boolean;
  errorCode?: string;
  errorDetail?: string;
  verifiedRun?: {
    seed: number;
    rulesVersion: string;
    score: number;
    baseScore: number;
    bonusScore: number;
    maxCombo: number;
    caughtCount: number;
    missedCount: number;
    totalSpawned: number;
    durationMs: number;
    eventCount: number;
    byteLength: number;
  };
}

export interface VerifiedCatchRunStart {
  ok: boolean;
  runId?: string;
  seed?: number;
  rulesVersion?: string;
  startedAtMs?: number;
  authorityStatus?: 'unverified' | 'verified' | 'rejected';
  errorKey?: string;
}

export type CatchSubmitErrorKey =
  | V22ErrorKey
  | 'error.offlineWriteBlocked'
  | 'error.cloudUnauthorized'
  | 'error.cloudSyncFailed';

export interface CatchRunSubmitResult
  extends Omit<
    CatchActionResult<{
      record: CatchRunRecord;
      starAwarded: boolean;
      familyUnlocked: boolean;
      authorityStatus?: 'unverified' | 'verified' | 'rejected';
    }>,
    'errorKey'
  > {
  errorKey?: CatchSubmitErrorKey;
  cloudErrorCode?: CloudErrorCode;
}

export interface CatchChallengeRespondResult
  extends Omit<
    CatchActionResult<{
      challenge: CatchChallenge;
      response: CatchChallengeResponse;
      alreadyDone: boolean;
      authorityStatus?: 'unverified' | 'verified' | 'rejected';
    }>,
    'errorKey'
  > {
  errorKey?: CatchSubmitErrorKey;
  cloudErrorCode?: CloudErrorCode;
}

export interface CloudMigrationBlockedResult {
  ok: false;
  report: MigrationReport;
  errorKey: 'error.cloudV22Unsupported';
}

/**
 * Minimal Realtime broadcast trigger payload.
 * Private gift contents, unopened cards, stocking notes, or raw inputs are NEVER broadcast.
 */
export interface RealtimeStateChangedPayload {
  version: number;
  ts: number;
}

export interface CloudPresenceMetadata {
  seat: PlayerId;
  deviceId: string;
  onlineAt: number;
}

export const V221_EXPECTED_SCHEMA_VERSION = 4;
export const V221_RPC_CONTRACT_VERSION = '2.2.1';
export const V221_CATCH_VERIFY_FUNCTION = 'verify-catch-run';

/**
 * Read-only safe projection for offline cloud cache persistence.
 * Strips unopened secret gifts, unopened card pack hidden notes/cards,
 * unopened stocking contents, and draft notes before writing to IndexedDB.
 */
export function sanitizeSnapshotForOfflineCache(snapshot: RoomSnapshot): RoomSnapshot {
  const cloned = structuredClone(snapshot);

  if (cloned.christmas) {
    // Strip partner/unopened secret gift contents from offline cache.
    cloned.christmas.gifts = cloned.christmas.gifts.map((g) =>
      g.openedAt === null
        ? {
            ...g,
            giftType: 'gift_starlight',
            note: '',
            replyNote: '',
          }
        : g
    );
    // Strip unsent local secret gift drafts from shared cache.
    cloned.christmas.giftDrafts = { cn: null, cl: null };
    // Strip unopened stocking messages/contents from offline cache.
    cloned.christmas.stockings = {
      ...cloned.christmas.stockings,
      items: cloned.christmas.stockings.items.map((item) =>
        item.claimedAt === null
          ? {
              ...item,
              sampleKind: null,
              ingredientId: null,
              festiveDishId: null,
              festiveRecipeId: null,
              petEggPetId: null,
              message: '',
            }
          : item
      ),
    };
  }

  // Strip unopened pack private notes & card IDs from offline cache.
  if (Array.isArray(cloned.packs)) {
    cloned.packs = cloned.packs.map((pack) =>
      pack.status === 'unopened'
        ? {
            ...pack,
            cardId: null as unknown as SeriesCardId,
            giftNote: null,
          }
        : pack
    );
  }

  return cloned;
}
