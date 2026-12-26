import { openDB, type IDBPDatabase } from 'idb';
import type {
  CatchActionResult,
  CatchChallenge,
  CatchChallengeResponse,
  CatchRunInput,
  CatchRunRecord,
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
import {
  cloneSnapshot,
  createInitialRoomSnapshot,
} from '@/game/world/initialState';
import {
  claimStarterNaming,
  migrateSnapshot,
  upgradeSnapshotCopy,
} from '@/game/world/migrateSnapshot';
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
  acknowledgePetMilestones as applyAcknowledgePetMilestones,
  interactWithVisitor as applyInteractWithVisitor,
  syncPetPacing as applySyncPetPacing,
  welcomeVisitorPet as applyWelcomeVisitorPet,
} from '@/game/pets/petPacingEngine';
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
import { setFootprintPrivacy } from '@/game/v2/footprints';
import { setTimelineStamp as applyTimelineStamp, type SetTimelineStampResult } from '@/game/v2/timeline';
import { placeOrder as applyPlaceOrder, withdrawOrder as applyWithdrawOrder } from '@/game/v2/orders';
import { exchangeLeftoversForStamp, type ExchangeResult } from '@/game/v2/exchange';
import {
  giftCardPack,
  grantTutorialRelayKit,
  openCardPack,
  setPostcardReview,
  updateTutorialState,
  type GiftPackResult,
  type OpenPackResult,
  type TutorialPatch,
} from '@/game/v2/packsEngine';
import {
  bakeCookies as applyBakeCookies,
  claimMugDrink as applyClaimMugDrink,
  hugGoldenPlush as applyHugGoldenPlush,
  placeGood as applyPlaceGood,
  sendMugDrink as applySendMugDrink,
  setMoonLampState as applySetMoonLampState,
  shakeSnowGlobe as applyShakeSnowGlobe,
  storeGood as applyStoreGood,
  takeCookie as applyTakeCookie,
  toggleCorkboardPin as applyToggleCorkboardPin,
  toggleFairyLights as applyToggleFairyLights,
  updateVinylControls as applyUpdateVinylControls,
  type MoonLampUpdateInput,
} from '@/game/v22/goodsEngine';
import {
  claimFestiveDailyPack as applyClaimFestiveDailyPack,
  claimFestiveStarterPack as applyClaimFestiveStarterPack,
  claimPetStockingEgg as applyClaimPetStockingEgg,
  claimStockingItem as applyClaimStockingItem,
  consumeFestiveDish as applyConsumeFestiveDish,
  consumeWeatherEffect as applyConsumeWeatherEffect,
  cookFestiveDish as applyCookFestiveDish,
  enjoyFestiveDinner as applyEnjoyFestiveDinner,
  exchangeSurplusForFestiveMaterial as applyExchangeSurplusForFestiveMaterial,
  hangTreeStars as applyHangTreeStars,
  joinChristmasSeason as applyJoinChristmasSeason,
  lightChristmasTree as applyLightChristmasTree,
  openSecretGift as applyOpenSecretGift,
  prepareFestiveDinnerPart as applyPrepareFestiveDinnerPart,
  replayTreeLight as applyReplayTreeLight,
  replayWeatherEffect as applyReplayWeatherEffect,
  replyAndPlaceSecretGift as applyReplyAndPlaceSecretGift,
  saveSecretGiftDraft as applySaveSecretGiftDraft,
  sendSecretGift as applySendSecretGift,
  sendStockingItem as applySendStockingItem,
  sendWeatherEffect as applySendWeatherEffect,
  setChristmasVisualEnabled as applySetChristmasVisualEnabled,
  stampMemory as applyStampMemory,
  startChristmasSeason as applyStartChristmasSeason,
  type SendStockingPayload,
  type TreeLightActionMode,
} from '@/game/v22/christmasEngine';
import {
  createCatchChallenge as applyCreateCatchChallenge,
  recordCatchRun as applyRecordCatchRun,
  respondCatchChallenge as applyRespondCatchChallenge,
  stampCatchChallenge as applyStampCatchChallenge,
} from '@/game/v22/catchService';
import { IS_OFFLINE_APP, LOCAL_DB, OFFLINE_ROOM_ID } from '@/services/runtime/offlineEntry';
import type {
  GameRepository,
  MigrationImportResult,
  PresenceSnapshot,
} from '@/services/repositories/gameRepository';

const DB_NAME = LOCAL_DB.name;
const DB_VERSION = 1;
const STORE_NAME = LOCAL_DB.store;
const SNAPSHOT_KEY = LOCAL_DB.snapshotKey;
const CHANNEL_NAME = LOCAL_DB.channel;
const ROOM_ID = IS_OFFLINE_APP ? OFFLINE_ROOM_ID : 'local-shared-home-1f';

interface SyncBroadcastMessage {
  kind: 'snapshot' | 'presence_ping' | 'presence_pong' | 'presence_leave';
  senderTabId: string;
  snapshot?: RoomSnapshot;
  playerId?: PlayerId | null;
  ts?: number;
}

interface TxOutcome<T> {
  result: T;
  snapshot: RoomSnapshot;
}

export class LocalGameRepository implements GameRepository {
  readonly mode = 'local' as const;
  readonly supportsV2 = true;
  readonly supportsV22 = true;
  readonly supportsV221 = true;

  private db: IDBPDatabase | null = null;
  private dbPromise: Promise<IDBPDatabase | null> | null = null;
  private dbPendingWrite: RoomSnapshot | null = null;
  private memoryFallback: RoomSnapshot | null = null;
  private channel: BroadcastChannel | null = null;
  private readonly tabId = `tab_${Math.random().toString(36).slice(2, 10)}`;
  private remotePeers = new Map<string, { playerId: PlayerId; lastSeen: number }>();
  private currentActorFn: () => PlayerId | null = () => null;
  private presenceListeners = new Set<(p: PresenceSnapshot) => void>();
  private snapshotListeners = new Set<(s: RoomSnapshot) => void>();

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
    }
  }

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
          try {
            if (this.dbPendingWrite) {
              const toFlush = this.dbPendingWrite;
              this.dbPendingWrite = null;
              await opened.put(STORE_NAME, toFlush, SNAPSHOT_KEY);
            } else if (!this.memoryFallback) {
              const existing = (await opened.get(STORE_NAME, SNAPSHOT_KEY)) as RoomSnapshot | undefined;
              if (existing) {
                this.memoryFallback = existing;
                for (const cb of this.snapshotListeners) cb(existing);
              }
            }
          } catch {
            // Next transaction re-reads authoritative state.
          }
          return opened;
        })
        .catch(() => null);
    }
    return this.dbPromise;
  }

  private async getDb(timeoutMs: number = 4000): Promise<IDBPDatabase | null> {
    if (this.db) return this.db;
    const p = this.ensureDbOpening();
    try {
      const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
      return await Promise.race([p, timeout]);
    } catch {
      return null;
    }
  }

  private broadcastSnapshot(snapshot: RoomSnapshot): void {
    if (!this.channel) return;
    const msg: SyncBroadcastMessage = {
      kind: 'snapshot',
      senderTabId: this.tabId,
      snapshot,
    };
    this.channel.postMessage(msg);
  }

  /**
   * Single read-modify-write transaction. Re-reads the freshest snapshot from IndexedDB, validates
   * and mutates synchronously, then persists and only after commit broadcasts to other tabs.
   */
  private async withRoomTransaction<T>(
    nowMs: number,
    mutate: (current: RoomSnapshot, nowMs: number) => TxOutcome<T>,
    broadcast: boolean = true
  ): Promise<T> {
    const db = await this.getDb();
    if (!db) {
      const raw = this.memoryFallback;
      const current = migrateSnapshot(raw ?? createInitialRoomSnapshot(nowMs, ROOM_ID), nowMs);
      const beforeVersion = current.stateVersion;
      const outcome = mutate(current, nowMs);
      const final = outcome.snapshot;
      const rawJson = raw ? JSON.stringify(raw) : null;
      const finalJson = JSON.stringify(final);
      const changed = rawJson !== finalJson;
      if (changed) {
        if (raw && final.stateVersion === beforeVersion) final.stateVersion = beforeVersion + 1;
        if (final.updatedAt < nowMs) final.updatedAt = nowMs;
        this.memoryFallback = final;
        if (broadcast) this.broadcastSnapshot(final);
      } else if (!this.memoryFallback) {
        this.memoryFallback = final;
      }
      return outcome.result;
    }

    const tx = db.transaction(STORE_NAME, 'readwrite');
    let finalSnapshot: RoomSnapshot | null = null;
    let result!: T;
    let changed = false;
    try {
      const raw = (await tx.store.get(SNAPSHOT_KEY)) as RoomSnapshot | undefined;
      const current = migrateSnapshot(raw ?? createInitialRoomSnapshot(nowMs, ROOM_ID), nowMs);
      const beforeVersion = current.stateVersion;
      const outcome = mutate(current, nowMs);
      const final = outcome.snapshot;
      result = outcome.result;
      const rawJson = raw ? JSON.stringify(raw) : null;
      const finalJson = JSON.stringify(final);
      changed = rawJson !== finalJson;
      if (changed) {
        if (raw && final.stateVersion === beforeVersion) final.stateVersion = beforeVersion + 1;
        if (final.updatedAt < nowMs) final.updatedAt = nowMs;
        await tx.store.put(final, SNAPSHOT_KEY);
      }
      await tx.done;
      finalSnapshot = final;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // ignore abort after failure
      }
      throw err;
    }

    if (finalSnapshot) {
      this.memoryFallback = finalSnapshot;
      if (changed && broadcast) this.broadcastSnapshot(finalSnapshot);
    }
    return result;
  }

  private async writeSnapshotDirect(snapshot: RoomSnapshot, broadcast: boolean = true): Promise<RoomSnapshot> {
    this.memoryFallback = snapshot;
    const db = await this.getDb();
    if (db) {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      await tx.store.put(snapshot, SNAPSHOT_KEY);
      await tx.done;
    } else {
      this.dbPendingWrite = snapshot;
      void this.ensureDbOpening();
    }
    if (broadcast) this.broadcastSnapshot(snapshot);
    return snapshot;
  }

  async loadSnapshot(nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const synced = syncWorldForTime(current, now);
      return { result: synced, snapshot: synced };
    }, false);
  }

  async syncTime(nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const synced = syncWorldForTime(current, now);
      return { result: synced, snapshot: synced };
    });
  }

  async recordEnterHome(actor: PlayerId, nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      current.members[actor].lastSeenAt = now;
      current.members[actor].enteredCount += 1;
      claimStarterNaming(current, actor, now);
      return { result: current, snapshot: current };
    });
  }

  async markEventsRead(actor: PlayerId, lastEventId: string, nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current) => {
      if (current.members[actor].lastReadEventId === lastEventId) {
        return { result: current, snapshot: current };
      }
      current.members[actor].lastReadEventId = lastEventId;
      return { result: current, snapshot: current };
    });
  }

  async claimBasket(actor: PlayerId, basketId: string, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = claimMorningBasket(current, actor, basketId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async cookDish(actor: PlayerId, recipeId: RecipeId, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = cookStandardDish(current, actor, recipeId, actionId, now);
      if (res.ok) {
        let finalSnap = res.snapshot;
        if (res.recalledPets.length > 0) {
          const rescueRes = checkRescueAfterRecall(finalSnap, actor, `${actionId}_rec`, now);
          finalSnap = rescueRes.snapshot;
        }
        return { result: { ...res, snapshot: finalSnap }, snapshot: finalSnap };
      }
      return { result: res, snapshot: res.snapshot };
    });
  }

  async placeAttractingDish(actor: PlayerId, recipeId: RecipeId, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = applyPlaceAttractingDish(current, actor, recipeId, now);
      return { result: next, snapshot: next };
    });
  }

  async startRelay(actor: PlayerId, recipeId: RecipeId, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = startRelayCooking(current, actor, recipeId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async collectRelay(actor: PlayerId, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = collectRelayCooking(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async leaveMeal(
    actor: PlayerId,
    recipeId: RecipeId,
    message: string,
    stampId: StampId | null,
    actionId: string,
    nowMs: number
  ) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = leaveMealForPartner(current, actor, recipeId, message, stampId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async claimMeal(actor: PlayerId, replyStampId: StampId | null, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = claimPartnerMeal(current, actor, replyStampId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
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
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = postRoomNote(current, actor, type, content, stampId, petId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async replyRescueStamp(actor: PlayerId, stampId: StampId, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = replyStampToRescueNote(current, actor, stampId, actionId, now);
      return { result: next, snapshot: next };
    });
  }

  async markNoteRead(noteId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = applyMarkNoteRead(current, noteId, now);
      return { result: next, snapshot: next };
    });
  }

  async patPet(actor: PlayerId, petId: PetId, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyPatPet(current, actor, petId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async feedPet(
    actor: PlayerId,
    petId: PetId,
    recipeId: RecipeId,
    actionId: string,
    nowMs: number
  ) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = feedPetWithDish(current, actor, petId, recipeId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async renamePet(
    actor: PlayerId,
    petId: PetId,
    customName: string,
    memo: string,
    actionId: string,
    nowMs: number
  ) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = renameAndMemoPet(current, actor, petId, customName, memo, actionId, now);
      return { result: next, snapshot: next };
    });
  }

  async cleanDust(actor: PlayerId, dustId: string, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = cleanDustBunny(current, actor, dustId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async waterHerbs(actor: PlayerId, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = waterKitchenHerbs(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async harvestHerbs(actor: PlayerId, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = harvestKitchenHerbs(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async triggerBothOnline(actor: PlayerId, actionId: string, nowMs: number) {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = recordBothOnlineEasterEgg(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async setShareFootprints(actor: PlayerId, enabled: boolean, nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current) => {
      const next = setFootprintPrivacy(cloneSnapshot(current), actor, enabled);
      return { result: next, snapshot: next };
    });
  }

  async setMapPlaques(actor: PlayerId, enabled: boolean | null, nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current) => {
      current.members[actor].mapPlaques = enabled;
      return { result: current, snapshot: current };
    });
  }

  async updateTutorial(
    actor: PlayerId,
    patch: TutorialPatch,
    completedStep: number | null,
    actionId: string,
    nowMs: number
  ): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = updateTutorialState(current, actor, patch, completedStep, actionId, now);
      return { result: next, snapshot: next };
    });
  }

  async grantTutorialKit(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<{ granted: boolean; snapshot: RoomSnapshot }> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = grantTutorialRelayKit(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async placeOrder(
    actor: PlayerId,
    recipeId: RecipeId,
    actionId: string,
    nowMs: number
  ): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyPlaceOrder(current, actor, recipeId, actionId, now);
      return { result: res.snapshot, snapshot: res.snapshot };
    });
  }

  async withdrawOrder(actor: PlayerId, actionId: string, nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyWithdrawOrder(current, actor, actionId, now);
      return { result: res.snapshot, snapshot: res.snapshot };
    });
  }

  async exchangeLeftovers(
    actor: PlayerId,
    ingredients: string[],
    actionId: string,
    nowMs: number
  ): Promise<ExchangeResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = exchangeLeftoversForStamp(current, actor, ingredients, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async setTimelineStamp(
    actor: PlayerId,
    cardKey: string,
    stampId: StampId,
    actionId: string,
    nowMs: number
  ): Promise<SetTimelineStampResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyTimelineStamp(current, actor, cardKey, stampId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async openPack(actor: PlayerId, packId: string, actionId: string, nowMs: number): Promise<OpenPackResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = openCardPack(current, actor, packId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async giftPack(
    actor: PlayerId,
    packId: string,
    note: string,
    actionId: string,
    nowMs: number
  ): Promise<GiftPackResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = giftCardPack(current, actor, packId, note, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async setCardReview(
    actor: PlayerId,
    cardId: SeriesCardId,
    text: string,
    nowMs: number
  ): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = setPostcardReview(current, actor, cardId, text, now);
      return { result: next, snapshot: next };
    });
  }

  // === V2.2 Home Goods ===
  async placeGood(
    actor: PlayerId,
    slotId: RoomSlotId,
    goodId: PlaceableGoodId,
    expectedSlotVersion: number,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<RoomSlotState>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyPlaceGood(current, actor, slotId, goodId, expectedSlotVersion, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async storeGood(
    actor: PlayerId,
    slotId: RoomSlotId,
    expectedSlotVersion: number,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<RoomSlotState>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyStoreGood(current, actor, slotId, expectedSlotVersion, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async setMoonLampState(
    actor: PlayerId,
    input: MoonLampUpdateInput,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ memoryUnlocked: boolean }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applySetMoonLampState(current, actor, input, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async sendMugDrink(
    actor: PlayerId,
    drinkId: MugDrinkId,
    opts: { note?: string; festiveDishId?: string | null },
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<MugDrinkSlot>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applySendMugDrink(current, actor, drinkId, opts, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async claimMugDrink(
    actor: PlayerId,
    replyStampId: StampId | null,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ drinkId: MugDrinkId; from: PlayerId }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyClaimMugDrink(current, actor, replyStampId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async shakeSnowGlobe(
    actor: PlayerId,
    opts: { sendSnow?: boolean },
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ effectId: string | null }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyShakeSnowGlobe(current, actor, opts, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async hugGoldenPlush(
    actor: PlayerId,
    preferredPetId: PetId | null,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ attractedPetId: PetId | null }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyHugGoldenPlush(current, actor, preferredPetId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async bakeCookies(
    actor: PlayerId,
    ingredients: string[],
    confirmOrderImpact: boolean,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ count: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyBakeCookies(current, actor, ingredients, confirmOrderImpact, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async takeCookie(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ count: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyTakeCookie(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async toggleFairyLights(
    _actor: PlayerId,
    isOn: boolean,
    nowMs: number
  ): Promise<GoodsActionResult<{ isOn: boolean }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyToggleFairyLights(current, isOn, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async updateVinylControls(
    _actor: PlayerId,
    patch: Partial<{
      vinylPlaying: boolean;
      ambientWind: number;
      ambientRain: number;
      audioMuted: boolean;
    }>,
    nowMs: number
  ): Promise<GoodsActionResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyUpdateVinylControls(current, patch, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async toggleCorkboardPin(
    _actor: PlayerId,
    cardId: SeriesCardId,
    pinned: boolean,
    nowMs: number
  ): Promise<GoodsActionResult<SeriesCardId[]>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyToggleCorkboardPin(current, cardId, pinned, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  // === V2.2 Christmas Season (`christmas_01`) ===
  async startChristmasSeason(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ startedAt: number; endsAt: number; starsAwarded: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyStartChristmasSeason(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async joinChristmasSeason(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ starsAwarded: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyJoinChristmasSeason(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async setChristmasVisualEnabled(
    actor: PlayerId,
    enabled: boolean,
    nowMs: number
  ): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = applySetChristmasVisualEnabled(current, actor, enabled, now);
      return { result: next, snapshot: next };
    });
  }

  async hangTreeStars(
    actor: PlayerId,
    count: number | 'all',
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ hungNow: number; hungStars: number; stage: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyHangTreeStars(current, actor, count, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async lightChristmasTree(
    actor: PlayerId,
    mode: TreeLightActionMode,
    actionId: string,
    nowMs: number,
    opts?: { bothOnline?: boolean }
  ): Promise<ChristmasActionResult<{ lit: boolean; litTogether: boolean; stage: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyLightChristmasTree(current, actor, mode, actionId, now, opts);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async replayTreeLight(nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = applyReplayTreeLight(current, now);
      return { result: next, snapshot: next };
    }, false);
  }

  async saveSecretGiftDraft(
    actor: PlayerId,
    draft: Omit<SecretGiftDraft, 'updatedAt'> | null,
    nowMs: number
  ): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const next = applySaveSecretGiftDraft(current, actor, draft, now);
      return { result: next, snapshot: next };
    });
  }

  async sendSecretGift(
    actor: PlayerId,
    payload: { giftType: SecretGiftType; wrapId: GiftWrapId; note: string; confirmed: boolean },
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftPublicView>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applySendSecretGift(current, actor, payload, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async openSecretGift(
    actor: PlayerId,
    giftId: string,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftRecord>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyOpenSecretGift(current, actor, giftId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async replyAndPlaceSecretGift(
    actor: PlayerId,
    giftId: string,
    opts: { replyStampId?: FestiveStampId | null; replyNote?: string; place?: boolean },
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftRecord>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyReplyAndPlaceSecretGift(current, actor, giftId, opts, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async sendStockingItem(
    actor: PlayerId,
    payload: SendStockingPayload,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applySendStockingItem(current, actor, payload, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async claimStockingItem(
    actor: PlayerId,
    itemId: string,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyClaimStockingItem(current, actor, itemId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async claimPetStockingEgg(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyClaimPetStockingEgg(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async claimFestiveStarterPack(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyClaimFestiveStarterPack(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async claimFestiveDailyPack(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyClaimFestiveDailyPack(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async exchangeSurplusForFestiveMaterial(
    actor: PlayerId,
    ingredients: string[],
    confirmOrderImpact: boolean,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyExchangeSurplusForFestiveMaterial(
        current,
        actor,
        ingredients,
        confirmOrderImpact,
        actionId,
        now
      );
      return { result: res, snapshot: res.snapshot };
    });
  }

  async cookFestiveDish(
    actor: PlayerId,
    recipeId: Exclude<FestiveRecipeId, 'x06'>,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<FestiveDishInstance>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyCookFestiveDish(current, actor, recipeId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async consumeFestiveDish(
    actor: PlayerId,
    dishId: string,
    mode: 'eat' | 'leave_for_partner',
    note: string,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<FestiveDishInstance>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyConsumeFestiveDish(current, actor, dishId, mode, note, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async prepareFestiveDinnerPart(
    actor: PlayerId,
    part: 'main' | 'dessert_drink',
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<ChristmasEventState['dinner']>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyPrepareFestiveDinnerPart(current, actor, part, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async enjoyFestiveDinner(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ completedBoth: boolean }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyEnjoyFestiveDinner(current, actor, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async stampMemory(
    actor: PlayerId,
    memoryId: MemoryId,
    stampId: FestiveStampId,
    nowMs: number
  ): Promise<ChristmasActionResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyStampMemory(current, actor, memoryId, stampId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async sendWeatherEffect(
    actor: PlayerId,
    kind: 'snow' | 'jacaranda_petals',
    source: 'globe' | 'drink' | 'festival_hub',
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<WeatherEffectRecord>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applySendWeatherEffect(current, actor, kind, source, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async consumeWeatherEffect(
    actor: PlayerId,
    effectId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<WeatherEffectRecord>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyConsumeWeatherEffect(current, actor, effectId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async replayWeatherEffect(
    effectId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<WeatherEffectRecord>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyReplayWeatherEffect(current, effectId, now);
      return { result: res, snapshot: res.snapshot };
    }, false);
  }

  // === V2.2 Catch Game ===
  async recordCatchRun(
    actor: PlayerId,
    run: CatchRunInput,
    actionId: string,
    nowMs: number
  ): Promise<CatchActionResult<{ record: CatchRunRecord; starAwarded: boolean; familyUnlocked: boolean }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyRecordCatchRun(current, actor, run, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async createCatchChallenge(
    actor: PlayerId,
    runId: string,
    actionId: string,
    nowMs: number
  ): Promise<CatchActionResult<CatchChallenge>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyCreateCatchChallenge(current, actor, runId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async respondCatchChallenge(
    actor: PlayerId,
    challengeId: string,
    run: CatchRunInput,
    actionId: string,
    nowMs: number
  ): Promise<CatchActionResult<{ challenge: CatchChallenge; response: CatchChallengeResponse; alreadyDone: boolean }>> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyRespondCatchChallenge(current, actor, challengeId, run, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async stampCatchChallenge(
    actor: PlayerId,
    challengeId: string,
    stampId: FestiveStampId,
    nowMs: number
  ): Promise<CatchActionResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyStampCatchChallenge(current, actor, challengeId, stampId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  // === V2.2.1 Warm Slow-Care Pet Pacing ===
  async syncPetPacing(nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      applySyncPetPacing(current, now);
      return { result: current, snapshot: current };
    });
  }

  async interactVisitor(
    actor: PlayerId,
    expectedPetId: PetId,
    kind: VisitorInteractionKind,
    actionId: string,
    nowMs: number
  ): Promise<VisitorInteractResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyInteractWithVisitor(current, actor, expectedPetId, kind, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async welcomeVisitorPet(
    actor: PlayerId,
    expectedPetId: PetId,
    actionId: string,
    nowMs: number
  ): Promise<WelcomeVisitorResult> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      const res = applyWelcomeVisitorPet(current, actor, expectedPetId, actionId, now);
      return { result: res, snapshot: res.snapshot };
    });
  }

  async acknowledgePetMilestones(actionId: string, nowMs: number): Promise<RoomSnapshot> {
    return this.withRoomTransaction(nowMs, (current, now) => {
      applyAcknowledgePetMilestones(current, actionId, now);
      return { result: current, snapshot: current };
    });
  }

  // === V2.2 Copy Migration Helpers (NEVER touches original V2.1 DB) ===
  async exportSnapshotCopy(nowMs: number): Promise<RoomSnapshot> {
    const snap = await this.loadSnapshot(nowMs);
    return structuredClone(snap);
  }

  async importMigratedCopy(rawSnapshot: unknown, nowMs: number): Promise<MigrationImportResult> {
    const upgraded = upgradeSnapshotCopy(rawSnapshot, nowMs, { seedV2Content: true });
    if (!upgraded.ok || !upgraded.snapshot) {
      return {
        ok: false,
        report: upgraded.report,
        errorKey: upgraded.errorKey ?? 'error.migrationInvalid',
      };
    }
    const target: RoomSnapshot = {
      ...upgraded.snapshot,
      roomId: ROOM_ID,
      stateVersion: upgraded.snapshot.stateVersion + 1,
      updatedAt: nowMs,
    };
    const db = await this.getDb();
    if (!db) {
      this.memoryFallback = target;
      this.broadcastSnapshot(target);
      return { ok: true, snapshot: target, report: upgraded.report };
    }
    const tx = db.transaction(STORE_NAME, 'readwrite');
    try {
      await tx.store.put(target, SNAPSHOT_KEY);
      await tx.done;
      this.memoryFallback = target;
      this.broadcastSnapshot(target);
      return { ok: true, snapshot: target, report: upgraded.report };
    } catch {
      try {
        tx.abort();
      } catch {
        // ignore
      }
      return {
        ok: false,
        report: {
          ...upgraded.report,
          conflicts: [...upgraded.report.conflicts, 'IndexedDB transaction aborted'],
        },
        errorKey: 'error.migrationConflict',
      };
    }
  }

  async replaceLocalSnapshot(snapshot: RoomSnapshot): Promise<RoomSnapshot> {
    const migrated = migrateSnapshot(snapshot, Date.now());
    return this.writeSnapshotDirect(migrated, true);
  }

  async resetLocalSnapshot(nowMs: number): Promise<RoomSnapshot> {
    const fresh = createInitialRoomSnapshot(nowMs, ROOM_ID);
    return this.writeSnapshotDirect(fresh, true);
  }

  private emitPresence(): void {
    const now = Date.now();
    for (const [tid, info] of this.remotePeers.entries()) {
      if (now - info.lastSeen > 18000) this.remotePeers.delete(tid);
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
    for (const cb of this.presenceListeners) cb(payload);
  }

  announcePresence(actor: PlayerId | null): void {
    if (this.channel) {
      const msg: SyncBroadcastMessage = {
        kind: actor ? 'presence_ping' : 'presence_leave',
        senderTabId: this.tabId,
        playerId: actor,
        ts: Date.now(),
      };
      this.channel.postMessage(msg);
    }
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

    if (!this.channel) this.channel = new BroadcastChannel(CHANNEL_NAME);

    const handleMsg = (ev: MessageEvent<SyncBroadcastMessage>) => {
      const msg = ev.data;
      if (!msg || msg.senderTabId === this.tabId) return;
      if (msg.kind === 'snapshot' && msg.snapshot) {
        const migrated = migrateSnapshot(msg.snapshot, Date.now());
        this.memoryFallback = migrated;
        for (const cb of this.snapshotListeners) cb(migrated);
        onSnapshot(migrated);
      } else if (msg.kind === 'presence_ping' && msg.playerId) {
        this.remotePeers.set(msg.senderTabId, {
          playerId: msg.playerId,
          lastSeen: Date.now(),
        });
        this.emitPresence();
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
