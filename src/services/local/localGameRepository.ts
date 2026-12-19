import { openDB, type IDBPDatabase } from 'idb';
import type {
  NoteType,
  PetId,
  PlayerId,
  RecipeId,
  RoomSnapshot,
  StampId,
} from '@/types/game';
import {
  cloneSnapshot,
  createInitialRoomSnapshot,
} from '@/game/world/initialState';
import { claimMorningBasket } from '@/game/baskets/basketEngine';
import {
  collectRelayCooking,
  cookStandardDish,
  placeAttractingDish as applyPlaceAttractingDish,
  startRelayCooking,
} from '@/game/cooking/cookingEngine';
import {
  feedPetWithDish,
  patPet as applyPatPet,
  renameAndMemoPet,
} from '@/game/pets/petEngine';
import {
  claimPartnerMeal,
  leaveMealForPartner,
  markNoteRead as applyMarkNoteRead,
  postRoomNote,
  replyStampToRescueNote,
} from '@/game/notes/notesEngine';
import {
  checkRescueAfterRecall,
  cleanDustBunny,
  harvestKitchenHerbs,
  recordBothOnlineEasterEgg,
  syncWorldForTime,
  waterKitchenHerbs,
} from '@/game/care/careEngine';
import type { GameRepository, PresenceSnapshot } from '@/services/repositories/gameRepository';

const DB_NAME = 'shared-home-local-db';
const DB_VERSION = 1;
const STORE_NAME = 'rooms';
const SNAPSHOT_KEY = 'primary-1f';
const CHANNEL_NAME = 'shared-home-local-sync-v1';

interface SyncBroadcastMessage {
  kind: 'snapshot' | 'presence_ping' | 'presence_pong' | 'presence_leave';
  senderTabId: string;
  snapshot?: RoomSnapshot;
  playerId?: PlayerId | null;
  ts?: number;
}

export class LocalGameRepository implements GameRepository {
  readonly mode = 'local' as const;
  private db: IDBPDatabase | null = null;
  private dbPromise: Promise<IDBPDatabase | null> | null = null;
  private dbOpenedCleanly = false;
  private dbPendingWrite: RoomSnapshot | null = null;
  private memoryFallback: RoomSnapshot | null = null;
  private channel: BroadcastChannel | null = null;
  private readonly tabId = `tab_${Math.random().toString(36).slice(2, 10)}`;
  private remotePeers = new Map<string, { playerId: PlayerId; lastSeen: number }>();
  private currentActorFn: () => PlayerId | null = () => null;
  private presenceListeners = new Set<(p: PresenceSnapshot) => void>();
  private snapshotListeners = new Set<(s: RoomSnapshot) => void>();

  private ensureDbOpening(): Promise<IDBPDatabase | null> {
    if (this.db) return Promise.resolve(this.db);
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (!this.dbPromise) {
      this.dbPromise = openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        },
      })
        .then(async (opened) => {
          this.db = opened;
          this.dbOpenedCleanly = true;
          // If a user action wrote before IDB finished opening, flush it;
          // otherwise if IDB already has a saved room, hydrate late without overwriting it!
          try {
            if (this.dbPendingWrite) {
              const toFlush = this.dbPendingWrite;
              this.dbPendingWrite = null;
              await opened.put(STORE_NAME, toFlush, SNAPSHOT_KEY);
            } else {
              const existing = (await opened.get(STORE_NAME, SNAPSHOT_KEY)) as RoomSnapshot | undefined;
              if (existing && (!this.memoryFallback || existing.stateVersion > this.memoryFallback.stateVersion)) {
                this.memoryFallback = existing;
                for (const cb of this.snapshotListeners) cb(existing);
              }
            }
          } catch {
            // Ignore late hydration errors
          }
          return opened;
        })
        .catch(() => null);
    }
    return this.dbPromise;
  }

  private async getDb(timeoutMs: number = 2000): Promise<IDBPDatabase | null> {
    if (this.db) return this.db;
    const p = this.ensureDbOpening();
    try {
      const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
      return await Promise.race([p, timeout]);
    } catch {
      return null;
    }
  }

  private async readStored(): Promise<RoomSnapshot | null> {
    if (this.memoryFallback) return this.memoryFallback;
    const db = await this.getDb(2000);
    if (db) {
      try {
        const val = (await db.get(STORE_NAME, SNAPSHOT_KEY)) as RoomSnapshot | undefined;
        if (val) {
          this.memoryFallback = val;
          return val;
        }
      } catch {
        // Ignore IDB read error in restricted storage environments
      }
    }
    return this.memoryFallback;
  }

  private async writeStored(
    snapshot: RoomSnapshot,
    broadcast: boolean = true,
    isUserMutation: boolean = true
  ): Promise<RoomSnapshot> {
    this.memoryFallback = snapshot;
    if (this.db) {
      try {
        await this.db.put(STORE_NAME, snapshot, SNAPSHOT_KEY);
      } catch {
        // Keep memoryFallback authoritative if IDB quota/permission fails
      }
    } else {
      // Only queue a pending write for explicit user mutations (never let a timeout-generated fresh snapshot overwrite a real save!)
      if (isUserMutation || this.dbOpenedCleanly) {
        this.dbPendingWrite = snapshot;
      }
      void this.ensureDbOpening();
    }
    if (broadcast && this.channel) {
      const msg: SyncBroadcastMessage = {
        kind: 'snapshot',
        senderTabId: this.tabId,
        snapshot,
      };
      this.channel.postMessage(msg);
    }
    return snapshot;
  }

  async loadSnapshot(nowMs: number): Promise<RoomSnapshot> {
    const existing = await this.readStored();
    if (!existing) {
      const fresh = createInitialRoomSnapshot(nowMs);
      return this.writeStored(fresh, false, false);
    }
    const synced = syncWorldForTime(existing, nowMs);
    if (synced.updatedAt !== existing.updatedAt) {
      return this.writeStored(synced, false, false);
    }
    return synced;
  }

  async syncTime(nowMs: number): Promise<RoomSnapshot> {
    const current = await this.loadSnapshot(nowMs);
    const synced = syncWorldForTime(current, nowMs);
    if (synced.updatedAt !== current.updatedAt || synced.stateVersion !== current.stateVersion) {
      return this.writeStored(synced, true);
    }
    return synced;
  }

  async recordEnterHome(actor: PlayerId, nowMs: number): Promise<RoomSnapshot> {
    const current = await this.loadSnapshot(nowMs);
    const next = cloneSnapshot(current);
    next.members[actor].lastSeenAt = nowMs;
    next.members[actor].enteredCount += 1;
    next.updatedAt = nowMs;
    return this.writeStored(next, true);
  }

  async markEventsRead(actor: PlayerId, lastEventId: string, nowMs: number): Promise<RoomSnapshot> {
    const current = await this.loadSnapshot(nowMs);
    if (current.members[actor].lastReadEventId === lastEventId) return current;
    const next = cloneSnapshot(current);
    next.members[actor].lastReadEventId = lastEventId;
    next.updatedAt = nowMs;
    return this.writeStored(next, true);
  }

  async claimBasket(actor: PlayerId, basketId: string, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = claimMorningBasket(current, actor, basketId, actionId, nowMs);
    if (res.claimed) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async cookDish(actor: PlayerId, recipeId: RecipeId, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = cookStandardDish(current, actor, recipeId, actionId, nowMs);
    if (res.ok) {
      let finalSnap = res.snapshot;
      if (res.recalledPets.length > 0) {
        const rescueRes = checkRescueAfterRecall(finalSnap, actor, `${actionId}_rec`, nowMs);
        finalSnap = rescueRes.snapshot;
      }
      await this.writeStored(finalSnap, true);
      return { ...res, snapshot: finalSnap };
    }
    return res;
  }

  async placeAttractingDish(actor: PlayerId, recipeId: RecipeId, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const next = applyPlaceAttractingDish(current, actor, recipeId, nowMs);
    return this.writeStored(next, true);
  }

  async startRelay(actor: PlayerId, recipeId: RecipeId, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = startRelayCooking(current, actor, recipeId, actionId, nowMs);
    if (res.ok) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async collectRelay(actor: PlayerId, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = collectRelayCooking(current, actor, actionId, nowMs);
    if (res.ok) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async leaveMeal(
    actor: PlayerId,
    recipeId: RecipeId,
    message: string,
    stampId: StampId | null,
    actionId: string,
    nowMs: number
  ) {
    const current = await this.loadSnapshot(nowMs);
    const res = leaveMealForPartner(current, actor, recipeId, message, stampId, actionId, nowMs);
    if (res.ok) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async claimMeal(
    actor: PlayerId,
    replyStampId: StampId | null,
    actionId: string,
    nowMs: number
  ) {
    const current = await this.loadSnapshot(nowMs);
    const res = claimPartnerMeal(current, actor, replyStampId, actionId, nowMs);
    if (res.ok) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async postNote(
    actor: PlayerId,
    type: NoteType,
    content: string,
    stampId: StampId | null,
    petId: PetId | null,
    actionId: string,
    nowMs: number
  ) {
    const current = await this.loadSnapshot(nowMs);
    const res = postRoomNote(current, actor, type, content, stampId, petId, actionId, nowMs);
    if (res.ok) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async replyRescueStamp(actor: PlayerId, stampId: StampId, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const next = replyStampToRescueNote(current, actor, stampId, actionId, nowMs);
    return this.writeStored(next, true);
  }

  async markNoteRead(noteId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const next = applyMarkNoteRead(current, noteId, nowMs);
    if (next !== current) {
      return this.writeStored(next, true);
    }
    return current;
  }

  async patPet(actor: PlayerId, petId: PetId, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = applyPatPet(current, actor, petId, actionId, nowMs);
    if (res.bondGain > 0) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async feedPet(
    actor: PlayerId,
    petId: PetId,
    recipeId: RecipeId,
    actionId: string,
    nowMs: number
  ) {
    const current = await this.loadSnapshot(nowMs);
    const res = feedPetWithDish(current, actor, petId, recipeId, actionId, nowMs);
    await this.writeStored(res.snapshot, true);
    return res;
  }

  async renamePet(
    actor: PlayerId,
    petId: PetId,
    customName: string,
    memo: string,
    actionId: string,
    nowMs: number
  ) {
    const current = await this.loadSnapshot(nowMs);
    const next = renameAndMemoPet(current, actor, petId, customName, memo, actionId, nowMs);
    return this.writeStored(next, true);
  }

  async cleanDust(actor: PlayerId, dustId: string, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = cleanDustBunny(current, actor, dustId, actionId, nowMs);
    if (res.changed) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async waterHerbs(actor: PlayerId, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = waterKitchenHerbs(current, actor, actionId, nowMs);
    if (res.changed) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async harvestHerbs(actor: PlayerId, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = harvestKitchenHerbs(current, actor, actionId, nowMs);
    if (res.harvested) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async triggerBothOnline(actor: PlayerId, actionId: string, nowMs: number) {
    const current = await this.loadSnapshot(nowMs);
    const res = recordBothOnlineEasterEgg(current, actor, actionId, nowMs);
    if (res.triggered) {
      await this.writeStored(res.snapshot, true);
    }
    return res;
  }

  async replaceLocalSnapshot(snapshot: RoomSnapshot): Promise<RoomSnapshot> {
    return this.writeStored(snapshot, true);
  }

  async resetLocalSnapshot(nowMs: number): Promise<RoomSnapshot> {
    const fresh = createInitialRoomSnapshot(nowMs);
    return this.writeStored(fresh, true);
  }

  private emitPresence(): void {
    const now = Date.now();
    // Prune stale peer tabs (> 18s without heartbeat)
    for (const [tid, info] of this.remotePeers.entries()) {
      if (now - info.lastSeen > 18000) {
        this.remotePeers.delete(tid);
      }
    }
    const me = this.currentActorFn();
    let cnOnline = me === 'cn';
    let clOnline = me === 'cl';
    for (const info of this.remotePeers.values()) {
      if (info.playerId === 'cn') cnOnline = true;
      if (info.playerId === 'cl') clOnline = true;
    }
    const payload: PresenceSnapshot = {
      cnOnline,
      clOnline,
      bothOnline: cnOnline && clOnline,
    };
    for (const cb of this.presenceListeners) {
      cb(payload);
    }
  }

  announcePresence(actor: PlayerId | null): void {
    if (!this.channel) return;
    const msg: SyncBroadcastMessage = {
      kind: actor ? 'presence_ping' : 'presence_leave',
      senderTabId: this.tabId,
      playerId: actor,
      ts: Date.now(),
    };
    this.channel.postMessage(msg);
    this.emitPresence();
  }

  subscribe(
    onSnapshot: (snapshot: RoomSnapshot) => void,
    onPresence: (presence: PresenceSnapshot) => void,
    currentActor: () => PlayerId | null
  ): () => void {
    this.currentActorFn = currentActor;
    this.presenceListeners.add(onPresence);
    this.snapshotListeners.add(onSnapshot);

    if (typeof BroadcastChannel === 'undefined') {
      this.emitPresence();
      return () => {
        this.presenceListeners.delete(onPresence);
        this.snapshotListeners.delete(onSnapshot);
      };
    }

    if (!this.channel) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
    }

    const handleMsg = (ev: MessageEvent<SyncBroadcastMessage>) => {
      const msg = ev.data;
      if (!msg || msg.senderTabId === this.tabId) return;
      if (msg.kind === 'snapshot' && msg.snapshot) {
        this.memoryFallback = msg.snapshot;
        onSnapshot(msg.snapshot);
      } else if (msg.kind === 'presence_ping' && msg.playerId) {
        this.remotePeers.set(msg.senderTabId, {
          playerId: msg.playerId,
          lastSeen: Date.now(),
        });
        this.emitPresence();
        // Reply immediately with a single pong so a newly-opened partner tab discovers us in <50ms!
        const myActor = this.currentActorFn();
        if (myActor && this.channel) {
          const pong: SyncBroadcastMessage = {
            kind: 'presence_pong',
            senderTabId: this.tabId,
            playerId: myActor,
            ts: Date.now(),
          };
          this.channel.postMessage(pong);
        }
      } else if (msg.kind === 'presence_pong' && msg.playerId) {
        this.remotePeers.set(msg.senderTabId, {
          playerId: msg.playerId,
          lastSeen: Date.now(),
        });
        this.emitPresence();
      } else if (msg.kind === 'presence_leave') {
        this.remotePeers.delete(msg.senderTabId);
        this.emitPresence();
      }
    };

    this.channel.addEventListener('message', handleMsg);
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        this.announcePresence(this.currentActorFn());
      }
    }, 5000);

    const onUnload = () => this.announcePresence(null);
    window.addEventListener('beforeunload', onUnload);

    this.announcePresence(this.currentActorFn());

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('beforeunload', onUnload);
      this.channel?.removeEventListener('message', handleMsg);
      this.presenceListeners.delete(onPresence);
      this.snapshotListeners.delete(onSnapshot);
    };
  }
}
