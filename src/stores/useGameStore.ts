import { create } from 'zustand';
import { PLAYERS } from '@/data/config';
import { LocalGameRepository } from '@/services/local/localGameRepository';
import {
  CloudSyncError,
  SupabaseGameRepository,
} from '@/services/supabase/supabaseGameRepository';
import {
  extractInviteTokenFromUrl,
  getSupabaseConfigStatus,
  stripInviteTokenFromUrl,
} from '@/services/supabase/supabaseClient';
import { isCloudWriteAllowed } from '@/services/supabase/v221RpcContract';
import type {
  BackendCapabilities,
  CatchChallengeRespondResult,
  CatchRunSubmission,
  CatchRunSubmitResult,
  CatchSubmitErrorKey,
  CloudErrorCode,
  CloudState,
  VerifiedCatchRunStart,
} from '@/types/cloud';
import type {
  CloudSyncStatusEvent,
  GameRepository,
  InvitePreview,
  PresenceSnapshot,
} from '@/services/repositories/gameRepository';
import {
  getNowMs,
  getWorldTimeSnapshot,
  type WorldTimeSnapshot,
} from '@/services/time/gameClock';
import { createActionId, createInitialRoomSnapshot } from '@/game/world/initialState';
import { t } from '@/i18n';
import { IS_OFFLINE_APP, STORAGE_KEYS } from '@/services/runtime/offlineEntry';
import type { ExchangeResult } from '@/game/v2/exchange';
import type { GiftPackResult, OpenPackResult, TutorialPatch } from '@/game/v2/packsEngine';
import type { SetTimelineStampResult } from '@/game/v2/timeline';
import type { MoonLampUpdateInput } from '@/game/v22/goodsEngine';
import type { SendStockingPayload, TreeLightActionMode } from '@/game/v22/christmasEngine';
import type { MigrationImportResult } from '@/services/repositories/gameRepository';
import type { BondCapReason } from '@/game/pets/petEngine';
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
  Locale,
  MemoryId,
  MugDrinkId,
  MugDrinkSlot,
  NoteType,
  PetId,
  PetPose,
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

const SEAT_STORAGE_KEY = STORAGE_KEYS.seat;
const TAB_SEAT_SESSION_KEY = STORAGE_KEYS.tabSeat;
const LOCALE_STORAGE_KEY = STORAGE_KEYS.locale;

export type ActiveDrawer =
  | null
  | 'clocks'
  | 'hooks'
  | 'baskets'
  | 'fridge'
  | 'kitchen'
  | 'relay'
  | 'cloche'
  | 'mailbox'
  | 'codex'
  | 'pet_detail'
  | 'paw_note'
  | 'settings'
  | 'together'
  | 'goods'
  | 'christmas'
  | 'catch_game';

export interface ToastNotice {
  id: string;
  text: string;
  tone?: 'warm' | 'celebrate' | 'gentle';
}

export interface GameStoreState {
  repository: GameRepository;
  initialized: boolean;
  /** Bound real member seat on this device (or per-tab seat in DEV local simulation) */
  seat: PlayerId | null;
  /** Visual perspective for room day/night & windows (never alters real write seat in production!) */
  perspective: PlayerId;
  locale: Locale;
  snapshot: RoomSnapshot | null;
  worldTime: WorldTimeSnapshot;
  presence: PresenceSnapshot;

  /** Cloud invite, binding & sync status (Supabase mode; safe defaults in local mode) */
  pendingInviteToken: string | null;
  invitePreview: InvitePreview | null;
  inviteError: string | null;
  authBusy: boolean;
  cloudState: CloudState;
  cloudConfigMissing: boolean;
  cloudCapabilities: BackendCapabilities | null;
  cloudError: string | null;
  cloudErrorCode: CloudErrorCode | null;
  cloudLastSyncedAt: number | null;
  cloudPendingWrites: number;
  cloudCanWrite: boolean;
  cloudRoomGeneration: number | null;

  /** Dev-only visual overrides */
  devForceBothOnline: boolean;
  devForcedPetIds: PetId[] | null;
  devForcedPetPose: PetPose | null;

  /** Naming prompts deferred by "稍后命名" for this tab session. */
  namingDismissedPetIds: PetId[];

  activeDrawer: ActiveDrawer;
  selectedPetId: PetId | null;
  codexInitialTab: 'pets' | 'recipes' | 'cabinet';
  pendingCookedRecipeId: RecipeId | null;
  mailboxPopping: boolean;
  toasts: ToastNotice[];
  isOffline: boolean;

  // Lifecycle & view controls
  init: () => Promise<() => void>;
  selectSeat: (playerId: PlayerId, saveToDevice?: boolean) => Promise<void>;
  previewManualInvite: (rawInput: string) => Promise<void>;
  redeemPendingInvite: (token: string) => Promise<void>;
  resetSeat: () => Promise<void>;
  setPerspective: (playerId: PlayerId) => void;
  setLocale: (locale: Locale) => void;
  tickClock: () => Promise<void>;
  cloudRetrySync: () => Promise<void>;

  // UI drawers & toasts
  openDrawer: (drawer: ActiveDrawer, opts?: { petId?: PetId; codexTab?: 'pets' | 'recipes' | 'cabinet' }) => void;
  closeDrawer: () => void;
  pushToast: (text: string, tone?: ToastNotice['tone']) => void;
  dismissToast: (id: string) => void;
  triggerMailboxPop: () => void;
  setPendingCookedRecipe: (recipeId: RecipeId | null) => void;

  // Core game actions
  claimBasket: (basketId: string) => Promise<boolean>;
  cookDish: (recipeId: RecipeId) => Promise<{ ok: boolean; isFirstDiscovery: boolean }>;
  placeAttractingDish: (recipeId: RecipeId) => Promise<void>;
  startRelay: (recipeId: RecipeId) => Promise<boolean>;
  collectRelay: () => Promise<{ ok: boolean; recipeId?: RecipeId; flavorTone?: string }>;
  leaveMeal: (recipeId: RecipeId, message: string, stampId: StampId | null) => Promise<boolean>;
  claimMeal: (replyStampId: StampId | null) => Promise<boolean>;
  postNote: (type: NoteType, content: string, stampId: StampId | null, petId?: PetId | null) => Promise<boolean>;
  replyRescueStamp: (stampId: StampId) => Promise<void>;
  markNoteRead: (noteId: string) => Promise<void>;
  markDiaryRead: (lastEventId: string) => Promise<void>;
  patPet: (petId: PetId) => Promise<{ bondGain: number; capReason: BondCapReason; keepsakeUnlocked: boolean }>;
  feedPet: (petId: PetId, recipeId: RecipeId) => Promise<{
    bondGain: number;
    capReason: BondCapReason;
    hadTurnBonus: boolean;
    droppedIngredient: string | null;
    keepsakeUnlocked: boolean;
  }>;
  renamePet: (petId: PetId, customName: string, memo: string) => Promise<void>;
  cleanDust: (dustId: string) => Promise<void>;
  waterHerbs: () => Promise<void>;
  harvestHerbs: () => Promise<void>;

  // Dev-only helpers
  setDevOverrides: (patch: {
    devForceBothOnline?: boolean;
    devForcedPetIds?: PetId[] | null;
    devForcedPetPose?: PetPose | null;
  }) => void;
  replaceLocalSnapshot: (snapshot: RoomSnapshot) => Promise<void>;
  resetLocalRoom: () => Promise<void>;
  deferNaming: (petIds: PetId[]) => void;
  reopenNaming: (petIds: PetId[]) => void;

  // V2.1 local-only actions (no-ops/false when repository lacks the capability)
  setShareFootprints: (enabled: boolean) => Promise<void>;
  setMapPlaques: (enabled: boolean | null) => Promise<void>;
  updateTutorial: (patch: TutorialPatch, completedStep: number | null) => Promise<void>;
  grantTutorialKit: () => Promise<boolean>;
  placeOrder: (recipeId: RecipeId) => Promise<boolean>;
  withdrawOrder: () => Promise<boolean>;
  exchangeLeftovers: (ingredients: string[]) => Promise<ExchangeResult>;
  setTimelineStamp: (cardKey: string, stampId: StampId) => Promise<SetTimelineStampResult>;
  openPack: (packId: string) => Promise<OpenPackResult>;
  giftPack: (packId: string, note: string) => Promise<GiftPackResult>;
  setCardReview: (cardId: SeriesCardId, text: string) => Promise<void>;

  // V2.2 Home Goods (local-only until cloud backend exists)
  placeGood: (
    slotId: RoomSlotId,
    goodId: PlaceableGoodId,
    expectedSlotVersion: number
  ) => Promise<GoodsActionResult<RoomSlotState>>;
  storeGood: (
    slotId: RoomSlotId,
    expectedSlotVersion: number
  ) => Promise<GoodsActionResult<RoomSlotState>>;
  setMoonLampState: (
    input: MoonLampUpdateInput
  ) => Promise<GoodsActionResult<{ memoryUnlocked: boolean }>>;
  sendMugDrink: (
    drinkId: MugDrinkId,
    opts?: { note?: string; festiveDishId?: string | null }
  ) => Promise<GoodsActionResult<MugDrinkSlot>>;
  claimMugDrink: (
    replyStampId?: StampId | null
  ) => Promise<GoodsActionResult<{ drinkId: MugDrinkId; from: PlayerId }>>;
  shakeSnowGlobe: (opts?: { sendSnow?: boolean }) => Promise<GoodsActionResult<{ effectId: string | null }>>;
  hugGoldenPlush: (
    preferredPetId?: PetId | null
  ) => Promise<GoodsActionResult<{ attractedPetId: PetId | null }>>;
  bakeCookies: (
    ingredients: string[],
    confirmOrderImpact?: boolean
  ) => Promise<GoodsActionResult<{ count: number }>>;
  takeCookie: () => Promise<GoodsActionResult<{ count: number }>>;
  toggleFairyLights: (isOn: boolean) => Promise<GoodsActionResult<{ isOn: boolean }>>;
  updateVinylControls: (
    patch: Partial<{
      vinylPlaying: boolean;
      ambientWind: number;
      ambientRain: number;
      audioMuted: boolean;
    }>
  ) => Promise<GoodsActionResult>;
  toggleCorkboardPin: (cardId: SeriesCardId, pinned: boolean) => Promise<GoodsActionResult<SeriesCardId[]>>;

  // V2.2 Christmas Season (`christmas_01`)
  startChristmasSeason: () => Promise<
    ChristmasActionResult<{ startedAt: number; endsAt: number; starsAwarded: number }>
  >;
  joinChristmasSeason: () => Promise<ChristmasActionResult<{ starsAwarded: number }>>;
  setChristmasVisualEnabled: (enabled: boolean) => Promise<void>;
  hangTreeStars: (
    count: number | 'all'
  ) => Promise<ChristmasActionResult<{ hungNow: number; hungStars: number; stage: number }>>;
  lightChristmasTree: (
    mode: TreeLightActionMode
  ) => Promise<ChristmasActionResult<{ lit: boolean; litTogether: boolean; stage: number }>>;
  replayTreeLight: () => Promise<void>;
  saveSecretGiftDraft: (draft: Omit<SecretGiftDraft, 'updatedAt'> | null) => Promise<void>;
  sendSecretGift: (payload: {
    giftType: SecretGiftType;
    wrapId: GiftWrapId;
    note: string;
    confirmed: boolean;
  }) => Promise<ChristmasActionResult<SecretGiftPublicView>>;
  openSecretGift: (giftId: string) => Promise<ChristmasActionResult<SecretGiftRecord>>;
  replyAndPlaceSecretGift: (
    giftId: string,
    opts: { replyStampId?: FestiveStampId | null; replyNote?: string; place?: boolean }
  ) => Promise<ChristmasActionResult<SecretGiftRecord>>;
  sendStockingItem: (payload: SendStockingPayload) => Promise<ChristmasActionResult<StockingItem>>;
  claimStockingItem: (itemId: string) => Promise<ChristmasActionResult<StockingItem>>;
  claimPetStockingEgg: () => Promise<ChristmasActionResult<StockingItem>>;
  claimFestiveStarterPack: () => Promise<ChristmasActionResult<{ stock: number }>>;
  claimFestiveDailyPack: () => Promise<ChristmasActionResult<{ stock: number }>>;
  exchangeSurplusForFestiveMaterial: (
    ingredients: string[],
    confirmOrderImpact?: boolean
  ) => Promise<ChristmasActionResult<{ stock: number }>>;
  cookFestiveDish: (
    recipeId: Exclude<FestiveRecipeId, 'x06'>
  ) => Promise<ChristmasActionResult<FestiveDishInstance>>;
  consumeFestiveDish: (
    dishId: string,
    mode: 'eat' | 'leave_for_partner',
    note?: string
  ) => Promise<ChristmasActionResult<FestiveDishInstance>>;
  prepareFestiveDinnerPart: (
    part: 'main' | 'dessert_drink'
  ) => Promise<ChristmasActionResult<ChristmasEventState['dinner']>>;
  enjoyFestiveDinner: () => Promise<ChristmasActionResult<{ completedBoth: boolean }>>;
  stampMemory: (memoryId: MemoryId, stampId: FestiveStampId) => Promise<ChristmasActionResult>;
  sendWeatherEffect: (
    kind: 'snow' | 'jacaranda_petals',
    source?: 'globe' | 'drink' | 'festival_hub'
  ) => Promise<ChristmasActionResult<WeatherEffectRecord>>;
  consumeWeatherEffect: (effectId: string) => Promise<ChristmasActionResult<WeatherEffectRecord>>;
  replayWeatherEffect: (effectId: string) => Promise<ChristmasActionResult<WeatherEffectRecord>>;

  // V2.2 Scheme B Catch Game
  startCatchRun: (challengeId?: string | null) => Promise<VerifiedCatchRunStart>;
  recordCatchRun: (run: CatchRunSubmission) => Promise<CatchRunSubmitResult>;
  createCatchChallenge: (runId: string) => Promise<CatchActionResult<CatchChallenge>>;
  respondCatchChallenge: (
    challengeId: string,
    run: CatchRunSubmission
  ) => Promise<CatchChallengeRespondResult>;
  stampCatchChallenge: (challengeId: string, stampId: FestiveStampId) => Promise<CatchActionResult>;

  // V2.2.1 Warm Slow-Care Pet Pacing
  interactVisitor: (expectedPetId: PetId, kind: VisitorInteractionKind) => Promise<VisitorInteractResult>;
  welcomeVisitorPet: (expectedPetId: PetId) => Promise<WelcomeVisitorResult>;
  acknowledgePetMilestones: () => Promise<void>;

  // V2.2 Migration copy import/export helpers
  exportSnapshotCopy: () => Promise<RoomSnapshot | null>;
  importMigratedCopy: (rawSnapshot: unknown) => Promise<MigrationImportResult>;
}

export interface ResolveRepositoryOptions {
  isOfflineApp?: boolean;
  isDev?: boolean;
  search?: string;
}

export function resolveGameRepository(opts: ResolveRepositoryOptions = {}): GameRepository {
  const isOfflineApp = opts.isOfflineApp ?? IS_OFFLINE_APP;
  const isDev = opts.isDev ?? import.meta.env.DEV;
  const search =
    opts.search ?? (typeof window !== 'undefined' ? window.location.search : '');

  // FIXED local entry: never inspect Supabase env, invite hashes or old auth when offline-mode is compiled in.
  if (isOfflineApp) {
    return new LocalGameRepository();
  }
  // DEV-only explicit ?mode=local switch.
  if (isDev && new URLSearchParams(search).get('mode') === 'local') {
    return new LocalGameRepository();
  }
  // Production cloud build NEVER silently falls back to writable local IndexedDB!
  // When config is missing or invalid, SupabaseGameRepository reports MISSING_CONFIG / INVALID_CONFIG.
  return new SupabaseGameRepository();
}

function createDefaultRepository(): GameRepository {
  return resolveGameRepository();
}

function readInitialSeat(repoMode: 'local' | 'supabase'): PlayerId | null {
  if (typeof window === 'undefined' || repoMode === 'supabase') return null;
  if (IS_OFFLINE_APP) {
    // User story: two same-origin tabs can pin cn/cl independently, and refreshing a tab
    // must keep its own seat without the other tab overwriting it. => per-tab sessionStorage.
    const qSeat = new URLSearchParams(window.location.search).get('seat');
    if (qSeat === 'cn' || qSeat === 'cl') {
      sessionStorage.setItem(TAB_SEAT_SESSION_KEY, qSeat);
      return qSeat;
    }
    const tabSeat = sessionStorage.getItem(TAB_SEAT_SESSION_KEY);
    if (tabSeat === 'cn' || tabSeat === 'cl') return tabSeat;
    return null;
  }
  if (import.meta.env.DEV) {
    const qSeat = new URLSearchParams(window.location.search).get('seat');
    if (qSeat === 'cn' || qSeat === 'cl') {
      sessionStorage.setItem(TAB_SEAT_SESSION_KEY, qSeat);
      return qSeat;
    }
    const tabSeat = sessionStorage.getItem(TAB_SEAT_SESSION_KEY);
    if (tabSeat === 'cn' || tabSeat === 'cl') return tabSeat;
  }
  const saved = localStorage.getItem(SEAT_STORAGE_KEY);
  return saved === 'cn' || saved === 'cl' ? saved : null;
}

export function detectBrowserPreferredLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN';
  const hash = window.location.hash || '';
  if (/(?:^#|&)invite=cl_/i.test(hash)) return 'es-CL';
  if (/(?:^#|&)invite=cn_/i.test(hash)) return 'zh-CN';

  const langs = [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  for (const lang of langs) {
    const low = lang.toLowerCase();
    if (low.startsWith('es')) return 'es-CL';
    if (low.startsWith('zh')) return 'zh-CN';
  }

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.startsWith('America/')) return 'es-CL';
  } catch {
    // ignore Intl fallback errors
  }
  return 'zh-CN';
}

function readInitialLocale(seat: PlayerId | null): Locale {
  if (typeof window === 'undefined') return 'zh-CN';
  const saved = IS_OFFLINE_APP
    ? sessionStorage.getItem(LOCALE_STORAGE_KEY)
    : localStorage.getItem(LOCALE_STORAGE_KEY);
  if (saved === 'zh-CN' || saved === 'es-CL') return saved;
  return seat ? PLAYERS[seat].defaultLocale : detectBrowserPreferredLocale();
}

function namingDeferredKey(seat: PlayerId): string {
  return `${STORAGE_KEYS.namingDeferred}:${seat}`;
}

function readNamingDeferred(seat: PlayerId | null): PetId[] {
  if (typeof window === 'undefined' || !seat) return [];
  try {
    const raw = localStorage.getItem(namingDeferredKey(seat));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.filter((id): id is PetId => typeof id === 'string')))
      : [];
  } catch {
    return [];
  }
}

function writeNamingDeferred(seat: PlayerId | null, ids: PetId[]): void {
  if (typeof window === 'undefined' || !seat) return;
  try {
    if (ids.length === 0) localStorage.removeItem(namingDeferredKey(seat));
    else localStorage.setItem(namingDeferredKey(seat), JSON.stringify(ids));
  } catch {
    // Best-effort reminder preference; renaming still works if storage is restricted.
  }
}

function clearNamingDeferredForBothSeats(): void {
  writeNamingDeferred('cn', []);
  writeNamingDeferred('cl', []);
}

function parseManualToken(rawInput: string): string {
  const trimmed = rawInput.trim();
  const match = trimmed.match(/invite=([^&\s]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  }
  return trimmed;
}

const defaultRepo = createDefaultRepository();
const defaultConfigStatus =
  defaultRepo.mode === 'supabase' ? getSupabaseConfigStatus() : { configured: true as const };
const initialSeat = readInitialSeat(defaultRepo.mode);
const initialPerspective: PlayerId = initialSeat ?? 'cn';
const initialLocale = readInitialLocale(initialSeat);
const initialCloudState: CloudState =
  defaultRepo.mode === 'local'
    ? 'connected'
    : !defaultConfigStatus.configured
      ? 'service_unavailable'
      : 'connecting';

let activeRepoUnsub: (() => void) | null = null;

function mapCatchSyncError(err: unknown): {
  errorKey: CatchSubmitErrorKey;
  cloudErrorCode?: CloudErrorCode;
} {
  if (err instanceof CloudSyncError) {
    if (err.code === 'OFFLINE') {
      return { errorKey: 'error.offlineWriteBlocked', cloudErrorCode: 'OFFLINE' };
    }
    if (err.code === 'AUTH_EXPIRED' || err.code === 'UNAUTHORIZED') {
      return { errorKey: 'error.cloudUnauthorized', cloudErrorCode: err.code };
    }
    if (err.code === 'SERVICE_UNAVAILABLE') {
      return { errorKey: 'error.cloudSyncFailed', cloudErrorCode: 'SERVICE_UNAVAILABLE' };
    }
    if (err.code === 'BACKEND_OUTDATED') {
      return { errorKey: 'error.cloudV22Unsupported', cloudErrorCode: 'BACKEND_OUTDATED' };
    }
    return { errorKey: 'error.catchInvalidRun', cloudErrorCode: err.code };
  }
  return { errorKey: 'error.cloudSyncFailed' };
}

export const useGameStore = create<GameStoreState>((set, get) => {
  const applyCloudStatus = (ev: CloudSyncStatusEvent): void => {
    const isLocal = get().repository.mode === 'local';
    const nextState = ev.cloudState;
    const caps = ev.capabilities !== undefined ? ev.capabilities : get().cloudCapabilities;
    set({
      cloudState: nextState,
      cloudErrorCode: ev.errorCode ?? null,
      cloudError: ev.errorMessage ?? (ev.errorCode ? get().cloudError : null),
      cloudPendingWrites: ev.pendingWrites ?? get().cloudPendingWrites,
      cloudLastSyncedAt: ev.lastSyncedAt ?? get().cloudLastSyncedAt,
      cloudCapabilities: caps,
      cloudRoomGeneration: caps?.roomGeneration ?? get().cloudRoomGeneration,
      cloudCanWrite: isLocal ? true : isCloudWriteAllowed(nextState),
      isOffline: nextState === 'offline',
    });
  };

  const handleCloudError = (err: unknown): void => {
    const loc = get().locale;
    if (err instanceof CloudSyncError) {
      if (err.code === 'MISSING_CONFIG' || err.code === 'INVALID_CONFIG') {
        set({
          cloudState: 'service_unavailable',
          cloudConfigMissing: true,
          cloudErrorCode: err.code,
          cloudError: err.message,
          cloudCanWrite: false,
        });
        return;
      }
      if (err.code === 'OFFLINE') {
        set({
          isOffline: true,
          cloudState: 'offline',
          cloudErrorCode: 'OFFLINE',
          cloudError: t(loc, 'error.offlineWriteBlocked'),
          cloudCanWrite: false,
        });
        get().pushToast(t(loc, 'error.offlineWriteBlocked'), 'gentle');
        return;
      }
      if (err.code === 'AUTH_EXPIRED') {
        set({
          cloudState: 'auth_expired',
          cloudErrorCode: 'AUTH_EXPIRED',
          cloudError: t(loc, 'error.cloudUnauthorized'),
          cloudCanWrite: false,
        });
        get().pushToast(t(loc, 'error.cloudUnauthorized'), 'gentle');
        return;
      }
      if (err.code === 'UNAUTHORIZED') {
        activeRepoUnsub?.();
        activeRepoUnsub = null;
        set({
          seat: null,
          snapshot: null,
          activeDrawer: null,
          cloudState: 'unbound',
          cloudErrorCode: 'UNAUTHORIZED',
          cloudError: t(loc, 'error.cloudUnauthorized'),
          cloudCanWrite: false,
          inviteError: t(loc, 'error.cloudUnauthorized'),
        });
        return;
      }
      if (err.code === 'BACKEND_OUTDATED') {
        set({
          cloudState: 'backend_outdated',
          cloudErrorCode: 'BACKEND_OUTDATED',
          cloudError: err.message,
          cloudCanWrite: false,
        });
        get().pushToast(t(loc, 'error.cloudSyncFailed'), 'gentle');
        return;
      }
      if (err.code === 'SERVICE_UNAVAILABLE') {
        set({
          cloudState: 'service_unavailable',
          cloudErrorCode: 'SERVICE_UNAVAILABLE',
          cloudError: err.message,
          cloudCanWrite: false,
        });
        get().pushToast(t(loc, 'error.cloudSyncFailed'), 'gentle');
        return;
      }
    }
    console.error('[shared-home] Cloud sync error');
    get().pushToast(t(loc, 'error.cloudSyncFailed'), 'gentle');
  };

  const attachRepoSubscription = () => {
    activeRepoUnsub?.();
    const repo = get().repository;
    activeRepoUnsub = repo.subscribe(
      (nextSnap) => {
        const current = get().snapshot;
        // Monotonic stateVersion guard in store as well (unless room generation advanced).
        if (
          repo.mode === 'supabase' &&
          current &&
          typeof nextSnap.stateVersion === 'number' &&
          typeof current.stateVersion === 'number' &&
          nextSnap.stateVersion < current.stateVersion
        ) {
          return;
        }
        set({ snapshot: nextSnap, cloudLastSyncedAt: Date.now() });
      },
      async (presence) => {
        const prevBoth = get().presence.bothOnline;
        const effectiveBoth = presence.bothOnline || (import.meta.env.DEV && get().devForceBothOnline);
        set({ presence });
        if (!prevBoth && effectiveBoth) {
          const curSeat = get().seat;
          if (curSeat) {
            try {
              const res = await repo.triggerBothOnline(
                curSeat,
                createActionId('both_online'),
                getNowMs()
              );
              set({ snapshot: res.snapshot });
              if (res.triggered) {
                get().pushToast(t(get().locale, 'easter.bothOnlineToast'), 'celebrate');
              }
            } catch {
              // Presence easter egg never interrupts core gameplay
            }
          }
        }
      },
      () => get().seat,
      applyCloudStatus
    );
  };

  return {
    repository: defaultRepo,
    initialized: false,
    seat: initialSeat,
    perspective: initialPerspective,
    locale: initialLocale,
    snapshot: null,
    worldTime: getWorldTimeSnapshot(initialPerspective),
    presence: {
      cnOnline: initialSeat === 'cn',
      clOnline: initialSeat === 'cl',
      bothOnline: false,
    },

    pendingInviteToken: null,
    invitePreview: null,
    inviteError: null,
    authBusy: false,
    cloudState: initialCloudState,
    cloudConfigMissing: defaultRepo.mode === 'supabase' && !defaultConfigStatus.configured,
    cloudCapabilities: null,
    cloudError:
      defaultRepo.mode === 'supabase' && !defaultConfigStatus.configured
        ? defaultConfigStatus.reason
        : null,
    cloudErrorCode:
      defaultRepo.mode === 'supabase' && !defaultConfigStatus.configured
        ? defaultConfigStatus.reason
        : null,
    cloudLastSyncedAt: null,
    cloudPendingWrites: 0,
    cloudCanWrite: defaultRepo.mode === 'local',
    cloudRoomGeneration: null,

    devForceBothOnline: false,
    devForcedPetIds: null,
    devForcedPetPose: null,
    namingDismissedPetIds: readNamingDeferred(initialSeat),

    activeDrawer: null,
    selectedPetId: null,
    codexInitialTab: 'pets',
    pendingCookedRecipeId: null,
    mailboxPopping: false,
    toasts: [],
    isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,

    init: async () => {
      const repo = get().repository;
      const nowMs = getNowMs();

      if (repo.mode === 'supabase') {
        const cfgStatus = repo.getConfigStatus?.() ?? getSupabaseConfigStatus();
        if (!cfgStatus.configured) {
          set({
            initialized: true,
            cloudState: 'service_unavailable',
            cloudConfigMissing: true,
            cloudErrorCode: cfgStatus.reason ?? 'MISSING_CONFIG',
            cloudError: cfgStatus.reason ?? 'MISSING_CONFIG',
            cloudCanWrite: false,
          });
          return () => {
            activeRepoUnsub?.();
            activeRepoUnsub = null;
          };
        }
        try {
          // 1. If a fresh #invite=... URL fragment is present, preview it first for seat confirmation
          const urlToken = extractInviteTokenFromUrl();
          if (urlToken && repo.previewInvite) {
            const preview = await repo.previewInvite(urlToken);
            if (preview.valid && preview.playerId) {
              const loc = PLAYERS[preview.playerId].defaultLocale;
              set({
                initialized: true,
                seat: null,
                locale: loc,
                perspective: preview.playerId,
                pendingInviteToken: urlToken,
                invitePreview: preview,
                inviteError: null,
                cloudState: 'unbound',
                cloudCanWrite: false,
                worldTime: getWorldTimeSnapshot(preview.playerId, nowMs),
              });
            } else {
              stripInviteTokenFromUrl();
              set({
                initialized: true,
                seat: null,
                pendingInviteToken: null,
                invitePreview: null,
                cloudState: 'unbound',
                cloudCanWrite: false,
                inviteError: t(get().locale, 'cloud.inviteInvalid'),
              });
            }
          } else if (repo.getBoundSeat) {
            // 2. Otherwise check existing bound device session
            const bound = await repo.getBoundSeat();
            if (bound.bound && bound.playerId) {
              const loc = readInitialLocale(bound.playerId);
              set({
                seat: bound.playerId,
                perspective: bound.playerId,
                locale: loc,
                cloudState: 'bound',
                cloudCanWrite: false,
                worldTime: getWorldTimeSnapshot(bound.playerId, nowMs),
              });
              // Dynamic backend capability check gates V2/V2.2/V2.2.1 writes.
              let capsOk = false;
              if (repo.getBackendCapabilities) {
                try {
                  const caps = await repo.getBackendCapabilities();
                  capsOk = caps.supportsV221 && caps.requiredTablesPresent && caps.schemaVersion >= 4;
                  set({
                    cloudCapabilities: caps,
                    cloudRoomGeneration: caps.roomGeneration,
                    cloudState: capsOk ? 'connected' : 'backend_outdated',
                    cloudCanWrite: capsOk,
                    cloudErrorCode: capsOk ? null : 'BACKEND_OUTDATED',
                    cloudError: capsOk ? null : caps.missingCapabilities.join(', '),
                  });
                } catch (capErr) {
                  if (capErr instanceof CloudSyncError && capErr.code === 'BACKEND_OUTDATED') {
                    set({
                      cloudState: 'backend_outdated',
                      cloudErrorCode: 'BACKEND_OUTDATED',
                      cloudError: capErr.message,
                      cloudCanWrite: false,
                    });
                  } else {
                    throw capErr;
                  }
                }
              }
              const snap = await repo.loadSnapshot(nowMs);
              set({ snapshot: snap, initialized: true, cloudLastSyncedAt: Date.now() });
              if (capsOk) {
                try {
                  const entered = await repo.recordEnterHome(bound.playerId, nowMs);
                  set({ snapshot: entered });
                } catch {
                  // Offline read-only cached view still works cleanly
                }
              }
              attachRepoSubscription();
            } else {
              set({
                initialized: true,
                seat: null,
                snapshot: null,
                cloudState: 'unbound',
                cloudCanWrite: false,
              });
            }
          }
        } catch (err) {
          handleCloudError(err);
          set({ initialized: true });
        }
      } else {
        // Local Mock + IndexedDB mode
        try {
          const snap = await repo.loadSnapshot(nowMs);
          const seat = get().seat;
          set({
            snapshot: snap,
            initialized: true,
            worldTime: getWorldTimeSnapshot(get().perspective, nowMs),
          });

          if (seat) {
            const entered = await repo.recordEnterHome(seat, nowMs);
            set({ snapshot: entered });
          }
        } catch (err) {
          console.error('[shared-home] local init failed, using fallback:', err);
          const fallback = createInitialRoomSnapshot(nowMs);
          set({
            snapshot: fallback,
            initialized: true,
            worldTime: getWorldTimeSnapshot(get().perspective, nowMs),
          });
        }
        attachRepoSubscription();
      }

      const onOnline = () => {
        set({ isOffline: false });
        if (get().seat) {
          void get().tickClock();
        }
      };
      const onOffline = () => set({ isOffline: true });
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);

      const clockTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void get().tickClock();
        }
      }, 15000);

      return () => {
        activeRepoUnsub?.();
        activeRepoUnsub = null;
        window.clearInterval(clockTimer);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    },

    previewManualInvite: async (rawInput) => {
      const repo = get().repository;
      if (!repo.previewInvite) return;
      const token = parseManualToken(rawInput);
      set({ authBusy: true, inviteError: null });
      try {
        const preview = await repo.previewInvite(token);
        if (preview.valid && preview.playerId) {
          const loc = PLAYERS[preview.playerId].defaultLocale;
          set({
            authBusy: false,
            pendingInviteToken: token,
            invitePreview: preview,
            inviteError: null,
            locale: loc,
            perspective: preview.playerId,
          });
        } else {
          set({
            authBusy: false,
            pendingInviteToken: null,
            invitePreview: null,
            inviteError: t(get().locale, 'cloud.inviteInvalid'),
          });
        }
      } catch (err) {
        set({ authBusy: false });
        handleCloudError(err);
      }
    },

    redeemPendingInvite: async (token) => {
      const repo = get().repository;
      if (!repo.redeemInvite) return;
      set({ authBusy: true, inviteError: null });
      try {
        const res = await repo.redeemInvite(token);
        if (!res.ok || !res.playerId) {
          set({
            authBusy: false,
            inviteError: t(get().locale, 'cloud.inviteInvalid'),
          });
          return;
        }
        stripInviteTokenFromUrl();
        const playerId = res.playerId;
        const defaultLoc = PLAYERS[playerId].defaultLocale;
        localStorage.setItem(LOCALE_STORAGE_KEY, defaultLoc);
        const nowMs = getNowMs();
        let capsOk = false;
        let caps: BackendCapabilities | null = null;
        if (repo.getBackendCapabilities) {
          try {
            caps = await repo.getBackendCapabilities();
            capsOk = caps.supportsV221 && caps.requiredTablesPresent && caps.schemaVersion >= 4;
          } catch (capErr) {
            if (capErr instanceof CloudSyncError && capErr.code === 'BACKEND_OUTDATED') {
              capsOk = false;
            } else {
              throw capErr;
            }
          }
        }
        const snap = capsOk
          ? await repo.recordEnterHome(playerId, nowMs)
          : await repo.loadSnapshot(nowMs);
        set({
          authBusy: false,
          seat: playerId,
          perspective: playerId,
          locale: defaultLoc,
          snapshot: snap,
          pendingInviteToken: null,
          invitePreview: null,
          inviteError: null,
          cloudCapabilities: caps,
          cloudRoomGeneration: caps?.roomGeneration ?? null,
          cloudState: capsOk ? 'connected' : 'backend_outdated',
          cloudCanWrite: capsOk,
          cloudErrorCode: capsOk ? null : 'BACKEND_OUTDATED',
          cloudError: capsOk ? null : 'Backend upgrade required',
          cloudLastSyncedAt: Date.now(),
          worldTime: getWorldTimeSnapshot(playerId, nowMs),
        });
        attachRepoSubscription();
      } catch (err) {
        set({ authBusy: false });
        handleCloudError(err);
      }
    },

    selectSeat: async (playerId, saveToDevice = true) => {
      const repo = get().repository;
      // Production Supabase mode strictly forbids arbitrary frontend seat switching!
      if (repo.mode === 'supabase') {
        return;
      }
      const defaultLoc = PLAYERS[playerId].defaultLocale;
      sessionStorage.setItem(TAB_SEAT_SESSION_KEY, playerId);
      if (saveToDevice) {
        if (IS_OFFLINE_APP) {
          // Per-tab persistence only: never let two pinned tabs steal each other's seat.
          sessionStorage.setItem(LOCALE_STORAGE_KEY, defaultLoc);
        } else {
          localStorage.setItem(SEAT_STORAGE_KEY, playerId);
          localStorage.setItem(LOCALE_STORAGE_KEY, defaultLoc);
        }
      }
      const nowMs = getNowMs();
      set({
        seat: playerId,
        perspective: playerId,
        locale: defaultLoc,
        worldTime: getWorldTimeSnapshot(playerId, nowMs),
        namingDismissedPetIds: readNamingDeferred(playerId),
      });
      const snap = await repo.recordEnterHome(playerId, nowMs);
      set({ snapshot: snap });
      repo.announcePresence(playerId);
    },

    resetSeat: async () => {
      const repo = get().repository;
      activeRepoUnsub?.();
      activeRepoUnsub = null;
      if (repo.mode === 'supabase' && repo.unbindCurrentDevice) {
        await repo.unbindCurrentDevice();
        stripInviteTokenFromUrl();
        set({
          seat: null,
          snapshot: null,
          activeDrawer: null,
          pendingInviteToken: null,
          invitePreview: null,
          inviteError: null,
          cloudState: 'unbound',
          cloudCapabilities: null,
          cloudCanWrite: false,
          cloudRoomGeneration: null,
        });
      } else {
        if (!IS_OFFLINE_APP) localStorage.removeItem(SEAT_STORAGE_KEY);
        sessionStorage.removeItem(TAB_SEAT_SESSION_KEY);
        sessionStorage.removeItem(LOCALE_STORAGE_KEY);
        repo.announcePresence(null);
        set({ seat: null, activeDrawer: null });
      }
    },

    setPerspective: (playerId) => {
      set({
        perspective: playerId,
        worldTime: getWorldTimeSnapshot(playerId, getNowMs()),
      });
    },

    setLocale: (locale) => {
      if (IS_OFFLINE_APP) sessionStorage.setItem(LOCALE_STORAGE_KEY, locale);
      else localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      set({ locale });
    },

    tickClock: async () => {
      const nowMs = getNowMs();
      const perspective = get().perspective;
      const repo = get().repository;
      if (repo.mode === 'supabase' && (!get().seat || get().cloudConfigMissing)) {
        set({ worldTime: getWorldTimeSnapshot(perspective, nowMs) });
        return;
      }
      try {
        const snap = await repo.syncTime(nowMs);
        set({
          snapshot: snap,
          cloudLastSyncedAt: Date.now(),
          worldTime: getWorldTimeSnapshot(perspective, nowMs),
        });
      } catch (err) {
        set({ worldTime: getWorldTimeSnapshot(perspective, nowMs) });
        if (err instanceof CloudSyncError) {
          handleCloudError(err);
        }
      }
    },

    cloudRetrySync: async () => {
      const repo = get().repository;
      if (repo.mode !== 'supabase') return;
      if (get().cloudConfigMissing) {
        const status = repo.getConfigStatus?.() ?? getSupabaseConfigStatus();
        if (!status.configured) {
          set({
            cloudState: 'service_unavailable',
            cloudErrorCode: status.reason ?? 'MISSING_CONFIG',
            cloudCanWrite: false,
          });
          return;
        }
        set({ cloudConfigMissing: false });
      }
      set({ cloudState: 'reconnecting', cloudErrorCode: null, cloudError: null });
      try {
        const bound = repo.getBoundSeat ? await repo.getBoundSeat() : { bound: false };
        if (!bound.bound || !bound.playerId) {
          set({ seat: null, snapshot: null, cloudState: 'unbound', cloudCanWrite: false });
          return;
        }
        let capsOk = false;
        if (repo.getBackendCapabilities) {
          try {
            const caps = await repo.getBackendCapabilities();
            capsOk = caps.supportsV221 && caps.requiredTablesPresent && caps.schemaVersion >= 4;
            set({
              cloudCapabilities: caps,
              cloudRoomGeneration: caps.roomGeneration,
              cloudState: capsOk ? 'connected' : 'backend_outdated',
              cloudCanWrite: capsOk,
              cloudErrorCode: capsOk ? null : 'BACKEND_OUTDATED',
            });
          } catch (capErr) {
            if (capErr instanceof CloudSyncError && capErr.code === 'BACKEND_OUTDATED') {
              set({ cloudState: 'backend_outdated', cloudErrorCode: 'BACKEND_OUTDATED', cloudCanWrite: false });
            } else {
              throw capErr;
            }
          }
        }
        const snap = await repo.loadSnapshot(getNowMs());
        set({
          seat: bound.playerId,
          snapshot: snap,
          cloudLastSyncedAt: Date.now(),
        });
        attachRepoSubscription();
      } catch (err) {
        handleCloudError(err);
      }
    },

    openDrawer: (drawer, opts) => {
      set({
        activeDrawer: drawer,
        selectedPetId: opts?.petId ?? get().selectedPetId,
        codexInitialTab: opts?.codexTab ?? get().codexInitialTab,
      });
    },

    closeDrawer: () => set({ activeDrawer: null }),

    pushToast: (text, tone = 'warm') => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      set((s) => {
        const deduped = s.toasts.filter((tItem) => tItem.text !== text);
        return { toasts: [...deduped.slice(-1), { id, text, tone }] };
      });
      window.setTimeout(() => {
        get().dismissToast(id);
      }, 4200);
    },

    dismissToast: (id) => {
      set((s) => ({ toasts: s.toasts.filter((tItem) => tItem.id !== id) }));
    },

    triggerMailboxPop: () => {
      set({ mailboxPopping: true });
      window.setTimeout(() => set({ mailboxPopping: false }), 1600);
    },

    setPendingCookedRecipe: (recipeId) => set({ pendingCookedRecipeId: recipeId }),

    claimBasket: async (basketId) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.claimBasket(
          actor,
          basketId,
          createActionId('basket'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.claimed) get().triggerMailboxPop();
        return res.claimed;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    cookDish: async (recipeId) => {
      const actor = get().seat;
      if (!actor) return { ok: false, isFirstDiscovery: false };
      try {
        const res = await get().repository.cookDish(
          actor,
          recipeId,
          createActionId('cook'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.ok) set({ pendingCookedRecipeId: recipeId });
        return { ok: res.ok, isFirstDiscovery: res.isFirstDiscovery };
      } catch (err) {
        handleCloudError(err);
        return { ok: false, isFirstDiscovery: false };
      }
    },

    placeAttractingDish: async (recipeId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const snap = await get().repository.placeAttractingDish(actor, recipeId, getNowMs());
        set({ snapshot: snap, pendingCookedRecipeId: null });
      } catch (err) {
        handleCloudError(err);
      }
    },

    startRelay: async (recipeId) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.startRelay(
          actor,
          recipeId,
          createActionId('relay_start'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res.ok;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    collectRelay: async () => {
      const actor = get().seat;
      if (!actor) return { ok: false };
      try {
        const res = await get().repository.collectRelay(
          actor,
          createActionId('relay_collect'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return { ok: res.ok, recipeId: res.recipeId, flavorTone: res.flavorTone };
      } catch (err) {
        handleCloudError(err);
        return { ok: false };
      }
    },

    leaveMeal: async (recipeId, message, stampId) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.leaveMeal(
          actor,
          recipeId,
          message,
          stampId,
          createActionId('leave_meal'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.ok) set({ pendingCookedRecipeId: null });
        return res.ok;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    claimMeal: async (replyStampId) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.claimMeal(
          actor,
          replyStampId,
          createActionId('claim_meal'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res.ok;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    postNote: async (type, content, stampId, petId = null) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.postNote(
          actor,
          type,
          content,
          stampId,
          petId,
          createActionId('note'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.ok && type !== 'meal_card') get().triggerMailboxPop();
        return res.ok;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    replyRescueStamp: async (stampId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const snap = await get().repository.replyRescueStamp(
          actor,
          stampId,
          createActionId('rescue_stamp'),
          getNowMs()
        );
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    markNoteRead: async (noteId) => {
      try {
        const snap = await get().repository.markNoteRead(noteId, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    markDiaryRead: async (lastEventId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const snap = await get().repository.markEventsRead(actor, lastEventId, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    patPet: async (petId) => {
      const actor = get().seat;
      if (!actor) return { bondGain: 0, capReason: null, keepsakeUnlocked: false };
      try {
        const res = await get().repository.patPet(actor, petId, createActionId('pat'), getNowMs());
        set({ snapshot: res.snapshot });
        return {
          bondGain: res.bondGain,
          capReason: res.capReason ?? null,
          keepsakeUnlocked: res.keepsakeUnlocked,
        };
      } catch (err) {
        // Visual pat animation still succeeds even when offline; never break playful petting!
        if (!(err instanceof CloudSyncError && err.code === 'OFFLINE')) {
          handleCloudError(err);
        }
        return { bondGain: 0, capReason: null, keepsakeUnlocked: false };
      }
    },

    feedPet: async (petId, recipeId) => {
      const actor = get().seat;
      if (!actor) {
        return {
          bondGain: 0,
          capReason: null,
          hadTurnBonus: false,
          droppedIngredient: null,
          keepsakeUnlocked: false,
        };
      }
      try {
        const res = await get().repository.feedPet(
          actor,
          petId,
          recipeId,
          createActionId('feed'),
          getNowMs()
        );
        set({ snapshot: res.snapshot, pendingCookedRecipeId: null });
        return {
          bondGain: res.bondGain,
          capReason: res.capReason ?? null,
          hadTurnBonus: res.hadTurnBonus,
          droppedIngredient: res.droppedIngredient,
          keepsakeUnlocked: res.keepsakeUnlocked,
        };
      } catch (err) {
        handleCloudError(err);
        return {
          bondGain: 0,
          capReason: null,
          hadTurnBonus: false,
          droppedIngredient: null,
          keepsakeUnlocked: false,
        };
      }
    },

    renamePet: async (petId, customName, memo) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const snap = await get().repository.renamePet(
          actor,
          petId,
          customName,
          memo,
          createActionId('rename'),
          getNowMs()
        );
        set((s) => {
          const next = s.namingDismissedPetIds.filter((id) => id !== petId);
          writeNamingDeferred(s.seat, next);
          return { snapshot: snap, namingDismissedPetIds: next };
        });
      } catch (err) {
        handleCloudError(err);
      }
    },

    cleanDust: async (dustId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const res = await get().repository.cleanDust(
          actor,
          dustId,
          createActionId('dust'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.rescueTriggered) {
          get().pushToast(t(get().locale, 'care.rescueBanner'), 'celebrate');
        }
      } catch (err) {
        handleCloudError(err);
      }
    },

    waterHerbs: async () => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const res = await get().repository.waterHerbs(
          actor,
          createActionId('water'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.rescueTriggered) {
          get().pushToast(t(get().locale, 'care.rescueBanner'), 'celebrate');
        }
      } catch (err) {
        handleCloudError(err);
      }
    },

    harvestHerbs: async () => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const res = await get().repository.harvestHerbs(
          actor,
          createActionId('harvest'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
      } catch (err) {
        handleCloudError(err);
      }
    },

    deferNaming: (petIds) => {
      set((s) => {
        const next = Array.from(new Set([...s.namingDismissedPetIds, ...petIds]));
        writeNamingDeferred(s.seat, next);
        return { namingDismissedPetIds: next };
      });
      const actor = get().seat;
      const repo = get().repository;
      if (actor && repo.setDeferredNaming && repo.supportsV221) {
        for (const petId of petIds) {
          void repo
            .setDeferredNaming(actor, petId, true, createActionId('defer_name'), getNowMs())
            .catch(() => {});
        }
      }
    },

    reopenNaming: (petIds) => {
      set((s) => {
        const remove = new Set(petIds);
        const next = s.namingDismissedPetIds.filter((id) => !remove.has(id));
        writeNamingDeferred(s.seat, next);
        return { namingDismissedPetIds: next };
      });
      const actor = get().seat;
      const repo = get().repository;
      if (actor && repo.setDeferredNaming && repo.supportsV221) {
        for (const petId of petIds) {
          void repo
            .setDeferredNaming(actor, petId, false, createActionId('reopen_name'), getNowMs())
            .catch(() => {});
        }
      }
    },

    setShareFootprints: async (enabled) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.setShareFootprints) return;
      try {
        const snap = await repo.setShareFootprints(actor, enabled, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    setMapPlaques: async (enabled) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.setMapPlaques) return;
      try {
        const snap = await repo.setMapPlaques(actor, enabled, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    updateTutorial: async (patch, completedStep) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.updateTutorial) return;
      try {
        const snap = await repo.updateTutorial(
          actor,
          patch,
          completedStep,
          createActionId('tutorial'),
          getNowMs()
        );
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    grantTutorialKit: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.grantTutorialKit) return false;
      try {
        const res = await repo.grantTutorialKit(actor, createActionId('tutorial_kit'), getNowMs());
        set({ snapshot: res.snapshot });
        return res.granted;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    placeOrder: async (recipeId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.placeOrder) return false;
      try {
        const snap = await repo.placeOrder(actor, recipeId, createActionId('order'), getNowMs());
        set({ snapshot: snap });
        return true;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    withdrawOrder: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.withdrawOrder) return false;
      try {
        const snap = await repo.withdrawOrder(actor, createActionId('order_withdraw'), getNowMs());
        set({ snapshot: snap });
        return true;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    exchangeLeftovers: async (ingredients) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.exchangeLeftovers) {
        return {
          ok: false,
          snapshot: get().snapshot!,
          errorKey: 'error.exchangeInvalid',
          newPackIds: [],
        };
      }
      try {
        const res = await repo.exchangeLeftovers(
          actor,
          ingredients,
          createActionId('exchange'),
          getNowMs()
        );
        if (res.ok) set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return {
          ok: false,
          snapshot: get().snapshot!,
          errorKey: 'error.exchangeInvalid',
          newPackIds: [],
        };
      }
    },

    setTimelineStamp: async (cardKey, stampId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.setTimelineStamp) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.timelineCardMissing' };
      }
      try {
        const res = await repo.setTimelineStamp(
          actor,
          cardKey,
          stampId,
          createActionId('timeline_stamp'),
          getNowMs()
        );
        if (res.ok) set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.timelineCardMissing' };
      }
    },

    openPack: async (packId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.openPack) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.packNotFound' };
      }
      try {
        const res = await repo.openPack(actor, packId, createActionId('open_pack'), getNowMs());
        if (res.ok) set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.packNotFound' };
      }
    },

    giftPack: async (packId, note) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.giftPack) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.packNotFound' };
      }
      try {
        const res = await repo.giftPack(
          actor,
          packId,
          note,
          createActionId('gift_pack'),
          getNowMs()
        );
        if (res.ok) set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.packNotFound' };
      }
    },

    setCardReview: async (cardId, text) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.setCardReview) return;
      try {
        const snap = await repo.setCardReview(actor, cardId, text, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    // === V2.2 Home Goods ===
    placeGood: async (slotId, goodId, expectedSlotVersion) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.placeGood) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.placeGood(
          actor,
          slotId,
          goodId,
          expectedSlotVersion,
          createActionId('place_good'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.slotConflict' };
      }
    },

    storeGood: async (slotId, expectedSlotVersion) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.storeGood) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.storeGood(
          actor,
          slotId,
          expectedSlotVersion,
          createActionId('store_good'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.slotConflict' };
      }
    },

    setMoonLampState: async (input) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.setMoonLampState) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.setMoonLampState(
          actor,
          input,
          createActionId('moon_lamp'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    sendMugDrink: async (drinkId, opts = {}) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.sendMugDrink) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.sendMugDrink(
          actor,
          drinkId,
          opts,
          createActionId('mug_send'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    claimMugDrink: async (replyStampId = null) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.claimMugDrink) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.claimMugDrink(
          actor,
          replyStampId,
          createActionId('mug_claim'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    shakeSnowGlobe: async (opts = {}) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.shakeSnowGlobe) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.shakeSnowGlobe(
          actor,
          opts,
          createActionId('globe_shake'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    hugGoldenPlush: async (preferredPetId = null) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.hugGoldenPlush) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.hugGoldenPlush(
          actor,
          preferredPetId,
          createActionId('plush_hug'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    bakeCookies: async (ingredients, confirmOrderImpact = false) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.bakeCookies) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.bakeCookies(
          actor,
          ingredients,
          confirmOrderImpact,
          createActionId('cookie_bake'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    takeCookie: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.takeCookie) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.takeCookie(actor, createActionId('cookie_take'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    toggleFairyLights: async (isOn) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.toggleFairyLights) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.toggleFairyLights(actor, isOn, getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    updateVinylControls: async (patch) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.updateVinylControls) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.updateVinylControls(actor, patch, getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    toggleCorkboardPin: async (cardId, pinned) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.toggleCorkboardPin) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.toggleCorkboardPin(actor, cardId, pinned, getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    // === V2.2 Christmas Season (`christmas_01`) ===
    startChristmasSeason: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.startChristmasSeason) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.startChristmasSeason(actor, createActionId('xmas_start'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    joinChristmasSeason: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.joinChristmasSeason) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.joinChristmasSeason(actor, createActionId('xmas_join'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    setChristmasVisualEnabled: async (enabled) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.setChristmasVisualEnabled) return;
      try {
        const snap = await repo.setChristmasVisualEnabled(actor, enabled, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    hangTreeStars: async (count) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.hangTreeStars) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.hangTreeStars(actor, count, createActionId('tree_hang'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    lightChristmasTree: async (mode) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.lightChristmasTree) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        // Strictly check distinct seats online (cn AND cl); dev override only affects DEV mode.
        const presence = get().presence;
        const distinctBothOnline =
          (presence.cnOnline && presence.clOnline) ||
          (import.meta.env.DEV && get().devForceBothOnline);
        const res = await repo.lightChristmasTree(
          actor,
          mode,
          createActionId('tree_light'),
          getNowMs(),
          { bothOnline: distinctBothOnline }
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    replayTreeLight: async () => {
      const repo = get().repository;
      if (!repo.replayTreeLight) return;
      try {
        const snap = await repo.replayTreeLight(getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    saveSecretGiftDraft: async (draft) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.saveSecretGiftDraft) return;
      try {
        const snap = await repo.saveSecretGiftDraft(actor, draft, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    sendSecretGift: async (payload) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.sendSecretGift) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.sendSecretGift(actor, payload, createActionId('sgift_send'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    openSecretGift: async (giftId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.openSecretGift) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.openSecretGift(actor, giftId, createActionId('sgift_open'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    replyAndPlaceSecretGift: async (giftId, opts) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.replyAndPlaceSecretGift) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.replyAndPlaceSecretGift(
          actor,
          giftId,
          opts,
          createActionId('sgift_reply'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    sendStockingItem: async (payload) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.sendStockingItem) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.sendStockingItem(
          actor,
          payload,
          createActionId('sock_send'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    claimStockingItem: async (itemId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.claimStockingItem) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.claimStockingItem(
          actor,
          itemId,
          createActionId('sock_claim'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    claimPetStockingEgg: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.claimPetStockingEgg) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.claimPetStockingEgg(actor, createActionId('sock_egg'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    claimFestiveStarterPack: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.claimFestiveStarterPack) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.claimFestiveStarterPack(
          actor,
          createActionId('fest_starter'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    claimFestiveDailyPack: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.claimFestiveDailyPack) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.claimFestiveDailyPack(actor, createActionId('fest_daily'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    exchangeSurplusForFestiveMaterial: async (ingredients, confirmOrderImpact = false) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.exchangeSurplusForFestiveMaterial) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.exchangeSurplusForFestiveMaterial(
          actor,
          ingredients,
          confirmOrderImpact,
          createActionId('fest_exchange'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    cookFestiveDish: async (recipeId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.cookFestiveDish) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.cookFestiveDish(
          actor,
          recipeId,
          createActionId('fest_cook'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    consumeFestiveDish: async (dishId, mode, note = '') => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.consumeFestiveDish) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.consumeFestiveDish(
          actor,
          dishId,
          mode,
          note,
          createActionId('fest_consume'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    prepareFestiveDinnerPart: async (part) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.prepareFestiveDinnerPart) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.prepareFestiveDinnerPart(
          actor,
          part,
          createActionId('dinner_prep'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    enjoyFestiveDinner: async () => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.enjoyFestiveDinner) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.enjoyFestiveDinner(actor, createActionId('dinner_enjoy'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    stampMemory: async (memoryId, stampId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.stampMemory) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.stampMemory(actor, memoryId, stampId, getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    sendWeatherEffect: async (kind, source = 'festival_hub') => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.sendWeatherEffect) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.sendWeatherEffect(
          actor,
          kind,
          source,
          createActionId('weather_send'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    consumeWeatherEffect: async (effectId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.consumeWeatherEffect) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.consumeWeatherEffect(actor, effectId, getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    replayWeatherEffect: async (effectId) => {
      const repo = get().repository;
      if (!repo.replayWeatherEffect) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.replayWeatherEffect(effectId, getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    // === V2.2 Catch Game ===
    startCatchRun: async (challengeId = null) => {
      const repo = get().repository;
      if (!repo.startCatchRun) {
        return { ok: false, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        return await repo.startCatchRun(challengeId, createActionId('catch_start'), getNowMs());
      } catch (err) {
        handleCloudError(err);
        return { ok: false, errorKey: 'error.catchInvalidRun' };
      }
    },

    recordCatchRun: async (run) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.recordCatchRun) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.recordCatchRun(actor, run, createActionId('catch_run'), getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        const mapped = mapCatchSyncError(err);
        return { ok: false, snapshot: get().snapshot!, ...mapped };
      }
    },

    createCatchChallenge: async (runId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.createCatchChallenge) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.createCatchChallenge(
          actor,
          runId,
          createActionId('catch_chl'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    respondCatchChallenge: async (challengeId, run) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.respondCatchChallenge) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.respondCatchChallenge(
          actor,
          challengeId,
          run,
          createActionId('catch_resp'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        const mapped = mapCatchSyncError(err);
        return { ok: false, snapshot: get().snapshot!, ...mapped };
      }
    },

    stampCatchChallenge: async (challengeId, stampId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.stampCatchChallenge) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
      try {
        const res = await repo.stampCatchChallenge(actor, challengeId, stampId, getNowMs());
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.cloudV22Unsupported' };
      }
    },

    // === V2.2.1 Warm Slow-Care Pet Pacing ===
    interactVisitor: async (expectedPetId, kind) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.interactVisitor) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.noActiveVisitor' };
      }
      try {
        const res = await repo.interactVisitor(
          actor,
          expectedPetId,
          kind,
          createActionId('visitor_int'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.noActiveVisitor' };
      }
    },

    welcomeVisitorPet: async (expectedPetId) => {
      const actor = get().seat;
      const repo = get().repository;
      if (!actor || !repo.welcomeVisitorPet) {
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.noActiveVisitor' };
      }
      try {
        const res = await repo.welcomeVisitorPet(
          actor,
          expectedPetId,
          createActionId('visitor_welcome'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
        return { ok: false, snapshot: get().snapshot!, errorKey: 'error.noActiveVisitor' };
      }
    },

    acknowledgePetMilestones: async () => {
      const repo = get().repository;
      if (!repo.acknowledgePetMilestones) return;
      try {
        const snap = await repo.acknowledgePetMilestones(
          createActionId('pet_ms_ack'),
          getNowMs()
        );
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    // === V2.2 Copy Migration Helpers ===
    exportSnapshotCopy: async () => {
      const repo = get().repository;
      if (!repo.exportSnapshotCopy) return get().snapshot ? structuredClone(get().snapshot!) : null;
      try {
        return await repo.exportSnapshotCopy(getNowMs());
      } catch (err) {
        handleCloudError(err);
        return null;
      }
    },

    importMigratedCopy: async (rawSnapshot) => {
      const repo = get().repository;
      if (!repo.importMigratedCopy) {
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
            conflicts: ['Local repository required for copy upgrade'],
          },
          errorKey: 'error.cloudV22Unsupported',
        };
      }
      try {
        const res = await repo.importMigratedCopy(rawSnapshot, getNowMs());
        if (res.ok && res.snapshot) set({ snapshot: res.snapshot });
        return res;
      } catch (err) {
        handleCloudError(err);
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
            conflicts: ['Import failed'],
          },
          errorKey: 'error.migrationInvalid',
        };
      }
    },

    setDevOverrides: (patch) => {
      if (!import.meta.env.DEV) return;
      set((s) => ({ ...s, ...patch }));
    },

    replaceLocalSnapshot: async (snapshot) => {
      if (!import.meta.env.DEV) return;
      const repo = get().repository;
      if (repo.replaceLocalSnapshot) {
        const saved = await repo.replaceLocalSnapshot(snapshot);
        set({ snapshot: saved });
      }
    },

    resetLocalRoom: async () => {
      if (!import.meta.env.DEV) return;
      const repo = get().repository;
      if (repo.resetLocalSnapshot) {
        const now = getNowMs();
        const fresh = await repo.resetLocalSnapshot(now);
        let snap = fresh;
        const actor = get().seat;
        if (actor) {
          // Reset creates a brand-new room: first confirmed seat claims G01's naming right.
          snap = await repo.recordEnterHome(actor, now);
        }
        clearNamingDeferredForBothSeats();
        set({
          snapshot: snap,
          pendingCookedRecipeId: null,
          namingDismissedPetIds: [],
        });
      }
    },
  };
});
