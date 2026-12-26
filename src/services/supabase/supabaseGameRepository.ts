import { openDB, type IDBPDatabase } from 'idb';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type {
  NoteType,
  PetId,
  PlayerId,
  RecipeId,
  RoomSnapshot,
  StampId,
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
import type {
  BoundSeatInfo,
  GameRepository,
  InvitePreview,
  PresenceSnapshot,
} from '@/services/repositories/gameRepository';
import { getSupabaseClient } from '@/services/supabase/supabaseClient';
import { migrateSnapshot } from '@/game/world/migrateSnapshot';

// Strictly isolated read-only offline cache DB (NEVER shares store with LocalGameRepository!)
const CLOUD_CACHE_DB = 'shared-home-cloud-cache-v1';
const CLOUD_CACHE_STORE = 'snapshots';
const CLOUD_CACHE_KEY = 'latest-verified';

export class CloudSyncError extends Error {
  readonly code: 'OFFLINE' | 'UNAUTHORIZED' | 'RPC_ERROR';
  constructor(code: 'OFFLINE' | 'UNAUTHORIZED' | 'RPC_ERROR', message: string) {
    super(message);
    this.name = 'CloudSyncError';
    this.code = code;
  }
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

export class SupabaseGameRepository implements GameRepository {
  readonly mode = 'supabase' as const;
  readonly supportsV2 = false;
  readonly supportsV22 = false;
  readonly supportsV221 = false;
  private cacheDbPromise: Promise<IDBPDatabase | null> | null = null;
  private cachedSnapshot: RoomSnapshot | null = null;
  private boundInfo: BoundSeatInfo = { bound: false };
  private channel: RealtimeChannel | null = null;
  private snapshotCallbacks = new Set<(s: RoomSnapshot) => void>();
  private presenceCallbacks = new Set<(p: PresenceSnapshot) => void>();
  private currentActorFn: () => PlayerId | null = () => this.boundInfo.playerId ?? null;
  private lastKnownVersion = 0;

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
    this.cachedSnapshot = snapshot;
    this.lastKnownVersion = Math.max(this.lastKnownVersion, snapshot.stateVersion);
    const db = await this.getCacheDb();
    if (db) {
      try {
        await db.put(CLOUD_CACHE_STORE, snapshot, CLOUD_CACHE_KEY);
      } catch {
        // Ignore cache write errors
      }
    }
  }

  private async readOfflineCache(): Promise<RoomSnapshot | null> {
    if (this.cachedSnapshot) return this.cachedSnapshot;
    const db = await this.getCacheDb();
    if (db) {
      try {
        const val = (await db.get(CLOUD_CACHE_STORE, CLOUD_CACHE_KEY)) as RoomSnapshot | undefined;
        if (val) {
          this.cachedSnapshot = val;
          return val;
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
    const db = await this.getCacheDb();
    if (db) {
      try {
        await db.delete(CLOUD_CACHE_STORE, CLOUD_CACHE_KEY);
      } catch {
        // Ignore
      }
    }
  }

  async ensureAnonymousSession(): Promise<void> {
    const supabase = getSupabaseClient();
    const { data } = await supabase.auth.getSession();
    if (data.session) return;

    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      throw new CloudSyncError('UNAUTHORIZED', `Anonymous sign-in failed: ${error.message}`);
    }
  }

  async getBoundSeat(): Promise<BoundSeatInfo> {
    const supabase = getSupabaseClient();
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      this.boundInfo = { bound: false };
      return this.boundInfo;
    }

    const { data, error } = await supabase.rpc('get_my_seat');
    if (error) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new CloudSyncError('OFFLINE', 'Offline while checking bound seat');
      }
      this.boundInfo = { bound: false };
      return this.boundInfo;
    }

    const res = data as BoundSeatInfo;
    this.boundInfo = res?.bound ? res : { bound: false };
    return this.boundInfo;
  }

  async previewInvite(token: string): Promise<InvitePreview> {
    await this.ensureAnonymousSession();
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('preview_invite', { p_token: token });
    if (error) {
      return { valid: false, reason: error.message };
    }
    return data as InvitePreview;
  }

  async redeemInvite(token: string): Promise<{ ok: boolean; playerId?: PlayerId; roomId?: string; reason?: string }> {
    await this.ensureAnonymousSession();
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc('redeem_invite', {
      p_token: token,
      p_device_label: getDeviceLabel(),
    });
    if (error) {
      return { ok: false, reason: error.message };
    }
    const res = data as { ok: boolean; playerId?: PlayerId; roomId?: string; deviceId?: string; reason?: string };
    if (res.ok && res.playerId && res.roomId) {
      this.boundInfo = {
        bound: true,
        roomId: res.roomId,
        playerId: res.playerId,
        deviceId: res.deviceId,
      };
    }
    return res;
  }

  async unbindCurrentDevice(): Promise<void> {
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
    this.boundInfo = { bound: false };
  }

  private async callRpc<T>(fnName: string, params?: Record<string, unknown>, isWrite: boolean = true): Promise<T> {
    if (isWrite && typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new CloudSyncError('OFFLINE', 'Cannot perform shared write while offline');
    }
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.rpc(fnName, params);
    if (error) {
      const msg = error.message || 'RPC error';
      if (msg.includes('DEVICE_NOT_BOUND_OR_REVOKED') || msg.includes('AUTH_REQUIRED')) {
        throw new CloudSyncError('UNAUTHORIZED', msg);
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new CloudSyncError('OFFLINE', msg);
      }
      throw new CloudSyncError('RPC_ERROR', msg);
    }
    return this.normalizeCloudPayload(data as T);
  }

  /** Keeps the preserved V1 Supabase path safe for V2-aware UI reads without writing V2 data to cloud. */
  private normalizeCloudPayload<T>(payload: T): T {
    if (!payload || typeof payload !== 'object') return payload;
    const now = Date.now();
    const obj = payload as unknown as { snapshot?: Partial<RoomSnapshot>; roomId?: string; inventory?: unknown };
    if (obj.snapshot && typeof obj.snapshot === 'object') {
      obj.snapshot = migrateSnapshot(obj.snapshot, now, { seedV2Content: false });
      return payload;
    }
    if (obj.roomId && obj.inventory) {
      return migrateSnapshot(obj as Partial<RoomSnapshot>, now, { seedV2Content: false }) as T;
    }
    return payload;
  }

  private notifyPartnerStateChanged(): void {
    if (!this.channel) return;
    void this.channel.send({
      type: 'broadcast',
      event: 'state_changed',
      payload: { version: this.lastKnownVersion, ts: Date.now() },
    });
  }

  async loadSnapshot(_nowMs: number): Promise<RoomSnapshot> {
    try {
      const snap = await this.callRpc<RoomSnapshot>('get_room_snapshot', undefined, false);
      await this.writeOfflineCache(snap);
      return snap;
    } catch (err) {
      // Allow read-only cached view ONLY when genuinely offline (never hide auth revocation!)
      if (err instanceof CloudSyncError && err.code === 'UNAUTHORIZED') {
        throw err;
      }
      const cached = await this.readOfflineCache();
      if (cached) {
        return this.normalizeCloudPayload(cached);
      }
      throw err;
    }
  }

  async syncTime(nowMs: number): Promise<RoomSnapshot> {
    return this.loadSnapshot(nowMs);
  }

  async recordEnterHome(_actor: PlayerId, _nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>('rpc_record_enter_home', undefined, false);
    await this.writeOfflineCache(snap);
    return snap;
  }

  async markEventsRead(_actor: PlayerId, lastEventId: string, _nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>('rpc_mark_events_read', { p_last_event_id: lastEventId });
    await this.writeOfflineCache(snap);
    return snap;
  }

  async claimBasket(_actor: PlayerId, basketId: string, actionId: string, _nowMs: number): Promise<ClaimBasketResult> {
    const res = await this.callRpc<ClaimBasketResult>('rpc_claim_basket', {
      p_basket_id: basketId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
    if (res.claimed) this.notifyPartnerStateChanged();
    return res;
  }

  async cookDish(_actor: PlayerId, recipeId: RecipeId, actionId: string, _nowMs: number): Promise<CookDishResult> {
    const res = await this.callRpc<CookDishResult>('rpc_cook_dish', {
      p_recipe_id: recipeId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async placeAttractingDish(_actor: PlayerId, recipeId: RecipeId, _nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>('rpc_place_attracting_dish', { p_recipe_id: recipeId });
    await this.writeOfflineCache(snap);
    this.notifyPartnerStateChanged();
    return snap;
  }

  async startRelay(_actor: PlayerId, recipeId: RecipeId, actionId: string, _nowMs: number): Promise<StartRelayResult> {
    const res = await this.callRpc<StartRelayResult>('rpc_start_relay', {
      p_recipe_id: recipeId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async collectRelay(_actor: PlayerId, actionId: string, _nowMs: number): Promise<CollectRelayResult> {
    const res = await this.callRpc<CollectRelayResult>('rpc_collect_relay', {
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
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
    const res = await this.callRpc<LeaveMealResult>('rpc_leave_meal', {
      p_recipe_id: recipeId,
      p_message: message,
      p_stamp_id: stampId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async claimMeal(
    _actor: PlayerId,
    replyStampId: StampId | null,
    actionId: string,
    _nowMs: number
  ): Promise<ClaimMealResult> {
    const res = await this.callRpc<ClaimMealResult>('rpc_claim_meal', {
      p_reply_stamp_id: replyStampId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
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
    const res = await this.callRpc<PostNoteResult>('rpc_post_note', {
      p_type: type,
      p_content: content,
      p_stamp_id: stampId,
      p_pet_id: petId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
    if (res.ok) this.notifyPartnerStateChanged();
    return res;
  }

  async replyRescueStamp(_actor: PlayerId, stampId: StampId, actionId: string, _nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>('rpc_reply_rescue_stamp', {
      p_stamp_id: stampId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(snap);
    this.notifyPartnerStateChanged();
    return snap;
  }

  async markNoteRead(noteId: string, _nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.callRpc<RoomSnapshot>('rpc_mark_note_read', { p_note_id: noteId });
    await this.writeOfflineCache(snap);
    return snap;
  }

  async patPet(_actor: PlayerId, petId: PetId, actionId: string, _nowMs: number): Promise<PatPetResult> {
    const res = await this.callRpc<PatPetResult>('rpc_pat_pet', {
      p_pet_id: petId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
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
    const res = await this.callRpc<FeedPetResult>('rpc_feed_pet', {
      p_pet_id: petId,
      p_recipe_id: recipeId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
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
    const snap = await this.callRpc<RoomSnapshot>('rpc_rename_pet', {
      p_pet_id: petId,
      p_custom_name: customName,
      p_memo: memo,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(snap);
    this.notifyPartnerStateChanged();
    return snap;
  }

  async cleanDust(_actor: PlayerId, dustId: string, actionId: string, _nowMs: number): Promise<CareActionResult> {
    const res = await this.callRpc<CareActionResult>('rpc_clean_dust', {
      p_dust_id: dustId,
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
    if (res.changed) this.notifyPartnerStateChanged();
    return res;
  }

  async waterHerbs(_actor: PlayerId, actionId: string, _nowMs: number): Promise<CareActionResult> {
    const res = await this.callRpc<CareActionResult>('rpc_water_herbs', {
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
    if (res.changed) this.notifyPartnerStateChanged();
    return res;
  }

  async harvestHerbs(_actor: PlayerId, actionId: string, _nowMs: number): Promise<{ snapshot: RoomSnapshot; harvested: boolean }> {
    const res = await this.callRpc<{ snapshot: RoomSnapshot; harvested: boolean }>('rpc_harvest_herbs', {
      p_action_id: actionId,
    });
    await this.writeOfflineCache(res.snapshot);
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
      { p_action_id: actionId }
    );
    await this.writeOfflineCache(res.snapshot);
    if (res.triggered) this.notifyPartnerStateChanged();
    return res;
  }

  /** V2.2 is strictly local-only in this release; cloud never fakes V2.2 write success. */
  async importMigratedCopy(_rawSnapshot: unknown, _nowMs: number) {
    return {
      ok: false,
      report: {
        fromSchemaVersion: 2,
        toSchemaVersion: 3,
        mappedCards: 0,
        mappedPacks: 0,
        mappedEvents: 0,
        mappedFootprints: 0,
        removedWornAccessories: 0,
        warnings: [],
        conflicts: ['V2.2 cloud backend is not enabled in this local release'],
      },
      errorKey: 'error.cloudV22Unsupported' as const,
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
    currentActor: () => PlayerId | null
  ): () => void {
    this.currentActorFn = currentActor;
    this.snapshotCallbacks.add(onSnapshot);
    this.presenceCallbacks.add(onPresence);

    const roomId = this.boundInfo.roomId;
    if (!roomId) {
      return () => {
        this.snapshotCallbacks.delete(onSnapshot);
        this.presenceCallbacks.delete(onPresence);
      };
    }

    const supabase = getSupabaseClient();
    const topic = `room:${roomId}`;
    let closed = false;
    let refreshTimer: number | null = null;

    const scheduleRefresh = () => {
      if (closed || refreshTimer !== null) return;
      refreshTimer = window.setTimeout(async () => {
        refreshTimer = null;
        if (closed) return;
        try {
          const fresh = await this.loadSnapshot(Date.now());
          for (const cb of this.snapshotCallbacks) cb(fresh);
        } catch {
          // Will reconcile on next online event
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
      await supabase.realtime.setAuth();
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
            scheduleRefresh();
          }
        )
        .on('broadcast', { event: 'state_changed' }, () => {
          scheduleRefresh();
        })
        .on('presence', { event: 'sync' }, emitPresenceFromState)
        .on('presence', { event: 'join' }, emitPresenceFromState)
        .on('presence', { event: 'leave' }, emitPresenceFromState);

      this.channel = ch;
      ch.subscribe(async (status) => {
        if (closed) return;
        if (status === 'SUBSCRIBED') {
          const seat = this.currentActorFn();
          if (seat && document.visibilityState === 'visible') {
            await ch.track({
              seat,
              deviceId: this.boundInfo.deviceId ?? 'web',
              onlineAt: Date.now(),
            });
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
        scheduleRefresh();
      } else {
        void this.channel.untrack();
      }
    };

    const onOnline = () => {
      void setupChannel();
      scheduleRefresh();
    };

    const onUnload = () => {
      if (this.channel) {
        void this.channel.untrack();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      closed = true;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('beforeunload', onUnload);
      this.snapshotCallbacks.delete(onSnapshot);
      this.presenceCallbacks.delete(onPresence);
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
