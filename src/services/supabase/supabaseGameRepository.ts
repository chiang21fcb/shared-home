import { openDB, type IDBPDatabase } from 'idb';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type {
  BackendCapabilities,
  CatchChallengeRespondResult,
  CatchRunSubmission,
  CatchRunSubmitResult,
  CloudErrorCode,
  CloudState,
  RealtimeStateChangedPayload,
  VerifiedCatchRunStart,
  VerifyCatchRunHttpResponse,
} from '@/types/cloud';
import {
  sanitizeSnapshotForOfflineCache,
  V221_CATCH_VERIFY_FUNCTION,
} from '@/types/cloud';
import type {
  CatchActionResult,
  CatchChallenge,
  ChristmasActionResult,
  ChristmasEventState,
  FestiveDishInstance,
  FestiveRecipeId,
  FestiveStampId,
  GiftWrapId,
  GoodsActionResult,
  MemoryId,
  MugDrinkId,
  MugDrinkSlot,
  NoteType,
  PetId,
  PlaceableGoodId,
  PlayerId,
  RecipeId,
  RoomSlotId,
  RoomSlotState,
  RoomSnapshot,
  SecretGiftDraft,
  SecretGiftPublicView,
  SecretGiftRecord,
  SecretGiftType,
  SeriesCardId,
  StampId,
  StockingItem,
  VisitorInteractionKind,
  VisitorInteractResult,
  WeatherEffectRecord,
  WelcomeVisitorResult,
} from '@/types/game';
import type { ClaimBasketResult } from '@/game/baskets/basketEngine';
import type {
  CollectRelayResult,
  CookDishResult,
  StartRelayResult,
} from '@/game/cooking/cookingEngine';
import type { FeedPetResult, PatPetResult } from '@/game/pets/petEngine';
import type {
  ClaimMealResult,
  LeaveMealResult,
  PostNoteResult,
} from '@/game/notes/notesEngine';
import type { CareActionResult } from '@/game/care/careEngine';
import type { ExchangeResult } from '@/game/v2/exchange';
import type { GiftPackResult, OpenPackResult, TutorialPatch } from '@/game/v2/packsEngine';
import type { SetTimelineStampResult } from '@/game/v2/timeline';
import type { MoonLampUpdateInput } from '@/game/v22/goodsEngine';
import type { SendStockingPayload, TreeLightActionMode } from '@/game/v22/christmasEngine';
import { createActionId } from '@/game/world/initialState';
import { migrateSnapshot } from '@/game/world/migrateSnapshot';
import type {
  BoundSeatInfo,
  CloudSyncStatusEvent,
  GameRepository,
  InvitePreview,
  MigrationImportResult,
  PresenceSnapshot,
} from '@/services/repositories/gameRepository';
import {
  getSupabaseClient,
  getSupabaseConfigStatus,
} from '@/services/supabase/supabaseClient';
import {
  evaluateBackendCapabilities,
  V221_RPC_MAP,
} from '@/services/supabase/v221RpcContract';

// Strictly isolated read-only offline cache DB (NEVER shares store with LocalGameRepository!)
const CLOUD_CACHE_DB = 'shared-home-cloud-cache-v1';
const CLOUD_CACHE_STORE = 'snapshots';
const CLOUD_CACHE_KEY = 'latest-verified';

export class CloudSyncError extends Error {
  readonly code: CloudErrorCode;
  readonly retryable: boolean;

  constructor(code: CloudErrorCode, message: string, retryable = false) {
    super(message);
    this.name = 'CloudSyncError';
    this.code = code;
    this.retryable = retryable;
  }
}

interface RpcCallOptions {
  isWrite?: boolean;
  requiresV221?: boolean;
  actionId?: string;
}

interface PostgrestLikeError {
  message?: string;
  code?: string;
  status?: number;
  details?: string;
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent;
  if (/iPhone|iPad/i.test(ua)) return 'iOS PWA/Browser';
  if (/Android/i.test(ua)) return 'Android Browser';
  if (/Windows/i.test(ua)) return 'Windows Browser';
  if (/Mac/i.test(ua)) return 'macOS Browser';
  return 'Web Browser';
}

function classifyRpcError(err: PostgrestLikeError, isOfflineNow: boolean): CloudSyncError {
  const msg = err.message || 'RPC error';
  const code = err.code || '';
  const status = err.status ?? 0;

  if (
    msg.includes('JWT expired') ||
    code === 'PGRST301' ||
    msg.toLowerCase().includes('invalid jwt') ||
    msg.toLowerCase().includes('refresh_token_not_found')
  ) {
    return new CloudSyncError('AUTH_EXPIRED', 'Session expired', false);
  }
  if (
    msg.includes('DEVICE_NOT_BOUND_OR_REVOKED') ||
    msg.includes('AUTH_REQUIRED') ||
    status === 401
  ) {
    return new CloudSyncError('UNAUTHORIZED', 'Device is not bound or has been revoked', false);
  }
  if (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('SCHEMA_MISMATCH') ||
    msg.includes('PREREQ_0006_REQUIRED') ||
    msg.includes('Could not find the function')
  ) {
    return new CloudSyncError('BACKEND_OUTDATED', msg, false);
  }
  if (code === '40001' || code === '40P01' || msg.includes('slot_conflict')) {
    return new CloudSyncError('CONFLICT', msg, code === '40001' || code === '40P01');
  }
  if (isOfflineNow) {
    return new CloudSyncError('OFFLINE', 'Offline while syncing with shared home', false);
  }
  if (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('Load failed')
  ) {
    return new CloudSyncError('SERVICE_UNAVAILABLE', msg, true);
  }
  return new CloudSyncError('RPC_ERROR', msg, false);
}

export async function parseVerifyCatchInvokeError(
  error: unknown,
  runId: string
): Promise<VerifyCatchRunHttpResponse | null> {
  if (!error || typeof error !== 'object') return null;
  const ctx = (error as { context?: unknown }).context;
  if (!ctx || typeof ctx !== 'object') return null;
  const status = typeof (ctx as { status?: unknown }).status === 'number'
    ? (ctx as { status: number }).status
    : 0;
  const jsonFn = (ctx as { json?: unknown }).json;
  if (typeof jsonFn === 'function') {
    try {
      const body = (await (jsonFn as () => Promise<unknown>).call(ctx)) as Partial<VerifyCatchRunHttpResponse> | null;
      if (status === 422 || body?.authorityStatus === 'rejected') {
        return {
          ok: false,
          runId: typeof body?.runId === 'string' ? body.runId : runId,
          authorityStatus: 'rejected',
          errorCode: typeof body?.errorCode === 'string' ? body.errorCode : 'VERIFICATION_REJECTED',
          errorDetail: typeof body?.errorDetail === 'string' ? body.errorDetail : undefined,
        };
      }
    } catch {
      if (status === 422) {
        return {
          ok: false,
          runId,
          authorityStatus: 'rejected',
          errorCode: 'VERIFICATION_REJECTED',
        };
      }
    }
  } else if (status === 422) {
    return {
      ok: false,
      runId,
      authorityStatus: 'rejected',
      errorCode: 'VERIFICATION_REJECTED',
    };
  }
  return null;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isSnapshotLike(value: unknown): value is Partial<RoomSnapshot> {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<RoomSnapshot>;
  return typeof obj.roomId === 'string' && Boolean(obj.inventory);
}

export class SupabaseGameRepository implements GameRepository {
  readonly mode = 'supabase' as const;

  private capabilities: BackendCapabilities | null = null;
  private capabilitiesChecked = false;
  private cacheDbPromise: Promise<IDBPDatabase | null> | null = null;
  private cachedSnapshot: RoomSnapshot | null = null;
  private boundInfo: BoundSeatInfo = { bound: false };
  private channel: RealtimeChannel | null = null;
  private snapshotCallbacks = new Set<(s: RoomSnapshot) => void>();
  private presenceCallbacks = new Set<(p: PresenceSnapshot) => void>();
  private statusCallbacks = new Set<(ev: CloudSyncStatusEvent) => void>();
  private currentActorFn: () => PlayerId | null = () => this.boundInfo.playerId ?? null;
  private lastKnownVersion = 0;
  private lastRoomGeneration: number | null = null;
  private lastSyncedAt: number | null = null;
  private pendingWrites = 0;
  private authExpired = false;
  private currentCloudState: CloudState = 'connecting';

  /** Dynamic capability getters — NEVER blindly hardcoded to true. */
  get supportsV2(): boolean {
    return this.capabilities?.supportsV2 === true;
  }

  get supportsV22(): boolean {
    return this.capabilities?.supportsV22 === true;
  }

  get supportsV221(): boolean {
    return this.capabilities?.supportsV221 === true;
  }

  getConfigStatus(): { configured: boolean; reason?: 'MISSING_CONFIG' | 'INVALID_CONFIG' } {
    const status = getSupabaseConfigStatus();
    return status.configured
      ? { configured: true }
      : { configured: false, reason: status.reason };
  }

  private emitStatus(patch: Partial<CloudSyncStatusEvent>): void {
    if (patch.cloudState) this.currentCloudState = patch.cloudState;
    const ev: CloudSyncStatusEvent = {
      cloudState: this.currentCloudState,
      errorCode: patch.errorCode ?? null,
      errorMessage: patch.errorMessage ?? null,
      pendingWrites: patch.pendingWrites ?? this.pendingWrites,
      lastSyncedAt: patch.lastSyncedAt ?? this.lastSyncedAt,
      capabilities: patch.capabilities !== undefined ? patch.capabilities : this.capabilities,
    };
    for (const cb of this.statusCallbacks) cb(ev);
  }

  private assertConfigured(): void {
    const status = getSupabaseConfigStatus();
    if (!status.configured) {
      this.emitStatus({
        cloudState: 'service_unavailable',
        errorCode: status.reason,
        errorMessage: status.reason,
      });
      throw new CloudSyncError(
        status.reason,
        status.reason === 'INVALID_CONFIG'
          ? 'Invalid Supabase configuration'
          : 'Supabase configuration is missing'
      );
    }
  }

  private async getCacheDb(): Promise<IDBPDatabase | null> {
    if (typeof indexedDB === 'undefined') return null;
    if (!this.cacheDbPromise) {
      this.cacheDbPromise = openDB(CLOUD_CACHE_DB, 1, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(CLOUD_CACHE_STORE)) {
            db.createObjectStore(CLOUD_CACHE_STORE);
          }
        },
      }).catch(() => null);
    }
    return this.cacheDbPromise;
  }

  private async writeOfflineCache(snapshot: RoomSnapshot): Promise<void> {
    // Only cache sanitized read-only view: strip unopened gifts, drafts, stockings & pack notes.
    const safeCopy = sanitizeSnapshotForOfflineCache(snapshot);
    const db = await this.getCacheDb();
    if (db) {
      try {
        await db.put(CLOUD_CACHE_STORE, safeCopy, CLOUD_CACHE_KEY);
      } catch {
        // Ignore cache write errors
      }
    }
  }

  private async readOfflineCache(): Promise<RoomSnapshot | null> {
    if (this.cachedSnapshot) return sanitizeSnapshotForOfflineCache(this.cachedSnapshot);
    const db = await this.getCacheDb();
    if (db) {
      try {
        const val = (await db.get(CLOUD_CACHE_STORE, CLOUD_CACHE_KEY)) as RoomSnapshot | undefined;
        if (val) {
          const safe = sanitizeSnapshotForOfflineCache(val);
          this.cachedSnapshot = safe;
          return safe;
        }
      } catch {
        // Ignore
      }
    }
    return null;
  }

  private async clearOfflineCache(): Promise<void> {
    this.cachedSnapshot = null;
    this.lastKnownVersion = 0;
    this.lastRoomGeneration = null;
    this.lastSyncedAt = null;
    const db = await this.getCacheDb();
    if (db) {
      try {
        await db.delete(CLOUD_CACHE_STORE, CLOUD_CACHE_KEY);
      } catch {
        // Ignore
      }
    }
  }

  private acceptSnapshot(raw: RoomSnapshot, forceAccept = false): RoomSnapshot {
    const normalized = this.normalizeSnapshotObject(raw);
    const incomingVersion = typeof normalized.stateVersion === 'number' ? normalized.stateVersion : 0;

    // Monotonic stateVersion guard: never overwrite newer in-memory state with a stale reply.
    if (
      !forceAccept &&
      this.cachedSnapshot &&
      this.lastKnownVersion > 0 &&
      incomingVersion > 0 &&
      incomingVersion < this.lastKnownVersion
    ) {
      return this.cachedSnapshot;
    }

    this.cachedSnapshot = normalized;
    if (incomingVersion > this.lastKnownVersion || forceAccept) {
      this.lastKnownVersion = incomingVersion;
    }
    this.lastSyncedAt = Date.now();
    void this.writeOfflineCache(normalized);
    return normalized;
  }

  private normalizeSnapshotObject(raw: Partial<RoomSnapshot>): RoomSnapshot {
    const schemaVer = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1;
    // V2.2.1 authoritative server snapshot passes straight through without inventing local packs.
    if (schemaVer >= 4) {
      return raw as RoomSnapshot;
    }
    return migrateSnapshot(raw, Date.now(), { seedV2Content: false });
  }

  /** Keeps legacy V1 snapshots safe for V2-aware UI reads without faking cloud V2 data. */
  private normalizeCloudPayload<T>(payload: T): T {
    if (!payload || typeof payload !== 'object') return payload;
    const obj = payload as unknown as { snapshot?: unknown };
    if (obj.snapshot && isSnapshotLike(obj.snapshot)) {
      obj.snapshot = this.acceptSnapshot(obj.snapshot as RoomSnapshot);
      return payload;
    }
    if (isSnapshotLike(payload)) {
      return this.acceptSnapshot(payload as RoomSnapshot) as unknown as T;
    }
    return payload;
  }

  private notifyPartnerStateChanged(): void {
    if (!this.channel) return;
    // Minimal Realtime trigger ONLY — zero private gift/card/stocking/score data.
    const payload: RealtimeStateChangedPayload = {
      version: this.lastKnownVersion,
      ts: Date.now(),
    };
    void this.channel.send({
      type: 'broadcast',
      event: 'state_changed',
      payload,
    });
  }

  async ensureAnonymousSession(): Promise<void> {
    this.assertConfigured();
    const supabase = getSupabaseClient();
    const { data, error: sessionErr } = await supabase.auth.getSession();
    if (sessionErr) {
      this.authExpired = true;
      this.emitStatus({ cloudState: 'auth_expired', errorCode: 'AUTH_EXPIRED' });
      throw new CloudSyncError('AUTH_EXPIRED', 'Session check failed');
    }
    if (data.session) {
      this.authExpired = false;
      return;
    }

    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      const classified = classifyRpcError(error, typeof navigator !== 'undefined' && !navigator.onLine);
      this.emitStatus({
        cloudState: classified.code === 'OFFLINE' ? 'offline' : 'service_unavailable',
        errorCode: classified.code,
      });
      throw classified;
    }
    this.authExpired = false;
  }

  async getBoundSeat(): Promise<BoundSeatInfo> {
    this.assertConfigured();
    const supabase = getSupabaseClient();
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      this.boundInfo = { bound: false };
      this.emitStatus({ cloudState: 'unbound' });
      return this.boundInfo;
    }

    const { data, error } = await supabase.rpc('get_my_seat');
    if (error) {
      const classified = classifyRpcError(error, typeof navigator !== 'undefined' && !navigator.onLine);
      if (classified.code === 'OFFLINE') {
        this.emitStatus({ cloudState: 'offline', errorCode: 'OFFLINE' });
        throw classified;
      }
      if (classified.code === 'AUTH_EXPIRED') {
        this.authExpired = true;
        this.emitStatus({ cloudState: 'auth_expired', errorCode: 'AUTH_EXPIRED' });
        throw classified;
      }
      this.boundInfo = { bound: false };
      this.emitStatus({ cloudState: 'unbound' });
      return this.boundInfo;
    }

    const res = data as BoundSeatInfo;
    this.boundInfo = res?.bound ? res : { bound: false };
    this.emitStatus({ cloudState: this.boundInfo.bound ? 'bound' : 'unbound' });
    return this.boundInfo;
  }

  async getBackendCapabilities(): Promise<BackendCapabilities> {
    this.assertConfigured();
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_get_backend_capabilities');
    if (error) {
      const classified = classifyRpcError(error, typeof navigator !== 'undefined' && !navigator.onLine);
      if (classified.code === 'BACKEND_OUTDATED') {
        this.capabilities = null;
        this.capabilitiesChecked = true;
        this.emitStatus({
          cloudState: 'backend_outdated',
          errorCode: 'BACKEND_OUTDATED',
          errorMessage: 'rpc_get_backend_capabilities unavailable',
          capabilities: null,
        });
        throw classified;
      }
      if (classified.code === 'AUTH_EXPIRED') {
        this.authExpired = true;
        this.emitStatus({ cloudState: 'auth_expired', errorCode: 'AUTH_EXPIRED' });
      } else if (classified.code === 'OFFLINE') {
        this.emitStatus({ cloudState: 'offline', errorCode: 'OFFLINE' });
      } else if (classified.code === 'SERVICE_UNAVAILABLE') {
        this.emitStatus({ cloudState: 'service_unavailable', errorCode: 'SERVICE_UNAVAILABLE' });
      }
      throw classified;
    }

    const gate = evaluateBackendCapabilities(data);
    this.capabilitiesChecked = true;
    this.capabilities = gate.capabilities;

    // Reset monotonic watermark when admin reset incremented room_generation.
    if (
      gate.capabilities &&
      this.lastRoomGeneration !== null &&
      gate.capabilities.roomGeneration > this.lastRoomGeneration
    ) {
      this.lastKnownVersion = 0;
    }
    if (gate.capabilities) {
      this.lastRoomGeneration = gate.capabilities.roomGeneration;
    }

    this.emitStatus({
      cloudState: gate.compatible ? 'connected' : 'backend_outdated',
      errorCode: gate.compatible ? null : 'BACKEND_OUTDATED',
      errorMessage: gate.compatible ? null : gate.reasons.join(', '),
      capabilities: gate.capabilities,
    });

    if (!gate.capabilities) {
      throw new CloudSyncError('BACKEND_OUTDATED', 'Backend capabilities payload missing');
    }
    return gate.capabilities;
  }

  async previewInvite(token: string): Promise<InvitePreview> {
    await this.ensureAnonymousSession();
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('preview_invite', { p_token: token });
    if (error) {
      return { valid: false, reason: 'INVITE_INVALID' };
    }
    return data as InvitePreview;
  }

  async redeemInvite(
    token: string
  ): Promise<{ ok: boolean; playerId?: PlayerId; roomId?: string; reason?: string }> {
    await this.ensureAnonymousSession();
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('redeem_invite', {
      p_token: token,
      p_device_label: getDeviceLabel(),
    });
    if (error) {
      return { ok: false, reason: 'INVITE_INVALID' };
    }
    const res = data as {
      ok: boolean;
      playerId?: PlayerId;
      roomId?: string;
      deviceId?: string;
      reason?: string;
    };
    if (res.ok && res.playerId && res.roomId) {
      this.authExpired = false;
      this.boundInfo = {
        bound: true,
        roomId: res.roomId,
        playerId: res.playerId,
        deviceId: res.deviceId,
      };
      this.emitStatus({ cloudState: 'bound' });
    }
    return res;
  }

  async unbindCurrentDevice(): Promise<void> {
    this.assertConfigured();
    const supabase = getSupabaseClient();
    try {
      await supabase.rpc('revoke_my_device');
    } catch {
      // Proceed to clear local session even if already revoked
    }
    if (this.channel) {
      await supabase.removeChannel(this.channel);
      this.channel = null;
    }
    await supabase.auth.signOut();
    await this.clearOfflineCache();
    this.capabilities = null;
    this.capabilitiesChecked = false;
    this.authExpired = false;
    this.boundInfo = { bound: false };
    this.emitStatus({ cloudState: 'unbound', capabilities: null });
  }

  private async callRpc<T>(
    fnName: string,
    params?: Record<string, unknown>,
    opts: RpcCallOptions = {}
  ): Promise<T> {
    this.assertConfigured();

    const spec = V221_RPC_MAP.get(fnName);
    if (spec && !spec.clientCallable) {
      throw new CloudSyncError('RPC_ERROR', `Refusing client call to privileged RPC: ${fnName}`);
    }

    const isWrite = opts.isWrite ?? true;
    const requiresV221 = opts.requiresV221 ?? (spec ? spec.minSchemaVersion >= 4 : false);
    const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;

    if (isWrite && isOfflineNow) {
      this.emitStatus({ cloudState: 'offline', errorCode: 'OFFLINE' });
      throw new CloudSyncError('OFFLINE', 'Cannot perform shared write while offline');
    }
    if (isWrite && this.authExpired) {
      this.emitStatus({ cloudState: 'auth_expired', errorCode: 'AUTH_EXPIRED' });
      throw new CloudSyncError('AUTH_EXPIRED', 'Session expired; re-bind or refresh before writing');
    }
    if (isWrite && requiresV221 && !this.supportsV221) {
      this.emitStatus({ cloudState: 'backend_outdated', errorCode: 'BACKEND_OUTDATED' });
      throw new CloudSyncError('BACKEND_OUTDATED', `Backend lacks V2.2.1 capability for ${fnName}`);
    }

    const supabase = getSupabaseClient();
    const canRetryOnce = isWrite && Boolean(opts.actionId);

    if (isWrite) {
      this.pendingWrites += 1;
      this.emitStatus({ cloudState: 'syncing', pendingWrites: this.pendingWrites });
    }

    try {
      for (let attempt = 0; attempt < (canRetryOnce ? 2 : 1); attempt += 1) {
        const { data, error } = await supabase.rpc(fnName, params);
        if (!error) {
          const normalized = this.normalizeCloudPayload(data as T);
          this.lastSyncedAt = Date.now();
          if (this.currentCloudState === 'syncing' || this.currentCloudState === 'reconnecting') {
            this.emitStatus({
              cloudState: this.capabilitiesChecked && !this.supportsV221 ? 'backend_outdated' : 'connected',
              errorCode: null,
              errorMessage: null,
              lastSyncedAt: this.lastSyncedAt,
            });
          }
          return normalized;
        }

        const classified = classifyRpcError(error, typeof navigator !== 'undefined' && !navigator.onLine);
        if (attempt === 0 && canRetryOnce && classified.retryable) {
          // Safe transient retry with the EXACT SAME actionId (server action_receipts deduplicates).
          await waitMs(350);
          continue;
        }

        if (classified.code === 'AUTH_EXPIRED') {
          this.authExpired = true;
          this.emitStatus({ cloudState: 'auth_expired', errorCode: 'AUTH_EXPIRED' });
        } else if (classified.code === 'OFFLINE') {
          this.emitStatus({ cloudState: 'offline', errorCode: 'OFFLINE' });
        } else if (classified.code === 'BACKEND_OUTDATED') {
          this.emitStatus({ cloudState: 'backend_outdated', errorCode: 'BACKEND_OUTDATED' });
        } else if (classified.code === 'SERVICE_UNAVAILABLE') {
          this.emitStatus({ cloudState: 'service_unavailable', errorCode: 'SERVICE_UNAVAILABLE' });
        }
        throw classified;
      }
      throw new CloudSyncError('SERVICE_UNAVAILABLE', 'RPC retry exhausted');
    } finally {
      if (isWrite) {
        this.pendingWrites = Math.max(0, this.pendingWrites - 1);
        const restoredState: CloudState =
          this.pendingWrites > 0
            ? 'syncing'
            : this.currentCloudState === 'syncing'
              ? this.capabilitiesChecked && !this.supportsV221
                ? 'backend_outdated'
                : 'connected'
              : this.currentCloudState;
        this.emitStatus({ cloudState: restoredState, pendingWrites: this.pendingWrites });
      }
    }
  }

  private async ensureCapabilitiesForSnapshot(): Promise<void> {
    if (this.capabilitiesChecked) return;
    try {
      await this.getBackendCapabilities();
    } catch (err) {
      if (err instanceof CloudSyncError && err.code === 'BACKEND_OUTDATED') {
        return; // Legacy V1 read-only fallback permitted below
      }
      throw err;
    }
  }

  async loadSnapshot(_nowMs: number): Promise<RoomSnapshot> {
    try {
      await this.ensureCapabilitiesForSnapshot();
      const rpcName = this.supportsV221 ? 'rpc_get_room_snapshot_v221' : 'get_room_snapshot';
      const raw = await this.callRpc<RoomSnapshot>(rpcName, undefined, {
        isWrite: false,
        requiresV221: false,
      });
      return this.acceptSnapshot(raw, this.lastKnownVersion === 0);
    } catch (err) {
      // NEVER mask auth revocation, auth expiry, or missing/invalid config with stale cache.
      if (
        err instanceof CloudSyncError &&
        (err.code === 'UNAUTHORIZED' ||
          err.code === 'AUTH_EXPIRED' ||
          err.code === 'MISSING_CONFIG' ||
          err.code === 'INVALID_CONFIG')
      ) {
        throw err;
      }
      const cached = await this.readOfflineCache();
      if (cached) {
        return cached;
      }
      throw err;
    }
  }

  async syncTime(nowMs: number): Promise<RoomSnapshot> {
    return this.loadSnapshot(nowMs);
  }

  async recordEnterHome(_actor: PlayerId, _nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>('rpc_record_enter_home', undefined, {
      isWrite: false,
      requiresV221: false,
    });
    return this.acceptSnapshot(snap);
  }

  async markEventsRead(_actor: PlayerId, lastEventId: string, _nowMs: number): Promise<RoomSnapshot> {
    return this.callRpc<RoomSnapshot>(
      'rpc_mark_events_read',
      { p_last_event_id: lastEventId },
      { isWrite: true, requiresV221: false }
    );
  }

  // === Core V1 Shared World RPCs ===
  async claimBasket(_actor: PlayerId, basketId: string, actionId: string, _nowMs: number): Promise<ClaimBasketResult> {
    const res = await this.callRpc<ClaimBasketResult>(
      'rpc_claim_basket',
      { p_basket_id: basketId, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.claimed) this.notifyPartnerStateChanged();
    return res;
  }

  async cookDish(_actor: PlayerId, recipeId: RecipeId, actionId: string, _nowMs: number): Promise<CookDishResult> {
    const res = await this.callRpc<CookDishResult>(
      'rpc_cook_dish',
      { p_recipe_id: recipeId, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async placeAttractingDish(_actor: PlayerId, recipeId: RecipeId, _nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>(
      'rpc_place_attracting_dish',
      { p_recipe_id: recipeId },
      { requiresV221: false }
    );
    this.notifyPartnerStateChanged();
    return snap;
  }

  async startRelay(_actor: PlayerId, recipeId: RecipeId, actionId: string, _nowMs: number): Promise<StartRelayResult> {
    const res = await this.callRpc<StartRelayResult>(
      'rpc_start_relay',
      { p_recipe_id: recipeId, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async collectRelay(_actor: PlayerId, actionId: string, _nowMs: number): Promise<CollectRelayResult> {
    const res = await this.callRpc<CollectRelayResult>(
      'rpc_collect_relay',
      { p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async leaveMeal(
    _actor: PlayerId,
    recipeId: RecipeId,
    message: string,
    stampId: StampId | null,
    actionId: string,
    _nowMs: number
  ): Promise<LeaveMealResult> {
    const res = await this.callRpc<LeaveMealResult>(
      'rpc_leave_meal',
      {
        p_recipe_id: recipeId,
        p_message: message,
        p_stamp_id: stampId,
        p_action_id: actionId,
      },
      { actionId, requiresV221: false }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async claimMeal(
    _actor: PlayerId,
    replyStampId: StampId | null,
    actionId: string,
    _nowMs: number
  ): Promise<ClaimMealResult> {
    const res = await this.callRpc<ClaimMealResult>(
      'rpc_claim_meal',
      { p_reply_stamp_id: replyStampId, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async postNote(
    _actor: PlayerId,
    type: NoteType,
    content: string,
    stampId: StampId | null,
    petId: PetId | null,
    actionId: string,
    _nowMs: number
  ): Promise<PostNoteResult> {
    const res = await this.callRpc<PostNoteResult>(
      'rpc_post_note',
      {
        p_type: type,
        p_content: content,
        p_stamp_id: stampId,
        p_pet_id: petId,
        p_action_id: actionId,
      },
      { actionId, requiresV221: false }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async replyRescueStamp(_actor: PlayerId, stampId: StampId, actionId: string, _nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>(
      'rpc_reply_rescue_stamp',
      { p_stamp_id: stampId, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    this.notifyPartnerStateChanged();
    return snap;
  }

  async markNoteRead(noteId: string, _nowMs: number): Promise<RoomSnapshot> {
    return this.callRpc<RoomSnapshot>(
      'rpc_mark_note_read',
      { p_note_id: noteId },
      { requiresV221: false }
    );
  }

  async patPet(_actor: PlayerId, petId: PetId, actionId: string, _nowMs: number): Promise<PatPetResult> {
    const res = await this.callRpc<PatPetResult>(
      'rpc_pat_pet',
      { p_pet_id: petId, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.bondGain > 0) this.notifyPartnerStateChanged();
    return res;
  }

  async feedPet(
    _actor: PlayerId,
    petId: PetId,
    recipeId: RecipeId,
    actionId: string,
    _nowMs: number
  ): Promise<FeedPetResult> {
    const res = await this.callRpc<FeedPetResult>(
      'rpc_feed_pet',
      { p_pet_id: petId, p_recipe_id: recipeId, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    this.notifyPartnerStateChanged();
    return res;
  }

  async renamePet(
    _actor: PlayerId,
    petId: PetId,
    customName: string,
    memo: string,
    actionId: string,
    _nowMs: number
  ): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>(
      'rpc_rename_pet',
      { p_pet_id: petId, p_custom_name: customName, p_memo: memo, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    this.notifyPartnerStateChanged();
    return snap;
  }

  async cleanDust(_actor: PlayerId, dustId: string, actionId: string, _nowMs: number): Promise<CareActionResult> {
    const res = await this.callRpc<CareActionResult>(
      'rpc_clean_dust',
      { p_dust_id: dustId, p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.changed) this.notifyPartnerStateChanged();
    return res;
  }

  async waterHerbs(_actor: PlayerId, actionId: string, _nowMs: number): Promise<CareActionResult> {
    const res = await this.callRpc<CareActionResult>(
      'rpc_water_herbs',
      { p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.changed) this.notifyPartnerStateChanged();
    return res;
  }

  async harvestHerbs(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<{ snapshot: RoomSnapshot; harvested: boolean }> {
    const res = await this.callRpc<{ snapshot: RoomSnapshot; harvested: boolean }>(
      'rpc_harvest_herbs',
      { p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.harvested) this.notifyPartnerStateChanged();
    return res;
  }

  async triggerBothOnline(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<{ snapshot: RoomSnapshot; triggered: boolean; milestoneUnlocked: boolean }> {
    const res = await this.callRpc<{ snapshot: RoomSnapshot; triggered: boolean; milestoneUnlocked: boolean }>(
      'rpc_trigger_both_online',
      { p_action_id: actionId },
      { actionId, requiresV221: false }
    );
    if (res.triggered) this.notifyPartnerStateChanged();
    return res;
  }

  // === V2.1 Cards, Orders, Footprints, Stamps & Tutorial ===
  async setShareFootprints(_actor: PlayerId, enabled: boolean, _nowMs: number): Promise<RoomSnapshot> {
    const actionId = createActionId('share_fp');
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_set_share_footprints',
      { p_enabled: enabled, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    this.notifyPartnerStateChanged();
    return res.snapshot;
  }

  async setMapPlaques(_actor: PlayerId, enabled: boolean | null, _nowMs: number): Promise<RoomSnapshot> {
    const actionId = createActionId('map_plq');
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_set_map_plaques',
      { p_enabled: enabled, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    return res.snapshot;
  }

  async updateTutorial(
    _actor: PlayerId,
    patch: TutorialPatch,
    completedStep: number | null,
    actionId: string,
    _nowMs: number
  ): Promise<RoomSnapshot> {
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_update_tutorial',
      { p_patch: patch, p_completed_step: completedStep, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    return res.snapshot;
  }

  async grantTutorialKit(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<{ granted: boolean; snapshot: RoomSnapshot }> {
    const res = await this.callRpc<{ ok: boolean; granted: boolean; snapshot: RoomSnapshot }>(
      'rpc_grant_tutorial_kit',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.granted) this.notifyPartnerStateChanged();
    return { granted: res.granted, snapshot: res.snapshot };
  }

  async setDeferredNaming(
    _actor: PlayerId,
    petId: PetId,
    deferred: boolean,
    actionId: string,
    _nowMs: number
  ): Promise<RoomSnapshot> {
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_set_deferred_naming',
      { p_pet_id: petId, p_deferred: deferred, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    return res.snapshot;
  }

  async placeOrder(_actor: PlayerId, recipeId: RecipeId, actionId: string, _nowMs: number): Promise<RoomSnapshot> {
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_place_order',
      { p_recipe_id: recipeId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res.snapshot;
  }

  async withdrawOrder(_actor: PlayerId, actionId: string, _nowMs: number): Promise<RoomSnapshot> {
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_withdraw_order',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res.snapshot;
  }

  async exchangeLeftovers(
    _actor: PlayerId,
    ingredients: string[],
    actionId: string,
    _nowMs: number
  ): Promise<ExchangeResult> {
    const res = await this.callRpc<ExchangeResult>(
      'rpc_exchange_leftovers',
      { p_ingredients: ingredients, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async setTimelineStamp(
    _actor: PlayerId,
    cardKey: string,
    stampId: StampId,
    actionId: string,
    _nowMs: number
  ): Promise<SetTimelineStampResult> {
    const res = await this.callRpc<SetTimelineStampResult>(
      'rpc_set_timeline_stamp',
      { p_card_key: cardKey, p_stamp_id: stampId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async openPack(_actor: PlayerId, packId: string, actionId: string, _nowMs: number): Promise<OpenPackResult> {
    const res = await this.callRpc<OpenPackResult>(
      'rpc_open_pack',
      { p_pack_id: packId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async giftPack(
    _actor: PlayerId,
    packId: string,
    note: string,
    actionId: string,
    _nowMs: number
  ): Promise<GiftPackResult> {
    const res = await this.callRpc<GiftPackResult>(
      'rpc_gift_pack',
      { p_pack_id: packId, p_note: note, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async setCardReview(_actor: PlayerId, cardId: SeriesCardId, text: string, _nowMs: number): Promise<RoomSnapshot> {
    const actionId = createActionId('card_rev');
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_set_card_review',
      { p_card_id: cardId, p_text: text, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    this.notifyPartnerStateChanged();
    return res.snapshot;
  }

  // === V2.2 Home Goods ===
  async placeGood(
    _actor: PlayerId,
    slotId: RoomSlotId,
    goodId: PlaceableGoodId,
    expectedSlotVersion: number,
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<RoomSlotState>> {
    const res = await this.callRpc<GoodsActionResult<RoomSlotState>>(
      'rpc_place_good',
      {
        p_slot_id: slotId,
        p_good_id: goodId,
        p_expected_slot_version: expectedSlotVersion,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async storeGood(
    _actor: PlayerId,
    slotId: RoomSlotId,
    expectedSlotVersion: number,
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<RoomSlotState>> {
    const res = await this.callRpc<GoodsActionResult<RoomSlotState>>(
      'rpc_store_good',
      {
        p_slot_id: slotId,
        p_expected_slot_version: expectedSlotVersion,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async setMoonLampState(
    _actor: PlayerId,
    input: MoonLampUpdateInput,
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<{ memoryUnlocked: boolean }>> {
    const res = await this.callRpc<GoodsActionResult<{ memoryUnlocked: boolean }>>(
      'rpc_set_moon_lamp_state',
      {
        p_is_on: input.isOn ?? null,
        p_note: input.note ?? null,
        p_reply: input.reply ?? null,
        p_reply_stamp_id: input.replyStampId ?? null,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async sendMugDrink(
    _actor: PlayerId,
    drinkId: MugDrinkId,
    opts: { note?: string; festiveDishId?: string | null },
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<MugDrinkSlot>> {
    const res = await this.callRpc<GoodsActionResult<MugDrinkSlot>>(
      'rpc_send_mug_drink',
      {
        p_drink_id: drinkId,
        p_note: opts.note ?? null,
        p_festive_dish_id: opts.festiveDishId ?? null,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async claimMugDrink(
    _actor: PlayerId,
    replyStampId: StampId | null,
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<{ drinkId: MugDrinkId; from: PlayerId }>> {
    const res = await this.callRpc<GoodsActionResult<{ drinkId: MugDrinkId; from: PlayerId }>>(
      'rpc_claim_mug_drink',
      { p_reply_stamp_id: replyStampId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async shakeSnowGlobe(
    _actor: PlayerId,
    opts: { sendSnow?: boolean },
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<{ effectId: string | null }>> {
    const res = await this.callRpc<GoodsActionResult<{ effectId: string | null }>>(
      'rpc_shake_snow_globe',
      { p_send_snow: Boolean(opts.sendSnow), p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async hugGoldenPlush(
    _actor: PlayerId,
    preferredPetId: PetId | null,
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<{ attractedPetId: PetId | null }>> {
    const res = await this.callRpc<GoodsActionResult<{ attractedPetId: PetId | null }>>(
      'rpc_hug_golden_plush',
      { p_preferred_pet_id: preferredPetId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async bakeCookies(
    _actor: PlayerId,
    ingredients: string[],
    confirmOrderImpact: boolean,
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<{ count: number }>> {
    const res = await this.callRpc<GoodsActionResult<{ count: number }>>(
      'rpc_bake_cookies',
      {
        p_ingredients: ingredients,
        p_confirm_order_impact: confirmOrderImpact,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async takeCookie(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<GoodsActionResult<{ count: number }>> {
    const res = await this.callRpc<GoodsActionResult<{ count: number }>>(
      'rpc_take_cookie',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async toggleFairyLights(
    _actor: PlayerId,
    isOn: boolean,
    _nowMs: number
  ): Promise<GoodsActionResult<{ isOn: boolean }>> {
    const actionId = createActionId('fairy_tgl');
    const res = await this.callRpc<GoodsActionResult<{ isOn: boolean }>>(
      'rpc_toggle_fairy_lights',
      { p_is_on: isOn, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async updateVinylControls(
    _actor: PlayerId,
    patch: Partial<{
      vinylPlaying: boolean;
      ambientWind: number;
      ambientRain: number;
      audioMuted: boolean;
    }>,
    _nowMs: number
  ): Promise<GoodsActionResult> {
    const actionId = createActionId('vinyl_ctl');
    const res = await this.callRpc<GoodsActionResult>(
      'rpc_update_vinyl_controls',
      { p_patch: patch, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async toggleCorkboardPin(
    _actor: PlayerId,
    cardId: SeriesCardId,
    pinned: boolean,
    _nowMs: number
  ): Promise<GoodsActionResult<SeriesCardId[]>> {
    const actionId = createActionId('cork_pin');
    const res = await this.callRpc<GoodsActionResult<SeriesCardId[]>>(
      'rpc_toggle_corkboard_pin',
      { p_card_id: cardId, p_pinned: pinned, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  // === V2.2 Christmas Season (`christmas_01`) ===
  async startChristmasSeason(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<{ startedAt: number; endsAt: number; starsAwarded: number }>> {
    const res = await this.callRpc<
      ChristmasActionResult<{ startedAt: number; endsAt: number; starsAwarded: number }>
    >('rpc_start_christmas_season', { p_action_id: actionId }, { actionId, requiresV221: true });
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async joinChristmasSeason(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<{ starsAwarded: number }>> {
    const res = await this.callRpc<ChristmasActionResult<{ starsAwarded: number }>>(
      'rpc_join_christmas_season',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async setChristmasVisualEnabled(_actor: PlayerId, enabled: boolean, _nowMs: number): Promise<RoomSnapshot> {
    const actionId = createActionId('xmas_vis');
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_set_christmas_visual_enabled',
      { p_enabled: enabled, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    return res.snapshot;
  }

  async hangTreeStars(
    _actor: PlayerId,
    count: number | 'all',
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<{ hungNow: number; hungStars: number; stage: number }>> {
    const res = await this.callRpc<
      ChristmasActionResult<{ hungNow: number; hungStars: number; stage: number }>
    >(
      'rpc_hang_tree_stars',
      { p_count: count === 'all' ? -1 : count, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async lightChristmasTree(
    _actor: PlayerId,
    mode: TreeLightActionMode,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<{ lit: boolean; litTogether: boolean; stage: number }>> {
    // Server computes distinct-seat bothOnline presence itself; never send client bothOnline flag!
    const res = await this.callRpc<
      ChristmasActionResult<{ lit: boolean; litTogether: boolean; stage: number }>
    >('rpc_light_christmas_tree', { p_mode: mode, p_action_id: actionId }, { actionId, requiresV221: true });
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async replayTreeLight(_nowMs: number): Promise<RoomSnapshot> {
    const actionId = createActionId('tree_replay');
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_replay_tree_light',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    return res.snapshot;
  }

  async saveSecretGiftDraft(
    _actor: PlayerId,
    draft: Omit<SecretGiftDraft, 'updatedAt'> | null,
    _nowMs: number
  ): Promise<RoomSnapshot> {
    const actionId = createActionId('sgift_draft');
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_save_secret_gift_draft',
      { p_draft: draft, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    return res.snapshot;
  }

  async sendSecretGift(
    _actor: PlayerId,
    payload: { giftType: SecretGiftType; wrapId: GiftWrapId; note: string; confirmed: boolean },
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftPublicView>> {
    const res = await this.callRpc<ChristmasActionResult<SecretGiftPublicView>>(
      'rpc_send_secret_gift',
      {
        p_gift_type: payload.giftType,
        p_wrap_id: payload.wrapId,
        p_note: payload.note,
        p_confirmed: payload.confirmed,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async openSecretGift(
    _actor: PlayerId,
    giftId: string,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftRecord>> {
    const res = await this.callRpc<ChristmasActionResult<SecretGiftRecord>>(
      'rpc_open_secret_gift',
      { p_gift_id: giftId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async replyAndPlaceSecretGift(
    _actor: PlayerId,
    giftId: string,
    opts: { replyStampId?: FestiveStampId | null; replyNote?: string; place?: boolean },
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftRecord>> {
    const res = await this.callRpc<ChristmasActionResult<SecretGiftRecord>>(
      'rpc_reply_and_place_secret_gift',
      {
        p_gift_id: giftId,
        p_reply_stamp_id: opts.replyStampId ?? null,
        p_reply_note: opts.replyNote ?? null,
        p_place: opts.place ?? null,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async sendStockingItem(
    _actor: PlayerId,
    payload: SendStockingPayload,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>> {
    const res = await this.callRpc<ChristmasActionResult<StockingItem>>(
      'rpc_send_stocking_item',
      {
        p_payload_kind: payload.payloadKind,
        p_sample_kind: payload.sampleKind ?? null,
        p_ingredient_id: payload.ingredientId ?? null,
        p_festive_dish_id: payload.festiveDishId ?? null,
        p_message: payload.message ?? '',
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async claimStockingItem(
    _actor: PlayerId,
    itemId: string,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>> {
    const res = await this.callRpc<ChristmasActionResult<StockingItem>>(
      'rpc_claim_stocking_item',
      { p_item_id: itemId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async claimPetStockingEgg(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>> {
    const res = await this.callRpc<ChristmasActionResult<StockingItem>>(
      'rpc_claim_pet_stocking_egg',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async claimFestiveStarterPack(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>> {
    const res = await this.callRpc<ChristmasActionResult<{ stock: number }>>(
      'rpc_claim_festive_starter_pack',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async claimFestiveDailyPack(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>> {
    const res = await this.callRpc<ChristmasActionResult<{ stock: number }>>(
      'rpc_claim_festive_daily_pack',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async exchangeSurplusForFestiveMaterial(
    _actor: PlayerId,
    ingredients: string[],
    confirmOrderImpact: boolean,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>> {
    const res = await this.callRpc<ChristmasActionResult<{ stock: number }>>(
      'rpc_exchange_surplus_for_festive_material',
      {
        p_ingredients: ingredients,
        p_confirm_order_impact: confirmOrderImpact,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async cookFestiveDish(
    _actor: PlayerId,
    recipeId: Exclude<FestiveRecipeId, 'x06'>,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<FestiveDishInstance>> {
    const res = await this.callRpc<ChristmasActionResult<FestiveDishInstance>>(
      'rpc_cook_festive_dish',
      { p_recipe_id: recipeId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async consumeFestiveDish(
    _actor: PlayerId,
    dishId: string,
    mode: 'eat' | 'leave_for_partner',
    note: string,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<FestiveDishInstance>> {
    const res = await this.callRpc<ChristmasActionResult<FestiveDishInstance>>(
      'rpc_consume_festive_dish',
      { p_dish_id: dishId, p_mode: mode, p_note: note, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async prepareFestiveDinnerPart(
    _actor: PlayerId,
    part: 'main' | 'dessert_drink',
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<ChristmasEventState['dinner']>> {
    const res = await this.callRpc<ChristmasActionResult<ChristmasEventState['dinner']>>(
      'rpc_prepare_festive_dinner_part',
      { p_part: part, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async enjoyFestiveDinner(
    _actor: PlayerId,
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<{ completedBoth: boolean }>> {
    const res = await this.callRpc<ChristmasActionResult<{ completedBoth: boolean }>>(
      'rpc_enjoy_festive_dinner',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async stampMemory(
    _actor: PlayerId,
    memoryId: MemoryId,
    stampId: FestiveStampId,
    _nowMs: number
  ): Promise<ChristmasActionResult> {
    const actionId = createActionId('mem_stamp');
    const res = await this.callRpc<ChristmasActionResult>(
      'rpc_stamp_memory',
      { p_memory_id: memoryId, p_stamp_id: stampId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async sendWeatherEffect(
    _actor: PlayerId,
    kind: 'snow' | 'jacaranda_petals',
    source: 'globe' | 'drink' | 'festival_hub',
    actionId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<WeatherEffectRecord>> {
    const res = await this.callRpc<ChristmasActionResult<WeatherEffectRecord>>(
      'rpc_send_weather_effect',
      { p_kind: kind, p_source: source, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async consumeWeatherEffect(
    _actor: PlayerId,
    effectId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<WeatherEffectRecord>> {
    const actionId = createActionId('wx_consume');
    const res = await this.callRpc<ChristmasActionResult<WeatherEffectRecord>>(
      'rpc_consume_weather_effect',
      { p_effect_id: effectId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async replayWeatherEffect(
    effectId: string,
    _nowMs: number
  ): Promise<ChristmasActionResult<WeatherEffectRecord>> {
    const actionId = createActionId('wx_replay');
    return this.callRpc<ChristmasActionResult<WeatherEffectRecord>>(
      'rpc_replay_weather_effect',
      { p_effect_id: effectId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
  }

  // === V2.2 Scheme B Catch Game (with Edge Function replay verification) ===
  async startCatchRun(
    challengeId: string | null,
    actionId: string,
    _nowMs: number
  ): Promise<VerifiedCatchRunStart> {
    return this.callRpc<VerifiedCatchRunStart>(
      'rpc_start_catch_run',
      { p_challenge_id: challengeId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
  }

  private async submitCatchViaVerifierOrUnverified(
    run: CatchRunSubmission
  ): Promise<VerifyCatchRunHttpResponse | null> {
    const replayInputs = run.compactReplay ?? run.inputEvents ?? run.inputLog;
    if (!replayInputs || !this.capabilities?.catchVerifierEnabled) {
      return null;
    }

    this.assertConfigured();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.emitStatus({ cloudState: 'offline', errorCode: 'OFFLINE' });
      throw new CloudSyncError('OFFLINE', 'Cannot verify catch run while offline');
    }

    const supabase = getSupabaseClient();
    this.pendingWrites += 1;
    this.emitStatus({ cloudState: 'syncing', pendingWrites: this.pendingWrites });
    try {
      const headers: Record<string, string> = {};
      if (this.boundInfo.deviceId) {
        headers['x-device-id'] = this.boundInfo.deviceId;
      }
      const { data, error } = await supabase.functions.invoke<VerifyCatchRunHttpResponse>(
        V221_CATCH_VERIFY_FUNCTION,
        {
          headers,
          body: {
            runId: run.runId,
            initialSockX: run.initialSockX,
            claimed: {
              score: run.score,
              maxCombo: run.maxCombo,
              caughtCount: run.caughtCount ?? 0,
              missedCount: run.missedCount ?? 0,
            },
            replayInputs,
          },
        }
      );
      if (error) {
        const rejected = await parseVerifyCatchInvokeError(error, run.runId);
        if (rejected) {
          return rejected;
        }
        throw classifyRpcError(error as PostgrestLikeError, typeof navigator !== 'undefined' && !navigator.onLine);
      }
      return data ?? { ok: false, authorityStatus: 'rejected', errorCode: 'EMPTY_RESPONSE' };
    } finally {
      this.pendingWrites = Math.max(0, this.pendingWrites - 1);
      this.emitStatus({
        cloudState: this.pendingWrites > 0 ? 'syncing' : this.supportsV221 ? 'connected' : 'backend_outdated',
        pendingWrites: this.pendingWrites,
      });
    }
  }

  async recordCatchRun(
    _actor: PlayerId,
    run: CatchRunSubmission,
    actionId: string,
    nowMs: number
  ): Promise<CatchRunSubmitResult> {
    const verified = await this.submitCatchViaVerifierOrUnverified(run);
    if (verified) {
      if (!verified.ok || verified.authorityStatus !== 'verified' || !verified.verifiedRun) {
        return {
          ok: false,
          snapshot: this.cachedSnapshot!,
          errorKey: 'error.catchInvalidRun',
        };
      }
      const freshSnap = await this.loadSnapshot(nowMs);
      this.notifyPartnerStateChanged();
      return {
        ok: true,
        snapshot: freshSnap,
        data: {
          record: {
            runId: run.runId,
            seed: verified.verifiedRun.seed,
            rulesVersion: verified.verifiedRun.rulesVersion,
            score: verified.verifiedRun.score,
            maxCombo: verified.verifiedRun.maxCombo,
            caughtCount: verified.verifiedRun.caughtCount,
            missedCount: verified.verifiedRun.missedCount,
            durationMs: verified.verifiedRun.durationMs,
            finishedAt: run.finishedAt,
            playerSeat: run.playerSeat,
            challengeId: run.challengeId ?? null,
            starAwarded: Boolean(verified.starAwarded),
          },
          starAwarded: Boolean(verified.starAwarded),
          familyUnlocked: Boolean(verified.familyUnlocked),
          authorityStatus: 'verified',
        },
      };
    }

    // Fallback when Edge verifier disabled or replay absent: server forces unverified & ZERO rewards!
    const replayInputs = run.compactReplay ?? run.inputEvents ?? run.inputLog ?? null;
    const res = await this.callRpc<CatchRunSubmitResult>(
      'rpc_submit_catch_run',
      {
        p_run_id: run.runId,
        p_score: run.score,
        p_max_combo: run.maxCombo,
        p_caught_count: run.caughtCount ?? 0,
        p_missed_count: run.missedCount ?? 0,
        p_replay_inputs: replayInputs,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.data) {
      res.data.authorityStatus = 'unverified';
      res.data.starAwarded = false;
      res.data.familyUnlocked = false;
    }
    return res;
  }

  async createCatchChallenge(
    _actor: PlayerId,
    runId: string,
    actionId: string,
    _nowMs: number
  ): Promise<CatchActionResult<CatchChallenge>> {
    const res = await this.callRpc<CatchActionResult<CatchChallenge>>(
      'rpc_create_catch_challenge',
      { p_run_id: runId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async respondCatchChallenge(
    _actor: PlayerId,
    challengeId: string,
    run: CatchRunSubmission,
    actionId: string,
    nowMs: number
  ): Promise<CatchChallengeRespondResult> {
    const verified = await this.submitCatchViaVerifierOrUnverified(run);
    if (verified) {
      if (!verified.ok || verified.authorityStatus !== 'verified' || !verified.verifiedRun) {
        return {
          ok: false,
          snapshot: this.cachedSnapshot!,
          errorKey: 'error.catchInvalidRun',
        };
      }
      const freshSnap = await this.loadSnapshot(nowMs);
      const challenge = freshSnap.catchGame?.challenges.find((c) => c.id === challengeId);
      if (!challenge || !challenge.response) {
        return {
          ok: false,
          snapshot: freshSnap,
          errorKey: 'error.catchChallengeNotFound',
        };
      }
      this.notifyPartnerStateChanged();
      return {
        ok: true,
        snapshot: freshSnap,
        data: {
          challenge,
          response: challenge.response,
          alreadyDone: false,
          authorityStatus: 'verified',
        },
      };
    }

    const replayInputs = run.compactReplay ?? run.inputEvents ?? run.inputLog ?? null;
    const res = await this.callRpc<CatchChallengeRespondResult>(
      'rpc_submit_catch_run',
      {
        p_run_id: run.runId,
        p_score: run.score,
        p_max_combo: run.maxCombo,
        p_caught_count: run.caughtCount ?? 0,
        p_missed_count: run.missedCount ?? 0,
        p_replay_inputs: replayInputs,
        p_action_id: actionId,
      },
      { actionId, requiresV221: true }
    );
    if (res.data) res.data.authorityStatus = 'unverified';
    return res;
  }

  async stampCatchChallenge(
    _actor: PlayerId,
    challengeId: string,
    stampId: FestiveStampId,
    _nowMs: number
  ): Promise<CatchActionResult> {
    const actionId = createActionId('chl_stamp');
    const res = await this.callRpc<CatchActionResult>(
      'rpc_stamp_catch_challenge',
      { p_challenge_id: challengeId, p_stamp_id: stampId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  // === V2.2.1 Warm Slow-Care Pet Pacing ===
  async claimStarterNaming(_actor: PlayerId, actionId: string, _nowMs: number): Promise<RoomSnapshot> {
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_claim_starter_naming',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    this.notifyPartnerStateChanged();
    return res.snapshot;
  }

  async syncPetPacing(_nowMs: number): Promise<RoomSnapshot> {
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_sync_pet_pacing',
      undefined,
      { isWrite: false, requiresV221: true }
    );
    return res.snapshot;
  }

  async interactVisitor(
    _actor: PlayerId,
    expectedPetId: PetId,
    kind: VisitorInteractionKind,
    actionId: string,
    _nowMs: number
  ): Promise<VisitorInteractResult> {
    const res = await this.callRpc<VisitorInteractResult>(
      'rpc_interact_visitor',
      { p_expected_pet_id: expectedPetId, p_kind: kind, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async welcomeVisitorPet(
    _actor: PlayerId,
    expectedPetId: PetId,
    actionId: string,
    _nowMs: number
  ): Promise<WelcomeVisitorResult> {
    const res = await this.callRpc<WelcomeVisitorResult>(
      'rpc_welcome_visitor_pet',
      { p_expected_pet_id: expectedPetId, p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async acknowledgePetMilestones(actionId: string, _nowMs: number): Promise<RoomSnapshot> {
    const res = await this.callRpc<{ ok: boolean; snapshot: RoomSnapshot }>(
      'rpc_acknowledge_pet_milestones',
      { p_action_id: actionId },
      { actionId, requiresV221: true }
    );
    return res.snapshot;
  }

  /** Cloud never silently imports local IndexedDB snapshots. */
  async importMigratedCopy(_rawSnapshot: unknown, _nowMs: number): Promise<MigrationImportResult> {
    return {
      ok: false,
      report: {
        fromSchemaVersion: 2,
        toSchemaVersion: 4,
        mappedCards: 0,
        mappedPacks: 0,
        mappedEvents: 0,
        mappedFootprints: 0,
        removedWornAccessories: 0,
        warnings: [],
        conflicts: ['Local copy import is disabled in cloud mode'],
      },
      errorKey: 'error.cloudV22Unsupported',
    };
  }

  announcePresence(actor: PlayerId | null): void {
    if (!this.channel) return;
    if (!actor) {
      void this.channel.untrack();
    } else {
      void this.channel.track({
        seat: actor,
        deviceId: this.boundInfo.deviceId ?? 'web',
        onlineAt: Date.now(),
      });
    }
  }

  subscribe(
    onSnapshot: (snapshot: RoomSnapshot) => void,
    onPresence: (presence: PresenceSnapshot) => void,
    currentActor: () => PlayerId | null,
    onStatus?: (event: CloudSyncStatusEvent) => void
  ): () => void {
    this.currentActorFn = currentActor;
    this.snapshotCallbacks.add(onSnapshot);
    this.presenceCallbacks.add(onPresence);
    if (onStatus) this.statusCallbacks.add(onStatus);

    const roomId = this.boundInfo.roomId;
    if (!roomId || !getSupabaseConfigStatus().configured) {
      return () => {
        this.snapshotCallbacks.delete(onSnapshot);
        this.presenceCallbacks.delete(onPresence);
        if (onStatus) this.statusCallbacks.delete(onStatus);
      };
    }

    const supabase = getSupabaseClient();
    const topic = `room:${roomId}`;
    let closed = false;
    let refreshTimer: number | null = null;

    const scheduleRefresh = (recheckCaps = false) => {
      if (closed || refreshTimer !== null) return;
      refreshTimer = window.setTimeout(async () => {
        refreshTimer = null;
        if (closed) return;
        try {
          if (recheckCaps) {
            await this.getBackendCapabilities();
          }
          const fresh = await this.loadSnapshot(Date.now());
          for (const cb of this.snapshotCallbacks) cb(fresh);
        } catch (err) {
          if (err instanceof CloudSyncError && err.code === 'AUTH_EXPIRED') {
            this.authExpired = true;
            this.emitStatus({ cloudState: 'auth_expired', errorCode: 'AUTH_EXPIRED' });
          } else if (err instanceof CloudSyncError && err.code === 'OFFLINE') {
            this.emitStatus({ cloudState: 'offline', errorCode: 'OFFLINE' });
          } else if (err instanceof CloudSyncError && err.code === 'SERVICE_UNAVAILABLE') {
            this.emitStatus({ cloudState: 'service_unavailable', errorCode: 'SERVICE_UNAVAILABLE' });
          }
        }
      }, 220);
    };

    const emitPresenceFromState = () => {
      if (!this.channel) return;
      const state = this.channel.presenceState<{ seat?: PlayerId; deviceId?: string }>();
      let cnOnline = false;
      let clOnline = false;
      for (const entries of Object.values(state)) {
        for (const item of entries) {
          if (item.seat === 'cn') cnOnline = true;
          if (item.seat === 'cl') clOnline = true;
        }
      }
      // Strictly checks BOTH distinct seats ('cn' AND 'cl') — 2 devices of same seat NEVER trigger bothOnline!
      const payload: PresenceSnapshot = {
        cnOnline,
        clOnline,
        bothOnline: cnOnline && clOnline,
      };
      for (const cb of this.presenceCallbacks) cb(payload);
    };

    const setupChannel = async () => {
      try {
        await supabase.realtime.setAuth();
      } catch {
        if (!closed) {
          this.emitStatus({ cloudState: 'reconnecting' });
        }
        return;
      }
      if (closed) return;

      if (this.channel) {
        await supabase.removeChannel(this.channel);
      }

      const ch = supabase
        .channel(topic, {
          config: {
            private: true,
            presence: {
              key: this.boundInfo.deviceId || `dev_${Math.random().toString(36).slice(2, 8)}`,
            },
          },
        })
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'rooms',
            filter: `id=eq.${roomId}`,
          },
          () => {
            scheduleRefresh(false);
          }
        )
        .on('broadcast', { event: 'state_changed' }, (msg) => {
          const payload = msg.payload as Partial<RealtimeStateChangedPayload> | undefined;
          if (typeof payload?.version === 'number' && payload.version <= this.lastKnownVersion) {
            return; // Ignore older/already-applied broadcast trigger.
          }
          scheduleRefresh(false);
        })
        .on('presence', { event: 'sync' }, emitPresenceFromState)
        .on('presence', { event: 'join' }, emitPresenceFromState)
        .on('presence', { event: 'leave' }, emitPresenceFromState);

      this.channel = ch;
      ch.subscribe(async (status) => {
        if (closed) return;
        if (status === 'SUBSCRIBED') {
          this.emitStatus({
            cloudState: this.capabilitiesChecked && !this.supportsV221 ? 'backend_outdated' : 'connected',
            errorCode: this.capabilitiesChecked && !this.supportsV221 ? 'BACKEND_OUTDATED' : null,
          });
          const seat = this.currentActorFn();
          if (seat && document.visibilityState === 'visible') {
            await ch.track({
              seat,
              deviceId: this.boundInfo.deviceId ?? 'web',
              onlineAt: Date.now(),
            });
          }
        } else if (status === 'TIMED_OUT' || status === 'CHANNEL_ERROR' || status === 'CLOSED') {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            this.emitStatus({ cloudState: 'offline', errorCode: 'OFFLINE' });
          } else {
            this.emitStatus({ cloudState: 'reconnecting' });
          }
        }
      });
    };

    void setupChannel();

    const onVisibility = () => {
      if (!this.channel) return;
      const seat = this.currentActorFn();
      if (document.visibilityState === 'visible') {
        if (seat) {
          void this.channel.track({
            seat,
            deviceId: this.boundInfo.deviceId ?? 'web',
            onlineAt: Date.now(),
          });
        }
        scheduleRefresh(false);
      } else {
        void this.channel.untrack();
      }
    };

    const onOnline = () => {
      this.emitStatus({ cloudState: 'reconnecting' });
      void setupChannel();
      scheduleRefresh(true);
    };

    const onOffline = () => {
      this.emitStatus({ cloudState: 'offline', errorCode: 'OFFLINE' });
    };

    const onUnload = () => {
      if (this.channel) {
        void this.channel.untrack();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      closed = true;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeunload', onUnload);
      this.snapshotCallbacks.delete(onSnapshot);
      this.presenceCallbacks.delete(onPresence);
      if (onStatus) this.statusCallbacks.delete(onStatus);
      if (this.channel) {
        const toRemove = this.channel;
        this.channel = null;
        void toRemove.untrack().finally(() => {
          void supabase.removeChannel(toRemove);
        });
      }
    };
  }
}
